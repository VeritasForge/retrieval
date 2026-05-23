// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { sql } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import {
  users,
  categories,
  strategies,
  tasks,
  reviewSchedules,
} from "@/db/schema";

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

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

async function seedGraph(userId: string) {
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
      studyDate: "2026-05-01",
    })
    .returning();
  return { cat, strat, task };
}

/** completedAt(UTC timestamp)을 명시해 completed review 1건 삽입. */
async function seedCompletedReview(
  userId: string,
  taskId: string,
  opts: { reviewOrder: number; scheduledDate: string; completedAt: Date }
) {
  await db()
    .insert(reviewSchedules)
    .values({
      userId,
      taskId,
      scheduledDate: opts.scheduledDate,
      reviewOrder: opts.reviewOrder,
      status: "completed",
      completedAt: opts.completedAt,
    });
}

function getReq(query = "") {
  return new Request(`http://localhost/api/history${query}`);
}

describe("GET /api/history", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    // 프로덕션(UTC 세션)을 모사하기 위해 PGLite 세션 TZ를 UTC로 명시 고정한다.
    // PGLite 기본 세션 TZ는 Etc/GMT-9(우연히 KST 오프셋)라, 고정하지 않으면
    // date(... AT TIME ZONE 'Asia/Seoul')의 결과가 세션 TZ에 따라 달라진다(아래 KST 테스트 주석 참조).
    await made.db.execute(sql`SET TIME ZONE 'UTC'`);
    dbHolder.db = made.db;
  });

  // [Happy] 완료 리뷰를 JOIN하여 review/task/category/strategy를 completedAt desc로 반환
  it("[Happy] 완료 리뷰를 JOIN해 completedAt desc로 반환", async () => {
    const userId = await seedUser();
    const { cat, strat, task } = await seedGraph(userId);
    await seedCompletedReview(userId, task.id, {
      reviewOrder: 0,
      scheduledDate: "2026-05-02",
      completedAt: new Date("2026-05-02T01:00:00Z"),
    });
    await seedCompletedReview(userId, task.id, {
      reviewOrder: 1,
      scheduledDate: "2026-05-04",
      completedAt: new Date("2026-05-04T01:00:00Z"),
    });
    auth.setUserId(userId);

    const res = await GET(getReq());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toHaveLength(2);
    // desc → 최신(2026-05-04) 먼저
    expect(json[0].review.reviewOrder).toBe(1);
    expect(json[1].review.reviewOrder).toBe(0);
    // JOIN된 연관 엔티티가 포함됨
    expect(json[0].task.id).toBe(task.id);
    expect(json[0].category.id).toBe(cat.id);
    expect(json[0].strategy.id).toBe(strat.id);
  });

  // [Boundary] pending 리뷰는 제외 (status=completed 필터)
  it("[Boundary] pending 리뷰는 제외", async () => {
    const userId = await seedUser();
    const { task } = await seedGraph(userId);
    await db().insert(reviewSchedules).values({
      userId,
      taskId: task.id,
      scheduledDate: "2026-05-02",
      reviewOrder: 0,
      status: "pending",
    });
    auth.setUserId(userId);

    const res = await GET(getReq());
    expect(await res.json()).toEqual([]);
  });

  // [Boundary] date 파라미터(AT TIME ZONE 'Asia/Seoul') — KST 기준 날짜 버킷팅
  //
  // 실제 동작(PGLite로 핀다운, UTC 세션 고정):
  //   completed_at은 `timestamp`(WITHOUT tz)이고 drizzle은 JS Date를 UTC 벽시계로
  //   naive 저장한다 (예: 2026-05-03T16:00Z → 저장값 "2026-05-03 16:00:00").
  //   route의 `date(completed_at AT TIME ZONE 'Asia/Seoul')`는
  //     1) naive 벽시계를 Seoul 로컬로 해석 → timestamptz (= UTC instant − 9h)
  //     2) 그 timestamptz의 date를 세션 TZ(여기선 UTC 고정)로 계산
  //   순효과: 버킷 = date(UTC_instant − 9h). 경계는 09:00:00Z (09:00Z−9h=00:00).
  //   세션 TZ를 UTC로 고정했기에 결과는 결정적·세션무관(미고정 시 Etc/GMT-9에선 달라짐).
  //
  // 따라서 KST 자정(2026-05-03 00:00 KST = 2026-05-02 15:00Z)과 무관하게,
  // date=2026-05-03 매칭 = (UTC_instant−9h)의 날짜가 2026-05-03인 건이다.
  it("[Boundary] date 파라미터로 날짜 버킷 필터 (UTC 세션 고정)", async () => {
    const userId = await seedUser();
    const { task } = await seedGraph(userId);
    // 2026-05-03T16:00Z − 9h = 2026-05-03 07:00 → 버킷 2026-05-03 (매칭 대상)
    await seedCompletedReview(userId, task.id, {
      reviewOrder: 0,
      scheduledDate: "2026-05-03",
      completedAt: new Date("2026-05-03T16:00:00Z"),
    });
    // 2026-05-02T16:00Z − 9h = 2026-05-02 07:00 → 버킷 2026-05-02 (제외 대상)
    await seedCompletedReview(userId, task.id, {
      reviewOrder: 1,
      scheduledDate: "2026-05-02",
      completedAt: new Date("2026-05-02T16:00:00Z"),
    });
    auth.setUserId(userId);

    const res = await GET(getReq("?date=2026-05-03"));
    const json = await res.json();
    expect(json).toHaveLength(1);
    expect(json[0].review.reviewOrder).toBe(0); // 버킷 2026-05-03 건만
  });

  // [Boundary] 잘못된 date 형식은 무시(필터 미적용) → 전체 완료 반환
  it("[Boundary] 형식 안 맞는 date는 무시 → 필터 미적용", async () => {
    const userId = await seedUser();
    const { task } = await seedGraph(userId);
    await seedCompletedReview(userId, task.id, {
      reviewOrder: 0,
      scheduledDate: "2026-05-02",
      completedAt: new Date("2026-05-02T02:00:00Z"),
    });
    auth.setUserId(userId);

    const res = await GET(getReq("?date=not-a-date"));
    expect(await res.json()).toHaveLength(1);
  });

  // [Boundary] 페이지네이션 — page=2면 limit 20 offset 20 (1페이지 분량은 안 보임)
  it("[Boundary] page=2 → offset 20 적용", async () => {
    const userId = await seedUser();
    const { task } = await seedGraph(userId);
    // 21건 삽입 (completedAt 다르게 → 정렬 안정)
    for (let i = 0; i < 21; i++) {
      await seedCompletedReview(userId, task.id, {
        reviewOrder: i,
        scheduledDate: "2026-05-02",
        completedAt: new Date(Date.UTC(2026, 4, 2, 0, 0, i)),
      });
    }
    auth.setUserId(userId);

    const page1 = await GET(getReq("?page=1"));
    expect(await page1.json()).toHaveLength(20);
    const page2 = await GET(getReq("?page=2"));
    expect(await page2.json()).toHaveLength(1); // 21 - 20
  });

  // [Boundary] 다른 사용자의 완료 리뷰는 제외
  it("[Boundary] 다른 사용자의 리뷰는 제외", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const { task } = await seedGraph(other);
    await seedCompletedReview(other, task.id, {
      reviewOrder: 0,
      scheduledDate: "2026-05-02",
      completedAt: new Date("2026-05-02T02:00:00Z"),
    });
    auth.setUserId(me);

    const res = await GET(getReq());
    expect(await res.json()).toEqual([]);
  });

  // [Error] 미인증 → 401
  it("[Error] 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await GET(getReq());
    expect(res.status).toBe(401);
  });
});
