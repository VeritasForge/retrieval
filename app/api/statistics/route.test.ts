// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeTestDb, type TestDb } from "@/test/db";
import {
  users,
  categories,
  strategies,
  tasks,
  reviewSchedules,
} from "@/db/schema";
import { today, addDays, getKstDayOfWeek } from "@/lib/utils";

// ── mock 선언 (hoisting) ──────────────────────────────────────────────
const auth = await vi.hoisted(async () => {
  const { createAuthMock } = await import("@/test/auth");
  return createAuthMock();
});
vi.mock("@/lib/auth-utils", () => auth.module);

const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

import { GET } from "./route";

const db = () => dbHolder.db as TestDb;
const TODAY = today();
const WEEK_START = addDays(TODAY, -getKstDayOfWeek(TODAY));

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

async function seedCategory(
  userId: string,
  name = "C",
  colorHex = "112233"
) {
  const [c] = await db()
    .insert(categories)
    .values({ userId, name, iconName: "code", colorHex, displayOrder: 0 })
    .returning();
  return c;
}

async function seedTask(
  userId: string,
  categoryId: string,
  overrides: Partial<typeof tasks.$inferInsert> = {}
) {
  const [strat] = await db()
    .insert(strategies)
    .values({ userId, name: "S", type: "fixed", intervals: [1, 3, 7] })
    .returning();
  const [task] = await db()
    .insert(tasks)
    .values({
      userId,
      categoryId,
      strategyId: strat.id,
      title: "T",
      studyDate: addDays(TODAY, -30),
      ...overrides,
    })
    .returning();
  return task;
}

async function seedReview(
  userId: string,
  taskId: string,
  opts: { scheduledDate: string; status?: "pending" | "completed" }
) {
  await db()
    .insert(reviewSchedules)
    .values({
      userId,
      taskId,
      scheduledDate: opts.scheduledDate,
      reviewOrder: 0,
      status: opts.status ?? "pending",
      completedAt:
        opts.status === "completed"
          ? new Date(`${opts.scheduledDate}T12:00:00Z`)
          : null,
    });
}

function getReq(query = "") {
  return new Request(`http://localhost/api/statistics${query}`);
}

describe("GET /api/statistics", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // [Happy] 7개 집계 + JS 가공이 모두 채워진 전체 응답
  it("[Happy] 전체 통계 응답 구조 + 집계 검증", async () => {
    const userId = await seedUser();
    const cat = await seedCategory(userId, "독서", "10B981");
    const task = await seedTask(userId, cat.id);

    // 오늘/어제 완료 → dailyCounts, streak(오늘+어제=2), heatmap, completionRate
    await seedReview(userId, task.id, {
      scheduledDate: TODAY,
      status: "completed",
    });
    await seedReview(userId, task.id, {
      scheduledDate: addDays(TODAY, -1),
      status: "completed",
    });
    // 이번 주 pending 1건 (completionRate total 증가, completed 아님)
    await seedReview(userId, task.id, {
      scheduledDate: WEEK_START,
      status: "pending",
    });
    auth.setUserId(userId);

    const res = await GET(getReq());
    const json = await res.json();
    expect(res.status).toBe(200);

    // dailyCounts: 완료된 2일치 (각 1건)
    expect(json.dailyCounts.length).toBeGreaterThanOrEqual(2);
    const todayDaily = json.dailyCounts.find(
      (d: { date: string }) => d.date === TODAY
    );
    expect(todayDaily.count).toBe(1);

    // streak: 오늘+어제 연속 = 2
    expect(json.streak.current).toBe(2);

    // completionRate: 이번 주 범위 내 (오늘 완료 + 주시작 pending 등). completed >= 1
    expect(json.completionRate.total).toBeGreaterThanOrEqual(1);
    expect(json.completionRate.completed).toBeGreaterThanOrEqual(1);

    // heatmap: 완료일별 byCategory 색상 # prefix
    expect(json.heatmap.length).toBeGreaterThanOrEqual(2);
    const hmToday = json.heatmap.find(
      (h: { date: string }) => h.date === TODAY
    );
    expect(hmToday.count).toBe(1);
    expect(hmToday.byCategory[0]).toMatchObject({
      name: "독서",
      color: "#10B981",
      count: 1,
    });

    // availableYears: 올해 포함
    expect(json.availableYears).toContain(new Date().getFullYear());

    // categoryPerformance: 카테고리별 total/completed
    expect(json.categoryPerformance).toHaveLength(1);
    expect(json.categoryPerformance[0].categoryName).toBe("독서");
    expect(json.categoryPerformance[0].completed).toBe(2);

    // heatmapRange 기본 (year 미지정): start = today-365, end = today
    expect(json.heatmapRange.end).toBe(TODAY);
    expect(json.heatmapRange.start).toBe(addDays(TODAY, -365));
  });

  // [Boundary] year 파라미터 지정 → heatmapRange가 해당 연도 1/1~12/31
  it("[Boundary] year 파라미터 → heatmapRange 연도 고정", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await GET(getReq("?year=2024"));
    const json = await res.json();
    expect(json.heatmapRange.start).toBe("2024-01-01");
    expect(json.heatmapRange.end).toBe("2024-12-31");
  });

  // [Boundary] 잘못된 year 형식 → 무시하고 기본 범위(today-365 ~ today)
  it("[Boundary] 잘못된 year → 기본 범위", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await GET(getReq("?year=abcd"));
    const json = await res.json();
    expect(json.heatmapRange.start).toBe(addDays(TODAY, -365));
    expect(json.heatmapRange.end).toBe(TODAY);
  });

  // [Boundary] 데이터 없음 → 모든 집계 비어 있고 completionRate 0, streak 0
  it("[Boundary] 데이터 없음 → 빈 집계 + 0값", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);

    const res = await GET(getReq());
    const json = await res.json();
    expect(json.dailyCounts).toEqual([]);
    expect(json.heatmap).toEqual([]);
    expect(json.streak.current).toBe(0);
    expect(json.completionRate).toEqual({ total: 0, completed: 0 });
    expect(json.categoryPerformance).toEqual([]);
    expect(json.graduation.count).toBe(0);
    expect(json.graduation.tasks).toEqual([]);
    // 완료 없음 → availableYears는 올해 1개
    expect(json.availableYears).toEqual([new Date().getFullYear()]);
  });

  // [Boundary] 졸업 task 집계 (graduation.count + tasks)
  it("[Boundary] 졸업 task → graduation 집계", async () => {
    const userId = await seedUser();
    const cat = await seedCategory(userId);
    await seedTask(userId, cat.id, {
      graduated: true,
      graduatedAt: new Date(),
    });
    await seedTask(userId, cat.id, { graduated: false }); // 미졸업 제외
    auth.setUserId(userId);

    const res = await GET(getReq());
    const json = await res.json();
    expect(json.graduation.count).toBe(1);
    expect(json.graduation.tasks).toHaveLength(1);
  });

  // [Boundary] 다른 사용자의 데이터는 모든 집계에서 제외
  it("[Boundary] 다른 사용자의 데이터 제외", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const cat = await seedCategory(other);
    const task = await seedTask(other, cat.id, {
      graduated: true,
      graduatedAt: new Date(),
    });
    await seedReview(other, task.id, {
      scheduledDate: TODAY,
      status: "completed",
    });
    auth.setUserId(me);

    const res = await GET(getReq());
    const json = await res.json();
    expect(json.dailyCounts).toEqual([]);
    expect(json.categoryPerformance).toEqual([]);
    expect(json.graduation.count).toBe(0);
    expect(json.streak.current).toBe(0);
  });

  // [Error] 미인증 → 401
  it("[Error] 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await GET(getReq());
    expect(res.status).toBe(401);
  });

  // [Boundary] weekStatsRows가 비었을 때의 방어 fallback (?. + ?? 0)
  // 실제로 count(*) 집계 쿼리는 항상 1행을 반환하므로 weekStatsRows[0]은 절대
  // undefined가 되지 않는다 → completionRate의 `weekStatsRows[0]?.total ?? 0`
  // fallback 분기는 정상 DB로는 도달 불가능한 방어 코드다. 모든 select 빌더가 빈
  // 배열로 resolve하는 thenable stub db로 교체해 이 분기를 실행시킨다(회귀 고정).
  it("[Boundary] 빈 집계 행 → completionRate fallback 0,0", async () => {
    auth.setUserId("user-1");
    // drizzle 쿼리 빌더를 흉내내는 제네릭 thenable. 모든 체인 메서드는 자신을
    // 돌려주고, await 시 [] 로 resolve → 7개 Promise.all 쿼리 전부 빈 결과.
    const makeEmptyBuilder = () => {
      const builder: Record<string, unknown> = {};
      const methods = [
        "select",
        "from",
        "innerJoin",
        "where",
        "groupBy",
        "orderBy",
        "limit",
      ];
      for (const m of methods) builder[m] = () => builder;
      builder.then = (resolve: (v: unknown[]) => unknown) => resolve([]);
      return builder;
    };
    dbHolder.db = { select: () => makeEmptyBuilder() };

    const res = await GET(getReq());
    const json = await res.json();
    expect(res.status).toBe(200);
    // weekStatsRows[0] === undefined → ?. 단락 + ?? 0 → {0,0}
    expect(json.completionRate).toEqual({ total: 0, completed: 0 });
    expect(json.dailyCounts).toEqual([]);
    expect(json.availableYears).toEqual([new Date().getFullYear()]);
  });
});
