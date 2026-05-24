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

/**
 * KST 날짜 문자열 + KST 벽시계 시각(h, min)을 UTC instant로 변환.
 * lib/utils의 dateStringToKstMillis와 동일 산술(KST=UTC+9, 세션 TZ 무관).
 * 예: kstInstant("2026-05-03", 8, 30) = 2026-05-02T23:30:00Z (= KST 05-03 08:30).
 */
function kstInstant(dateStr: string, h: number, min: number): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, h - 9, min, 0, 0));
}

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
    /** completed 건의 완료 시각을 명시적 instant로 고정(KST 경계 테스트용). 지정 시 completedOn 무시. */
    completedAt?: Date;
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
      // completed인 경우 KST 날짜가 지정 날짜와 일치하도록 그 날의 UTC 정오로 고정.
      // route는 date(completedAt AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Seoul') = today
      // 로 필터 → UTC 정오(=KST 21:00)는 같은 KST 날짜이므로 경계와 무관하게 안전.
      // completedAt 명시 시 그 instant를 그대로 사용(KST 00:00–09:00 경계 검증).
      completedAt:
        opts.status === "completed"
          ? opts.completedAt ??
            new Date(`${opts.completedOn ?? opts.scheduledDate}T12:00:00Z`)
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

  // [Boundary] KST 00:00–09:00 완료 건이 completed에 포함 (UTC date 버그 회귀 방지)
  //
  // completedAt은 timestamp WITHOUT tz(naive)라 drizzle는 JS Date를 UTC 벽시계로 저장한다.
  // KST 00:00–09:00 = 전날 15:00Z–23:59Z이므로 naive의 *UTC* 날짜는 전날이 된다.
  // 구(버그) 표현 `completedAt::date = today::date`는 이 건을 전날로 버킷해 completed에서
  // 누락했다. route를 date(completedAt AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Seoul')=today로
  // 고친 뒤에는 올바른 KST 날짜(TODAY)로 잡혀야 한다.
  //
  // 기대값은 PGLite 실증으로 도출 (fix는 세션 TZ 독립 — 기본 Etc/GMT-9 포함 어느 세션에서도 동일):
  //   KST TODAY 08:30 = 전날 23:30Z → 신표현 KST=TODAY (match=true), 구표현 ::date=전날(누락).
  it("[Boundary] KST 00:00–09:00 완료 건이 completed에 포함 (UTC date 버그 회귀)", async () => {
    const userId = await seedUser();
    const { taskId } = await seedTask(userId);
    // 오늘 예정 + 오늘(KST) 08:30 완료. naive 저장값은 전날 23:30 → 구 버그에선 누락되던 케이스.
    await seedReview(userId, taskId, {
      scheduledDate: TODAY,
      status: "completed",
      reviewOrder: 0,
      completedAt: kstInstant(TODAY, 8, 30),
    });
    auth.setUserId(userId);

    const res = await GET();
    const json = await res.json();
    expect(json.completed).toHaveLength(1);
    expect(json.completed[0].review.scheduledDate).toBe(TODAY);
  });

  // [Boundary] KST 자정 정각(00:00) 완료 건도 당일 completed에 포함.
  // 실증: KST TODAY 00:00 = 전날 15:00Z → 신표현 KST=TODAY (match=true).
  it("[Boundary] KST 자정 정각 완료 건이 completed에 포함", async () => {
    const userId = await seedUser();
    const { taskId } = await seedTask(userId);
    await seedReview(userId, taskId, {
      scheduledDate: TODAY,
      status: "completed",
      reviewOrder: 0,
      completedAt: kstInstant(TODAY, 0, 0),
    });
    auth.setUserId(userId);

    const res = await GET();
    const json = await res.json();
    expect(json.completed).toHaveLength(1);
  });

  // [Boundary] 익일 KST 00:00–09:00 완료 건(= TODAY 15:00Z–23:59Z)은 completed에서 제외.
  // 구 표현 `completedAt::date`는 UTC 날짜가 TODAY라 잘못 포함했다. 신표현은 KST 익일로 분리.
  // 실증: KST (TODAY+1) 00:00 = TODAY 15:00Z → 신표현 KST=TODAY+1 (match=false).
  it("[Boundary] 익일 KST 00:00 완료 건은 completed에서 제외 (UTC date 오포함 버그 회귀)", async () => {
    const userId = await seedUser();
    const { taskId } = await seedTask(userId);
    await seedReview(userId, taskId, {
      scheduledDate: TODAY,
      status: "completed",
      reviewOrder: 0,
      completedAt: kstInstant(TOMORROW, 0, 0), // = TODAY 15:00Z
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
