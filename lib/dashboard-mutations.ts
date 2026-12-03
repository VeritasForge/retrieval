import { mutate } from "swr";
import { toast } from "sonner";

/**
 * SWR 캐시 키 상수 — API 경로 변경 시 단일 변경 지점.
 */
export const REVIEWS_KEY = "/api/reviews";
export const STATISTICS_KEY = "/api/statistics";
export const CATEGORIES_KEY = "/api/categories";
export const STRATEGIES_KEY = "/api/strategies";

/**
 * Reviews만 재검증 — schedule 변경(add/edit/overdueReset)에 사용.
 * Statistics에 영향 없는 mutation에서 사용.
 */
export function revalidateReviewsOnly(): void {
  mutate(REVIEWS_KEY);
}

/**
 * Reviews + Statistics 둘 다 재검증 — 완료 상태 변경(complete/overdueContinue/delete)에 사용.
 * - complete/overdueContinue: streak / completionRate / heatmap 영향
 * - delete: cascade로 완료된 schedule도 제거될 수 있어 stats 영향 가능
 *
 * 새 mutation 핸들러 추가 시 stats에 영향 있다면 이 헬퍼를 사용해야 stale 회피.
 */
export function revalidateReviewsAndStats(): void {
  mutate(REVIEWS_KEY);
  mutate(STATISTICS_KEY);
}

export type ReviewEntry = { review: { id: string; status: string }; task: { id: string } };
export type ReviewLists<T extends ReviewEntry = ReviewEntry> = {
  today: T[];
  overdue: T[];
  completed: T[];
  upcoming: T[];
};

export const SAVE_FAILED_MESSAGE = "저장하지 못했어요. 다시 시도해 주세요.";

/**
 * 복습 완료를 화면 목록에 먼저 반영한다.
 * 오늘 항목은 완료 목록으로 옮기고, 밀린 항목은 빼기만 한다 —
 * 서버(/api/reviews)가 완료 목록에 오늘 예정이던 복습만 넣기 때문이다.
 */
export function applyComplete<T extends ReviewEntry>(
  data: ReviewLists<T>,
  reviewId: string,
): ReviewLists<T> {
  const done = data.today.find((e) => e.review.id === reviewId);
  return {
    ...data,
    today: data.today.filter((e) => e.review.id !== reviewId),
    overdue: data.overdue.filter((e) => e.review.id !== reviewId),
    completed: done
      ? [...data.completed, { ...done, review: { ...done.review, status: "completed" } }]
      : data.completed,
  };
}

/** 밀린 복습 초기화: 밀림 목록에서 뺀다. 새 일정은 서버가 계산하므로 재조회로 채운다. */
export function applyReset<T extends ReviewEntry>(
  data: ReviewLists<T>,
  reviewId: string,
): ReviewLists<T> {
  return { ...data, overdue: data.overdue.filter((e) => e.review.id !== reviewId) };
}

/** 작업 삭제: 그 작업의 복습을 네 목록 모두에서 뺀다. */
export function applyDeleteTask<T extends ReviewEntry>(
  data: ReviewLists<T>,
  taskId: string,
): ReviewLists<T> {
  const keep = (e: T) => e.task.id !== taskId;
  return {
    today: data.today.filter(keep),
    overdue: data.overdue.filter(keep),
    completed: data.completed.filter(keep),
    upcoming: data.upcoming.filter(keep),
  };
}

/**
 * 화면 목록을 먼저 바꾼 뒤 저장 요청을 보낸다.
 * 요청이 던지거나 실패 상태로 응답하면 누르기 전 목록으로 되돌리고 안내를 띄운다.
 * 성공·실패와 무관하게 마지막에 revalidate로 서버 값과 맞춘다.
 */
export async function mutateReviewsOptimistically({
  update,
  request,
  revalidate,
}: {
  update: (data: ReviewLists) => ReviewLists;
  request: () => Promise<Response>;
  revalidate: () => void;
}): Promise<void> {
  let previous: ReviewLists | undefined;
  await mutate<ReviewLists>(
    REVIEWS_KEY,
    (current) => {
      previous = current;
      return current ? update(current) : current;
    },
    { revalidate: false },
  );
  try {
    const res = await request();
    if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  } catch {
    await mutate(REVIEWS_KEY, previous, { revalidate: false });
    toast.error(SAVE_FAILED_MESSAGE);
  } finally {
    revalidate();
  }
}
