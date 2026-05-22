import { mutate } from "swr";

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
