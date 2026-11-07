import { describe, it, expect } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { categories, strategies, tasks, reviewSchedules } from "@/db/schema";
import { buildCompletedDateSet, calculateCurrentStreak } from "@/lib/streak";
import { createInitialGuestData } from "./store";
import { buildReviewsResponse, buildHistoryResponse, buildStatisticsResponse } from "./queries";
import type { GuestData, GuestReview, GuestTask } from "./types";

// 2026-11-04는 수요일 → 이번 주 시작(일요일)은 2026-11-01
const TODAY = "2026-11-04";

function base(): GuestData {
  const d = createInitialGuestData();
  d.categories = [
    { ...d.categories[0], id: "c1", name: "영어", colorHex: "FF0000" },
    { ...d.categories[1], id: "c2", name: "수학", colorHex: "00FF00" },
  ];
  d.strategies = [{ ...d.strategies[0], id: "s1" }];
  return d;
}

function task(id: string, over: Partial<GuestTask> = {}): GuestTask {
  return {
    id,
    userId: "guest",
    categoryId: "c1",
    strategyId: "s1",
    title: id,
    studyDate: "2026-11-01",
    level: 0,
    easinessFactor: 2.5,
    interval: 0,
    repetitions: 0,
    graduated: false,
    graduatedAt: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    ...over,
  };
}

function review(id: string, taskId: string, over: Partial<GuestReview> = {}): GuestReview {
  return {
    id,
    userId: "guest",
    taskId,
    scheduledDate: TODAY,
    reviewOrder: 1,
    status: "pending",
    rating: null,
    completedAt: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    ...over,
  };
}

function withData(tasksList: GuestTask[], reviews: GuestReview[]): GuestData {
  return { ...base(), tasks: tasksList, reviews };
}

const ids = (rows: { review: { id: string } }[]) => rows.map((r) => r.review.id);

describe("buildReviewsResponse", () => {
  it("오늘 예정 pending은 today, 지난 pending은 overdue, 오늘+7일 초과는 제외한다", () => {
    const data = withData(
      [task("t1")],
      [
        review("today", "t1", { scheduledDate: TODAY }),
        review("overdue", "t1", { scheduledDate: "2026-11-03" }),
        review("up1", "t1", { scheduledDate: "2026-11-05" }),
        review("up7", "t1", { scheduledDate: "2026-11-11" }),
        review("far", "t1", { scheduledDate: "2026-11-12" }),
        review("orphan", "missing", { scheduledDate: TODAY }),
      ],
    );
    const res = buildReviewsResponse(data, TODAY);
    expect(ids(res.today)).toEqual(["today"]);
    expect(ids(res.overdue)).toEqual(["overdue"]);
    expect(ids(res.upcoming)).toEqual(["up1", "up7"]);
    expect(res.completed).toEqual([]);
    expect(res.today[0].task.id).toBe("t1");
    expect(res.today[0].category.id).toBe("c1");
    expect(res.today[0].strategy.id).toBe("s1");
  });

  it("졸업한 과제의 일정은 제외한다", () => {
    const data = withData(
      [task("t1", { graduated: true, graduatedAt: "2026-11-02T00:00:00.000Z" })],
      [
        review("a", "t1"),
        review("b", "t1", { scheduledDate: "2026-11-05" }),
        review("c", "t1", { status: "completed", completedAt: "2026-11-04T01:00:00.000Z" }),
      ],
    );
    const res = buildReviewsResponse(data, TODAY);
    expect(res.today).toEqual([]);
    expect(res.upcoming).toEqual([]);
    expect(res.completed).toEqual([]);
  });

  it("오늘 완료한 일정만 completed에 넣는다", () => {
    const data = withData(
      [task("t1")],
      [
        review("done", "t1", { status: "completed", completedAt: "2026-11-04T01:00:00.000Z" }),
        review("catchup", "t1", {
          status: "completed",
          scheduledDate: "2026-11-02",
          completedAt: "2026-11-04T01:00:00.000Z",
        }),
        review("yesterday", "t1", { status: "completed", completedAt: "2026-11-03T01:00:00.000Z" }),
        review("nodate", "t1", { status: "completed", completedAt: null }),
        review("skipped", "t1", { status: "skipped" }),
      ],
    );
    expect(ids(buildReviewsResponse(data, TODAY).completed)).toEqual(["done"]);
  });

  it("completedAt이 UTC 15:00(KST 다음 날 00:00)이면 다음 날로 센다", () => {
    const data = withData(
      [task("t1")],
      [
        review("late", "t1", {
          status: "completed",
          completedAt: "2026-11-03T15:00:00.000Z", // KST 11-04 00:00
        }),
        review("early", "t1", {
          status: "completed",
          completedAt: "2026-11-03T14:59:59.000Z", // KST 11-03 23:59
        }),
      ],
    );
    expect(ids(buildReviewsResponse(data, TODAY).completed)).toEqual(["late"]);
    expect(ids(buildReviewsResponse(data, "2026-11-03").completed)).toEqual([]);
  });
});

describe("buildHistoryResponse", () => {
  const many = () => {
    const reviews: GuestReview[] = [];
    for (let i = 0; i < 25; i++) {
      reviews.push(
        review(`r${i}`, "t1", {
          status: "completed",
          completedAt: new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString(),
        }),
      );
    }
    reviews.push(review("pending", "t1"));
    return withData([task("t1")], reviews);
  };

  it("20개씩 나누고 완료 시각 내림차순으로 정렬한다", () => {
    const data = many();
    const p1 = buildHistoryResponse(data, 1, null);
    const p2 = buildHistoryResponse(data, 2, null);
    expect(p1).toHaveLength(20);
    expect(p1[0].review.id).toBe("r24");
    expect(p1[19].review.id).toBe("r5");
    expect(ids(p2)).toEqual(["r4", "r3", "r2", "r1", "r0"]);
    // 1 미만 페이지는 1페이지로 취급
    expect(buildHistoryResponse(data, 0, null)).toHaveLength(20);
  });

  it("date가 있으면 completedAt의 KST 날짜로 거른다", () => {
    const data = withData(
      [task("t1")],
      [
        review("a", "t1", { status: "completed", completedAt: "2026-11-03T14:59:00.000Z" }),
        review("b", "t1", { status: "completed", completedAt: "2026-11-03T15:00:00.000Z" }),
        review("c", "t1", { status: "completed", completedAt: null }),
      ],
    );
    expect(ids(buildHistoryResponse(data, 1, "2026-11-03"))).toEqual(["a"]);
    expect(ids(buildHistoryResponse(data, 1, "2026-11-04"))).toEqual(["b"]);
    // 형식이 다른 date는 서버처럼 무시한다
    expect(buildHistoryResponse(data, 1, "bad")).toHaveLength(3);
  });
});

describe("buildStatisticsResponse", () => {
  const stats = (data: GuestData, year: string | null = null) =>
    buildStatisticsResponse(data, year, TODAY, 2026);

  it("dailyCounts는 최근 14일 완료 수를 예정일 기준으로 묶는다", () => {
    const done = (id: string, scheduledDate: string) =>
      review(id, "t1", { status: "completed", scheduledDate, completedAt: "2026-11-04T00:00:00.000Z" });
    const data = withData(
      [task("t1")],
      [
        done("a", "2026-11-03"),
        done("b", "2026-10-21"),
        done("c", "2026-11-03"),
        done("old", "2026-10-20"),
        review("p", "t1", { scheduledDate: "2026-11-03" }),
      ],
    );
    expect(stats(data).dailyCounts).toEqual([
      { date: "2026-10-21", count: 1 },
      { date: "2026-11-03", count: 2 },
    ]);
  });

  it("completionRate는 이번 주 일요일부터 오늘까지의 일정만 센다", () => {
    const data = withData(
      [task("t1")],
      [
        review("sun", "t1", { scheduledDate: "2026-11-01", status: "completed" }),
        review("tue", "t1", { scheduledDate: "2026-11-03" }),
        review("today", "t1", { scheduledDate: TODAY, status: "skipped" }),
        review("lastSat", "t1", { scheduledDate: "2026-10-31", status: "completed" }),
        review("future", "t1", { scheduledDate: "2026-11-05" }),
      ],
    );
    expect(stats(data).completionRate).toEqual({ total: 3, completed: 1 });
  });

  it("streak는 lib/streak 결과와 같다", () => {
    const dates = ["2026-11-04", "2026-11-03", "2026-11-02", "2026-10-30"];
    const data = withData(
      [task("t1")],
      dates.map((d, i) => review(`r${i}`, "t1", { scheduledDate: d, status: "completed" })),
    );
    const expected = calculateCurrentStreak(buildCompletedDateSet(dates.map((date) => ({ date }))), TODAY);
    expect(expected).toBe(3);
    expect(stats(data).streak).toEqual({ current: expected });
    // 400일 lookback 밖 데이터는 세지 않는다
    const long: GuestReview[] = [];
    for (let i = 0; i < 402; i++) {
      const d = new Date(Date.UTC(2026, 10, 4) - i * 86400000).toISOString().slice(0, 10);
      long.push(review(`l${i}`, "t1", { scheduledDate: d, status: "completed" }));
    }
    expect(stats(withData([task("t1")], long)).streak.current).toBe(401);
  });

  it("heatmap의 byCategory 색은 #colorHex 형식이다", () => {
    const done = (id: string, taskId: string, scheduledDate = TODAY) =>
      review(id, taskId, { status: "completed", scheduledDate });
    const data = withData(
      [task("t1"), task("t2", { categoryId: "c2" })],
      [done("a", "t1"), done("b", "t1"), done("c", "t2"), done("d", "t1", "2026-11-02"), done("x", "ghost")],
    );
    const hm = stats(data).heatmap;
    expect(hm).toEqual([
      {
        date: TODAY,
        count: 3,
        byCategory: [
          { name: "영어", color: "#FF0000", count: 2 },
          { name: "수학", color: "#00FF00", count: 1 },
        ],
      },
      { date: "2026-11-02", count: 1, byCategory: [{ name: "영어", color: "#FF0000", count: 1 }] },
    ]);
  });

  it("year가 주어지면 heatmapRange가 그 해 1월 1일부터 12월 31일이다", () => {
    const data = withData(
      [task("t1")],
      [
        review("a", "t1", { status: "completed", scheduledDate: "2025-06-01" }),
        review("b", "t1", { status: "completed", scheduledDate: TODAY }),
      ],
    );
    const withYear = stats(data, "2025");
    expect(withYear.heatmapRange).toEqual({ start: "2025-01-01", end: "2025-12-31" });
    expect(withYear.heatmap.map((h) => h.date)).toEqual(["2025-06-01"]);
    expect(withYear.availableYears).toEqual([2026, 2025]);
    const noYear = stats(data, null);
    expect(noYear.heatmapRange).toEqual({ start: "2025-11-04", end: TODAY });
    expect(stats(data, "abc").heatmapRange).toEqual(noYear.heatmapRange);
    expect(stats(withData([], [])).availableYears).toEqual([2026]);
  });

  it("졸업 과제 수를 graduation.count로 돌려준다", () => {
    const data = withData(
      [
        task("t1", { graduated: true, graduatedAt: "2026-11-02T00:00:00.000Z" }),
        task("t2"),
        task("t3", { graduated: true, graduatedAt: "2026-11-03T00:00:00.000Z", categoryId: "c2" }),
      ],
      [
        review("a", "t1", { status: "completed" }),
        review("b", "t1"),
        review("c", "t2", { status: "completed" }),
        review("d", "t3"),
        review("e", "t3", { scheduledDate: "2026-11-05" }),
      ],
    );
    const res = stats(data);
    expect(res.graduation).toEqual({
      count: 2,
      tasks: [
        { id: "t1", categoryId: "c1", graduatedAt: "2026-11-02T00:00:00.000Z" },
        { id: "t3", categoryId: "c2", graduatedAt: "2026-11-03T00:00:00.000Z" },
      ],
    });
    // 카테고리별 성과는 졸업 과제도 포함해 서버처럼 센다
    expect(res.categoryPerformance).toEqual([
      { categoryId: "c1", categoryName: "영어", colorHex: "FF0000", total: 3, completed: 2 },
      { categoryId: "c2", categoryName: "수학", colorHex: "00FF00", total: 2, completed: 0 },
    ]);
  });
});

describe("게스트 행 모양", () => {
  it("게스트 행은 서버 테이블의 모든 컬럼을 가진다", () => {
    const data = withData(
      [task("t1")],
      [review("r1", "t1", { status: "completed", completedAt: "2026-11-04T01:00:00.000Z" })],
    );
    const [row] = buildHistoryResponse(data, 1, null);
    const keys = (o: object) => Object.keys(o).sort();
    expect(keys(row.review)).toEqual(Object.keys(getTableColumns(reviewSchedules)).sort());
    expect(keys(row.task)).toEqual(Object.keys(getTableColumns(tasks)).sort());
    expect(keys(row.category)).toEqual(Object.keys(getTableColumns(categories)).sort());
    expect(keys(row.strategy)).toEqual(Object.keys(getTableColumns(strategies)).sort());
    // 초기 데이터가 만드는 행도 같은 모양이어야 한다
    const init = createInitialGuestData();
    expect(keys(init.categories[0])).toEqual(Object.keys(getTableColumns(categories)).sort());
    expect(keys(init.strategies[0])).toEqual(Object.keys(getTableColumns(strategies)).sort());
  });
});
