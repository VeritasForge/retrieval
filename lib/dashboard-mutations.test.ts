import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("swr", () => ({
  mutate: vi.fn(),
}));

import { mutate } from "swr";
import {
  SAVE_FAILED_MESSAGE,
  applyComplete,
  applyReset,
  applyDeleteTask,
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

const entry = (id: string, taskId: string, status = "pending") => ({
  review: { id, status },
  task: { id: taskId },
});
const base = {
  today: [entry("r1", "t1"), entry("r2", "t2")],
  overdue: [entry("r3", "t3")],
  completed: [entry("r4", "t4", "completed")],
  upcoming: [entry("r5", "t1")],
};

describe("목록 변환 함수", () => {
  it("applyComplete: 오늘 항목을 완료 목록 끝으로 옮기고 status를 completed로 바꾼다", () => {
    const next = applyComplete(base, "r1");
    expect(next.today.map((e) => e.review.id)).toEqual(["r2"]);
    expect(next.completed.map((e) => e.review.id)).toEqual(["r4", "r1"]);
    expect(next.completed[1].review.status).toBe("completed");
    expect(base.today).toHaveLength(2); // 원본 불변
    expect(base.today[0].review.status).toBe("pending");
  });

  it("applyComplete: 밀린 항목은 밀림 목록에서 빼기만 하고 완료 목록에 넣지 않는다", () => {
    const next = applyComplete(base, "r3");
    expect(next.overdue).toEqual([]);
    expect(next.completed.map((e) => e.review.id)).toEqual(["r4"]);
  });

  it("applyComplete: 없는 id면 목록 내용이 그대로다", () => {
    expect(applyComplete(base, "nope")).toEqual(base);
  });

  it("applyReset: 밀림 목록에서 해당 항목만 뺀다", () => {
    const next = applyReset(base, "r3");
    expect(next.overdue).toEqual([]);
    expect(next.today).toHaveLength(2);
    expect(base.overdue).toHaveLength(1);
  });

  it("applyDeleteTask: 네 목록 모두에서 해당 작업의 항목을 뺀다", () => {
    const next = applyDeleteTask(base, "t1");
    expect(next.today.map((e) => e.review.id)).toEqual(["r2"]);
    expect(next.upcoming).toEqual([]);
    expect(next.overdue).toHaveLength(1);
    expect(next.completed).toHaveLength(1);
  });
});

// mutateReviewsOptimistically는 swr를 mock하면 의미가 없어
// dashboard-mutations.optimistic.test.tsx에서 실제 swr로 검증한다.
describe("SAVE_FAILED_MESSAGE", () => {
  it("안내 문구는 설계에서 정한 그대로다", () => {
    expect(SAVE_FAILED_MESSAGE).toBe("저장하지 못했어요. 다시 시도해 주세요.");
  });
});
