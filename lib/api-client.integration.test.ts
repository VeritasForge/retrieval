// @vitest-environment jsdom
// 모의 없는 통합 테스트: apiFetch → 게스트 라우터(handleGuestRequest) → 실제 store → jsdom localStorage.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiFetch, setGuestMode } from "./api-client";
import { GUEST_STORAGE_KEY, clearGuestData, peekGuestData } from "./guest/store";

type Row = { review: { scheduledDate: string; status: string }; task: { id: string; title: string } };

describe("apiFetch 게스트 모드 통합", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 2026-11-07 12:00 KST
    vi.setSystemTime(new Date("2026-11-07T03:00:00.000Z"));
    clearGuestData();
    localStorage.clear();
    setGuestMode(true);
  });

  afterEach(() => {
    setGuestMode(false);
    vi.useRealTimers();
  });

  it("과제를 만들면 /api/reviews가 내일 첫 복습 일정을 돌려주고, 같은 데이터가 localStorage에도 남는다", async () => {
    const categories = (await (await apiFetch("/api/categories")).json()) as { id: string }[];
    const strategies = (await (await apiFetch("/api/strategies")).json()) as {
      id: string;
      type: string;
      intervals: number[] | null;
    }[];
    const strategy = strategies.find((s) => s.type === "fixed" && s.intervals?.[0] === 1)!;

    const created = await apiFetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "통합 테스트 과제",
        categoryId: categories[0].id,
        strategyId: strategy.id,
        studyDate: "2026-11-07",
      }),
    });
    expect(created.status).toBe(201);
    const task = (await created.json()) as { id: string };

    const reviews = (await (await apiFetch("/api/reviews")).json()) as {
      today: Row[];
      overdue: Row[];
      upcoming: Row[];
    };
    expect(reviews.today).toEqual([]);
    expect(reviews.overdue).toEqual([]);
    expect(reviews.upcoming).toHaveLength(1);
    expect(reviews.upcoming[0].task.id).toBe(task.id);
    expect(reviews.upcoming[0].task.title).toBe("통합 테스트 과제");
    expect(reviews.upcoming[0].review).toMatchObject({ scheduledDate: "2026-11-08", status: "pending" });

    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const stored = JSON.parse(raw!);
    expect(stored.firstUsedAt).toBe("2026-11-07T03:00:00.000Z");
    expect(stored.tasks).toHaveLength(1);
    expect(stored.tasks[0]).toMatchObject({ id: task.id, title: "통합 테스트 과제", studyDate: "2026-11-07" });
    expect(stored.reviews).toHaveLength(1);
    expect(stored.reviews[0]).toMatchObject({ taskId: task.id, scheduledDate: "2026-11-08", status: "pending" });
    expect(peekGuestData()).toEqual(stored);
  });
});
