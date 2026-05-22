import { mutate } from "swr";

/**
 * SWR 캐시 키 상수 — API 경로 변경 시 단일 변경 지점.
 */
export const REVIEWS_KEY = "/api/reviews";
export const STATISTICS_KEY = "/api/statistics";
export const CATEGORIES_KEY = "/api/categories";
export const STRATEGIES_KEY = "/api/strategies";

/**
 * Dashboard의 review/task mutation 후 reviews + statistics 둘 다 재검증.
 *
 * 새 mutation 핸들러를 추가할 때 이 헬퍼를 호출하지 않으면
 * statistics(streak/completion rate)가 stale 상태로 남는다.
 */
export function revalidateReviewsAndStats(): void {
  mutate(REVIEWS_KEY);
  mutate(STATISTICS_KEY);
}
