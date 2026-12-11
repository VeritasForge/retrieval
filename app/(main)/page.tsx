"use client";

import type { ComponentProps } from "react";
import useSWR from "swr";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { DashboardSummary } from "@/components/dashboard/dashboard-summary";
import { TodayReviews } from "@/components/dashboard/today-reviews";
import { CompletedReviews } from "@/components/dashboard/completed-reviews";
import { UpcomingReviews } from "@/components/dashboard/upcoming-reviews";
import { OverduePanel } from "@/components/dashboard/overdue-panel";
import { AddTaskModal } from "@/components/task/add-task-modal";
import { EditTaskModal } from "@/components/task/edit-task-modal";
import { useUiStore } from "@/stores/ui-store";
import { fetcher } from "@/lib/fetcher";
import {
  REVIEWS_KEY,
  CATEGORIES_KEY,
  STRATEGIES_KEY,
  STATISTICS_KEY,
  revalidateReviewsOnly,
  revalidateReviewsAndStats,
  mutateReviewsOptimistically,
  applyComplete,
  applyReset,
  applyDeleteTask,
} from "@/lib/dashboard-mutations";
import { Plus } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { FirstSessionCard } from "@/components/guest/first-session-card";

type DashboardData = {
  today: ComponentProps<typeof TodayReviews>["reviews"];
  overdue: ComponentProps<typeof OverduePanel>["reviews"];
  completed: ComponentProps<typeof CompletedReviews>["reviews"];
  upcoming: ComponentProps<typeof UpcomingReviews>["reviews"];
};

type Category = { id: string; name: string; iconName: string; colorHex: string };
type Strategy = { id: string; name: string; type: string; intervals: number[] | null };
type Stats = { streak?: { current: number } };

export default function DashboardPage() {
  const openAddTaskModal = useUiStore((s) => s.openAddTaskModal);

  // reviews는 load-bearing — 실패 시 dashboard 사용 불가.
  // categories/strategies는 modal에서만 필요 — 실패해도 빈 배열 fallback으로 review 표시는 유지.
  // stats는 decorative (streak 표시) — 실패 시 streak=0 fallback으로 silent degrade.
  const { data, error: reviewsError } = useSWR<DashboardData>(REVIEWS_KEY, fetcher);
  const { data: categories = [] } = useSWR<Category[]>(CATEGORIES_KEY, fetcher);
  const { data: strategies = [] } = useSWR<Strategy[]>(STRATEGIES_KEY, fetcher);
  const { data: stats } = useSWR<Stats>(STATISTICS_KEY, fetcher, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });

  const streak = stats?.streak?.current ?? 0;

  // complete / overdueContinue / delete → stats 영향 (revalidateReviewsAndStats)
  // add / edit / overdueReset → stats 영향 없음 (revalidateReviewsOnly)
  // ce-code-review P1 #3 (over-invalidation) 해결.
  // complete / overdueContinue / overdueReset / delete는 서버 응답을 기다리지 않고 목록을 먼저 바꾼다.
  // 실패하면 mutateReviewsOptimistically가 누르기 전 목록으로 되돌리고 안내를 띄운다.

  async function handleComplete(reviewId: string, rating?: number) {
    await mutateReviewsOptimistically({
      update: (d) => applyComplete(d, reviewId),
      request: () =>
        apiFetch(`/api/reviews/${reviewId}/complete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rating }),
        }),
      revalidate: revalidateReviewsAndStats,
    });
  }

  async function handleAddTask(taskData: {
    categoryId: string;
    strategyId: string;
    studyDate: string;
    title: string;
  }) {
    await apiFetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(taskData),
    });
    revalidateReviewsOnly();
  }

  async function handleEditTask(taskId: string, data: {
    categoryId: string;
    strategyId: string;
    studyDate: string;
    title: string;
  }) {
    await apiFetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    revalidateReviewsOnly();
  }

  async function handleDeleteTask(taskId: string) {
    await mutateReviewsOptimistically({
      update: (d) => applyDeleteTask(d, taskId),
      request: () => apiFetch(`/api/tasks/${taskId}`, { method: "DELETE" }),
      revalidate: revalidateReviewsAndStats,
    });
  }

  async function handleOverdueContinue(reviewId: string) {
    await mutateReviewsOptimistically({
      update: (d) => applyComplete(d, reviewId),
      request: () =>
        apiFetch(`/api/reviews/${reviewId}/complete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        }),
      revalidate: revalidateReviewsAndStats,
    });
  }

  async function handleOverdueReset(reviewId: string) {
    await mutateReviewsOptimistically({
      update: (d) => applyReset(d, reviewId),
      request: () =>
        apiFetch(`/api/reviews/${reviewId}/reset`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        }),
      revalidate: revalidateReviewsOnly,
    });
  }

  if (reviewsError) {
    return (
      <div className="text-destructive p-4">
        복습 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.
      </div>
    );
  }

  if (!data) {
    return <div className="animate-pulse">로딩 중...</div>;
  }

  const totalToday = data.today.length + data.completed.length;
  // 문제를 푸는 도중에는 안내하지 않고, 오늘 할 복습을 모두 마친 화면에서만 보여 준다.
  const sessionFinished =
    data.today.length === 0 && data.overdue.length === 0 && data.completed.length > 0;

  return (
    <>
      <DashboardHeader />
      <DashboardSummary
        totalToday={totalToday}
        completedToday={data.completed.length}
        streak={streak}
      />
      {sessionFinished && <FirstSessionCard completedTodayCount={data.completed.length} />}
      <TodayReviews
        reviews={data.today}
        onComplete={handleComplete}
        onDelete={handleDeleteTask}
      />
      <CompletedReviews
        reviews={data.completed}
        onDelete={handleDeleteTask}
      />
      <UpcomingReviews
        reviews={data.upcoming}
        onDelete={handleDeleteTask}
      />
      <OverduePanel
        reviews={data.overdue}
        onContinue={handleOverdueContinue}
        onReset={handleOverdueReset}
        onDelete={handleDeleteTask}
      />
      <AddTaskModal
        categories={categories}
        strategies={strategies}
        onAdd={handleAddTask}
      />
      <EditTaskModal
        categories={categories}
        strategies={strategies}
        onEdit={handleEditTask}
        onDelete={handleDeleteTask}
      />

      {/* 모바일에서 버튼은 본문 위에 떠 있다. 끝까지 스크롤했을 때 마지막 내용이 버튼에 덮이지 않도록
          버튼 높이만큼 빈 여백을 둔다. 데스크톱은 버튼이 본문 흐름 안에 있어 필요 없다. */}
      <div aria-hidden data-testid="add-button-spacer" className="h-14 md:hidden" />

      {/* FAB - Floating Add Button
          모바일은 하단 메뉴 위 1rem, 화면 오른쪽에 고정(fixed)한다. 메뉴 높이는 globals.css의 --bottom-nav-height에서 온다.
          데스크톱(md 이상)은 본문 열 오른쪽 아래에 붙여(sticky)
          큰 화면에서 버튼이 화면 오른쪽 끝에 떨어지지 않게 한다. */}
      <button
        onClick={openAddTaskModal}
        className="fixed bottom-[calc(var(--bottom-nav-height)+1rem)] right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-all hover:bg-primary-hover hover:scale-105 hover:shadow-lg md:sticky md:bottom-6 md:right-auto md:ml-auto md:mt-6"
        aria-label="새 작업 추가"
      >
        <Plus className="h-6 w-6" />
      </button>
    </>
  );
}
