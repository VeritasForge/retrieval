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
import { today, addDays } from "@/lib/utils";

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

// 실제 KST today를 기준으로 상대 날짜를 만들어 today() 의존 로직을 검증한다.
const TODAY = today();
const YESTERDAY = addDays(TODAY, -1);
const TOMORROW = addDays(TODAY, 1);
const IN_3_DAYS = addDays(TODAY, 3);
const IN_10_DAYS = addDays(TODAY, 10);

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

async function seedTask(
  userId: string,
  graduated = false
): Promise<{ taskId: string; categoryId: string; strategyId: string }> {
  const [cat] = await db()
    .insert(categories)
    .values({
      userId,
      name: "C",
      iconName: "code",
      colorHex: "111111",
      displayOrder: 0,
    })
    .returning();
  const [strat] = await db()
    .insert(strategies)
    .values({ userId, name: "S", type: "fixed", intervals: [1, 3, 7] })
    .returning();
  const [task] = await db()
    .insert(tasks)
    .values({
      userId,
      categoryId: cat.id,
      strategyId: strat.id,
      title: "T",
      studyDate: addDays(TODAY, -30),
      graduated,
    })
    .returning();
  return { taskId: task.id, categoryId: cat.id, strategyId: strat.id };
}

async function seedReview(
  userId: string,
  taskId: string,
  opts: {
    scheduledDate: string;
    status?: "pending" | "completed";
    reviewOrder?: number;
    /** completed 건의 완료일(YYYY-MM-DD). 미지정 시 scheduledDate를 사용. */
    completedOn?: string;
  }
) {
  await db()
    .insert(reviewSchedules)
    .values({
      userId,
      taskId,
      scheduledDate: opts.scheduledDate,
      reviewOrder: opts.reviewOrder ?? 0,
      status: opts.status ?? "pending",
      // completed인 경우 completedAt::date가 지정 날짜와 일치하도록 그 날의 UTC
      // 정오로 고정. PGLite는 naive timestamp의 UTC 날짜 부분을 ::date로 캐스팅하므로
      // (route는 completedAt::date = today::date로 필터).
      completedAt:
        opts.status === "completed"
          ? new Date(`${opts.completedOn ?? opts.scheduledDate}T12:00:00Z`)
          : null,
    });
}

describe("GET /api/reviews", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // [Happy] today/overdue/completed/upcoming 4 섹션으로 분류
  it("[Happy] today/overdue/completed/upcoming 분류", async () => {
    const userId = await seedUser();
    const { taskId } = await seedTask(userId);
    await seedReview(userId, taskId, { scheduledDate: TODAY, reviewOrder: 0 }); // today (pending)
    await seedReview(userId, taskId, { scheduledDate: YESTERDAY, reviewOrder: 1 }); // overdue (pending)
    await seedReview(userId, taskId, {
      scheduledDate: TODAY,
      status: "completed",
      reviewOrder: 2,
    }); // completed today
    await seedReview(userId, taskId, { scheduledDate: IN_3_DAYS, reviewOrder: 3 }); // upcoming (<=7d)
    auth.setUserId(userId);

    const res = await GET();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.today).toHaveLength(1);
    expect(json.today[0].review.scheduledDate).toBe(TODAY);
    expect(json.overdue).toHaveLength(1);
    expect(json.overdue[0].review.scheduledDate).toBe(YESTERDAY);
    expect(json.completed).toHaveLength(1);
    expect(json.upcoming).toHaveLength(1);
    expect(json.upcoming[0].review.scheduledDate).toBe(IN_3_DAYS);
  });

  // [Boundary] 7일 초과 upcoming은 제외 (interval '7 days' 경계)
  it("[Boundary] 7일 초과 예정은 upcoming 제외", async () => {
    const userId = await seedUser();
    const { taskId } = await seedTask(userId);
    await seedReview(userId, taskId, { scheduledDate: IN_10_DAYS });
    auth.setUserId(userId);

    const res = await GET();
    const json = await res.json();
    expect(json.upcoming).toHaveLength(0);
  });

  // [Boundary] graduated task의 리뷰는 모든 섹션에서 제외
  it("[Boundary] graduated task 리뷰는 제외", async () => {
    const userId = await seedUser();
    const { taskId } = await seedTask(userId, true); // graduated
    await seedReview(userId, taskId, { scheduledDate: TODAY });
    await seedReview(userId, taskId, { scheduledDate: TOMORROW });
    auth.setUserId(userId);

    const res = await GET();
    const json = await res.json();
    expect(json.today).toHaveLength(0);
    expect(json.upcoming).toHaveLength(0);
  });

  // [Boundary] overdue 날짜에 완료된 catch-up은 completed 섹션에서 제외
  // (route 주석: 오늘 예정이었던 review만 completed에 표시)
  it("[Boundary] overdue 날짜 완료 건은 completed에서 제외", async () => {
    const userId = await seedUser();
    const { taskId } = await seedTask(userId);
    // 어제 예정인데 오늘 완료 → 메인 쿼리엔 잡히지만(completedAt::date=today)
    // completed 섹션은 scheduledDate===today만 표시하므로 제외 대상.
    await seedReview(userId, taskId, {
      scheduledDate: YESTERDAY,
      status: "completed",
      completedOn: TODAY,
    });
    auth.setUserId(userId);

    const res = await GET();
    const json = await res.json();
    expect(json.completed).toHaveLength(0);
  });

  // [Boundary] 다른 사용자의 리뷰는 제외
  it("[Boundary] 다른 사용자의 리뷰는 제외", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const { taskId } = await seedTask(other);
    await seedReview(other, taskId, { scheduledDate: TODAY });
    auth.setUserId(me);

    const res = await GET();
    const json = await res.json();
    expect(json.today).toHaveLength(0);
    expect(json.overdue).toHaveLength(0);
  });

  // [Error] 미인증 → 401
  it("[Error] 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });
});
