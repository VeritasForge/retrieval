import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("swr", () => ({
  mutate: vi.fn(),
}));

import { mutate } from "swr";
import {
  REVIEWS_KEY,
  STATISTICS_KEY,
  CATEGORIES_KEY,
  STRATEGIES_KEY,
  revalidateReviewsOnly,
  revalidateReviewsAndStats,
} from "./dashboard-mutations";

describe("dashboard mutation helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // [Happy] 상수 값
  it("exposes correct API path constants", () => {
    expect(REVIEWS_KEY).toBe("/api/reviews");
    expect(STATISTICS_KEY).toBe("/api/statistics");
    expect(CATEGORIES_KEY).toBe("/api/categories");
    expect(STRATEGIES_KEY).toBe("/api/strategies");
  });

  // [Happy] revalidateReviewsOnly — stats 영향 없는 mutation용
  it("revalidateReviewsOnly invalidates only REVIEWS_KEY (not STATISTICS_KEY)", () => {
    revalidateReviewsOnly();
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith(REVIEWS_KEY);
    expect(mutate).not.toHaveBeenCalledWith(STATISTICS_KEY);
  });

  // [Happy] revalidateReviewsAndStats — stats 영향 있는 mutation용
  it("revalidateReviewsAndStats invalidates both REVIEWS_KEY and STATISTICS_KEY", () => {
    revalidateReviewsAndStats();
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(mutate).toHaveBeenCalledWith(REVIEWS_KEY);
    expect(mutate).toHaveBeenCalledWith(STATISTICS_KEY);
  });

  // [Boundary] / [Error] — 순수 상수 모듈 + SWR mutate 단순 래퍼. 외부 IO/분기 없음.
  // CLAUDE.md TDD 규칙의 "외부 호출/IO 부재로 예외 케이스 없음" 예외 적용.
});
