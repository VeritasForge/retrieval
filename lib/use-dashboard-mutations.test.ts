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
  revalidateReviewsAndStats,
} from "./use-dashboard-mutations";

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

  // [Happy] mutate 호출
  it("revalidateReviewsAndStats invalidates both REVIEWS_KEY and STATISTICS_KEY", () => {
    revalidateReviewsAndStats();
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(mutate).toHaveBeenCalledWith(REVIEWS_KEY);
    expect(mutate).toHaveBeenCalledWith(STATISTICS_KEY);
  });
});
