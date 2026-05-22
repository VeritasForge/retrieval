"use client";

import useSWR from "swr";
import Link from "next/link";
import { DailyReviewsChart } from "@/components/statistics/daily-reviews-chart";
import { CompletionRate } from "@/components/statistics/completion-rate";
import { StreakCard } from "@/components/statistics/streak-card";
import { ContributionGraph } from "@/components/statistics/contribution-graph";
import { CategoryPerformance } from "@/components/statistics/category-performance";
import { GraduationStatus } from "@/components/statistics/graduation-status";
import { today } from "@/lib/utils";
import { fetcher } from "@/lib/fetcher";
import { STATISTICS_KEY } from "@/lib/dashboard-mutations";
import type { HeatmapDay } from "@/lib/heatmap-grid";

type Stats = {
  dailyCounts: { date: string; count: number }[];
  completionRate: { total: number; completed: number };
  streak: { current: number };
  heatmap: HeatmapDay[];
  availableYears: number[];
  categoryPerformance: {
    categoryName: string;
    colorHex: string;
    total: number;
    completed: number;
  }[];
  graduation: { count: number };
};

export default function StatisticsPage() {
  // 무거운 API이므로 focus 재검증/실패 재시도 비활성화
  const { data: stats, error } = useSWR<Stats>(STATISTICS_KEY, fetcher, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });

  if (error) {
    return (
      <div className="text-destructive p-4">
        통계를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.
      </div>
    );
  }

  if (!stats) {
    return <div className="animate-pulse">로딩 중...</div>;
  }

  const todayISO = today();

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">통계</h1>
        <Link href="/history" className="text-sm text-primary hover:underline">
          복습 기록 보기
        </Link>
      </div>

      {/* 그룹 1: 오늘/최근 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
        <DailyReviewsChart data={stats.dailyCounts} />
        <CompletionRate
          total={stats.completionRate.total}
          completed={stats.completionRate.completed}
        />
        <StreakCard current={stats.streak.current} />
      </div>

      {/* 그룹 2: 장기 추세 */}
      <div className="space-y-4">
        <ContributionGraph
          data={stats.heatmap}
          availableYears={stats.availableYears}
          todayISO={todayISO}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <CategoryPerformance data={stats.categoryPerformance} />
          <GraduationStatus count={stats.graduation.count} />
        </div>
      </div>
    </div>
  );
}
