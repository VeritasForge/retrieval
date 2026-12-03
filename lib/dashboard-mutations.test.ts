import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("swr", () => ({
  mutate: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}));

import { mutate } from "swr";
import { toast } from "sonner";
import {
  SAVE_FAILED_MESSAGE,
  applyComplete,
  applyReset,
  applyDeleteTask,
  mutateReviewsOptimistically,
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

describe("mutateReviewsOptimistically", () => {
  type Lists = typeof base;
  type Updater = (d: Lists | undefined) => Lists | undefined;
  const ok = () => new Response("{}", { status: 200 });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** 실제 SWR처럼, 캐시를 바꾸는 첫 호출에서 updater를 현재 캐시 값으로 부른다. */
  function cacheHolds(current: Lists | undefined) {
    vi.mocked(mutate).mockImplementationOnce(((_key: string, fn: Updater) =>
      Promise.resolve(fn(current))) as never);
  }

  it("성공: 요청 전에 캐시를 먼저 바꾸고(revalidate:false), 요청 후 revalidate를 부른다", async () => {
    const order: string[] = [];
    vi.mocked(mutate).mockImplementationOnce((() => {
      order.push("cache");
      return Promise.resolve(undefined);
    }) as never);
    const request = vi.fn(async () => {
      order.push("request");
      return ok();
    });
    const revalidate = vi.fn(() => {
      order.push("revalidate");
    });

    await mutateReviewsOptimistically({ update: (d) => applyReset(d, "r3"), request, revalidate });

    expect(order).toEqual(["cache", "request", "revalidate"]);
    const [key, updater, options] = vi.mocked(mutate).mock.calls[0];
    expect(key).toBe(REVIEWS_KEY);
    expect(options).toEqual({ revalidate: false });
    expect((updater as Updater)(base)?.overdue).toEqual([]);
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("캐시가 비어 있으면(undefined) updater가 undefined를 돌려주고 요청은 나간다", async () => {
    const update = vi.fn((d: Lists) => d);
    const request = vi.fn(async () => ok());
    await mutateReviewsOptimistically({ update: update as never, request, revalidate: vi.fn() });

    const updater = vi.mocked(mutate).mock.calls[0][1] as Updater;
    expect(updater(undefined)).toBeUndefined();
    expect(update).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("응답이 실패 상태(404)면 이전 값으로 되돌리고 안내를 띄운 뒤 revalidate한다", async () => {
    cacheHolds(base);
    const revalidate = vi.fn();
    await mutateReviewsOptimistically({
      update: (d) => applyReset(d, "r3"),
      request: async () => new Response("{}", { status: 404 }),
      revalidate,
    });

    expect(mutate).toHaveBeenNthCalledWith(2, REVIEWS_KEY, base, { revalidate: false });
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(SAVE_FAILED_MESSAGE);
    expect(revalidate).toHaveBeenCalledTimes(1);
  });

  it("요청이 던지면(네트워크 오류) 404와 똑같이 되돌리고 안내한다", async () => {
    cacheHolds(base);
    const revalidate = vi.fn();
    await mutateReviewsOptimistically({
      update: (d) => applyReset(d, "r3"),
      request: () => Promise.reject(new TypeError("Failed to fetch")),
      revalidate,
    });

    expect(mutate).toHaveBeenNthCalledWith(2, REVIEWS_KEY, base, { revalidate: false });
    expect(toast.error).toHaveBeenCalledWith(SAVE_FAILED_MESSAGE);
    expect(revalidate).toHaveBeenCalledTimes(1);
  });

  it("안내 문구는 설계에서 정한 그대로다", () => {
    expect(SAVE_FAILED_MESSAGE).toBe("저장하지 못했어요. 다시 시도해 주세요.");
  });
});
