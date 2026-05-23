// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import {
  users,
  categories,
  strategies,
  tasks,
  reviewSchedules,
} from "@/db/schema";
import { addDays, today } from "@/lib/utils";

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

import { POST } from "./route";

const db = () => dbHolder.db as TestDb;
const TODAY = today();

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

async function seedStrategy(
  userId: string,
  type: "fixed" | "sm2",
  intervals: number[] | null
) {
  const [s] = await db()
    .insert(strategies)
    .values({ userId, name: "S", type, intervals })
    .returning();
  return s.id;
}

async function seedTask(
  userId: string,
  strategyId: string,
  overrides: Partial<typeof tasks.$inferInsert> = {}
) {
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
  const [task] = await db()
    .insert(tasks)
    .values({
      userId,
      categoryId: cat.id,
      strategyId,
      title: "T",
      studyDate: addDays(TODAY, -10),
      ...overrides,
    })
    .returning();
  return task;
}

async function seedReview(
  userId: string,
  taskId: string,
  opts: { reviewOrder?: number; status?: "pending" | "completed" } = {}
) {
  const [r] = await db()
    .insert(reviewSchedules)
    .values({
      userId,
      taskId,
      scheduledDate: TODAY,
      reviewOrder: opts.reviewOrder ?? 0,
      status: opts.status ?? "pending",
    })
    .returning();
  return r;
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function postReq(body: unknown) {
  return new Request("http://localhost/api/reviews/x/complete", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

const NONEXISTENT = "00000000-0000-0000-0000-000000000000";

describe("POST /api/reviews/[id]/complete", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // ── fixed 전략 ──────────────────────────────────────────────────────
  // [Happy] fixed, 다음 레벨 존재 → 완료 처리 + level++ + 다음 스케줄 생성
  it("[Happy] fixed 완료 → level++ + 다음 리뷰 스케줄 생성", async () => {
    const userId = await seedUser();
    const stratId = await seedStrategy(userId, "fixed", [1, 3, 7]);
    const task = await seedTask(userId, stratId, { level: 0 });
    const review = await seedReview(userId, task.id, { reviewOrder: 0 });
    auth.setUserId(userId);

    const res = await POST(postReq({ rating: 2 }), ctx(review.id));
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);

    // 원 리뷰는 completed로 claim됨
    const [claimed] = await db()
      .select()
      .from(reviewSchedules)
      .where(eq(reviewSchedules.id, review.id));
    expect(claimed.status).toBe("completed");
    expect(claimed.rating).toBe(2);
    expect(claimed.completedAt).not.toBeNull();

    // task.level 증가
    const [t] = await db().select().from(tasks).where(eq(tasks.id, task.id));
    expect(t.level).toBe(1);
    expect(t.graduated).toBe(false);

    // 다음 스케줄 1건 생성 (pending, reviewOrder=nextLevel=1)
    const all = await db()
      .select()
      .from(reviewSchedules)
      .where(eq(reviewSchedules.taskId, task.id));
    const pending = all.filter((r) => r.status === "pending");
    expect(pending).toHaveLength(1);
    expect(pending[0].reviewOrder).toBe(1);
  });

  // [Boundary] fixed, 마지막 레벨 완료 → graduated=true + 다음 스케줄 없음
  it("[Boundary] fixed 마지막 레벨 완료 → graduated + 스케줄 없음", async () => {
    const userId = await seedUser();
    const stratId = await seedStrategy(userId, "fixed", [1, 3]);
    // level=1 → nextLevel=2 >= intervals.length(2) → 졸업
    const task = await seedTask(userId, stratId, { level: 1 });
    const review = await seedReview(userId, task.id, { reviewOrder: 1 });
    auth.setUserId(userId);

    const res = await POST(postReq({ rating: 3 }), ctx(review.id));
    expect(res.status).toBe(200);

    const [t] = await db().select().from(tasks).where(eq(tasks.id, task.id));
    expect(t.graduated).toBe(true);
    expect(t.graduatedAt).not.toBeNull();
    const pending = (
      await db().select().from(reviewSchedules).where(eq(reviewSchedules.taskId, task.id))
    ).filter((r) => r.status === "pending");
    expect(pending).toHaveLength(0);
  });

  // ── sm2 전략 ────────────────────────────────────────────────────────
  // [Happy] sm2, rating 양호 → easinessFactor/interval/repetitions 갱신 + 다음 스케줄
  it("[Happy] sm2 완료 → SM-2 필드 갱신 + 다음 스케줄 생성", async () => {
    const userId = await seedUser();
    const stratId = await seedStrategy(userId, "sm2", null);
    const task = await seedTask(userId, stratId, {
      easinessFactor: 2.5,
      interval: 0,
      repetitions: 0,
    });
    const review = await seedReview(userId, task.id, { reviewOrder: 0 });
    auth.setUserId(userId);

    const res = await POST(postReq({ rating: 2 }), ctx(review.id));
    expect(res.status).toBe(200);

    const [t] = await db().select().from(tasks).where(eq(tasks.id, task.id));
    expect(t.repetitions).toBe(1); // 0 → 1
    expect(t.interval).toBe(1);
    // SM-2 손계산 (rating 2 → quality 4): repetitions 0 → interval=1.
    // EF = 2.5 + (0.1 - (5-4)*(0.08 + (5-4)*0.02)) = 2.5 + (0.1 - 0.1) = 2.5 (불변).
    // taskUpdate가 실제로 easinessFactor/interval을 DB에 쓰는지 핀다운 (RR02).
    expect(t.easinessFactor).toBeCloseTo(2.5, 5);
    expect(t.graduated).toBe(false);

    const pending = (
      await db().select().from(reviewSchedules).where(eq(reviewSchedules.taskId, task.id))
    ).filter((r) => r.status === "pending");
    expect(pending).toHaveLength(1);
    expect(pending[0].reviewOrder).toBe(1); // claimed.reviewOrder(0) + 1
  });

  // [Boundary] sm2, rating 미지정 → 기본 rating 2로 처리 (route default)
  it("[Boundary] sm2 rating 미지정 → 기본 2로 처리", async () => {
    const userId = await seedUser();
    const stratId = await seedStrategy(userId, "sm2", null);
    const task = await seedTask(userId, stratId, {
      easinessFactor: 2.5,
      interval: 0,
      repetitions: 0,
    });
    const review = await seedReview(userId, task.id, { reviewOrder: 0 });
    auth.setUserId(userId);

    const res = await POST(postReq({}), ctx(review.id));
    expect(res.status).toBe(200);
    const [t] = await db().select().from(tasks).where(eq(tasks.id, task.id));
    // rating 2 → quality 4 (>=3) → repetitions 0→1
    expect(t.repetitions).toBe(1);
  });

  // [Boundary] sm2, rating 0/1 (quality<3) → repetitions/interval 리셋 분기
  // calculateSm2: quality<3이면 repetitions=0, interval=1 (졸업 임계 미만 → not graduated).
  // 손계산(PGLite/유닛 검증):
  //   rating=0(quality 0): repetitions=0, interval=1, EF=2.5-0.8=1.7
  //   rating=1(quality 2): repetitions=0, interval=1, EF=2.5-0.32=2.18
  // 사전 상태 repetitions=3/interval=10이 리셋되는지, 새 schedule(interval=1)이 도는지 검증.
  it.each([
    { rating: 0, expectedEf: 1.7 },
    { rating: 1, expectedEf: 2.18 },
  ])(
    "[Boundary] sm2 rating $rating (quality<3) → repetitions/interval 리셋",
    async ({ rating, expectedEf }) => {
      const userId = await seedUser();
      const stratId = await seedStrategy(userId, "sm2", null);
      const task = await seedTask(userId, stratId, {
        easinessFactor: 2.5,
        interval: 10,
        repetitions: 3,
      });
      const review = await seedReview(userId, task.id, { reviewOrder: 2 });
      auth.setUserId(userId);

      const res = await POST(postReq({ rating }), ctx(review.id));
      expect(res.status).toBe(200);

      const [t] = await db().select().from(tasks).where(eq(tasks.id, task.id));
      expect(t.repetitions).toBe(0); // 3 → 0 리셋
      expect(t.interval).toBe(1); // 10 → 1 리셋
      expect(t.easinessFactor).toBeCloseTo(expectedEf, 5);
      expect(t.graduated).toBe(false); // interval 1 <= 180

      // 새 schedule이 interval=1로 1건 생성 (reviewOrder = claimed(2) + 1 = 3)
      const pending = (
        await db()
          .select()
          .from(reviewSchedules)
          .where(eq(reviewSchedules.taskId, task.id))
      ).filter((r) => r.status === "pending");
      expect(pending).toHaveLength(1);
      expect(pending[0].reviewOrder).toBe(3);
    }
  );

  // [Boundary] sm2, interval이 졸업 임계 초과 → graduated + 스케줄 없음
  it("[Boundary] sm2 interval 졸업 임계 초과 → graduated", async () => {
    const userId = await seedUser();
    const stratId = await seedStrategy(userId, "sm2", null);
    // repetitions>=2 + 큰 interval → round(interval*EF) > 180 → 졸업
    const task = await seedTask(userId, stratId, {
      easinessFactor: 2.5,
      interval: 100,
      repetitions: 5,
    });
    const review = await seedReview(userId, task.id, { reviewOrder: 0 });
    auth.setUserId(userId);

    const res = await POST(postReq({ rating: 3 }), ctx(review.id));
    expect(res.status).toBe(200);
    const [t] = await db().select().from(tasks).where(eq(tasks.id, task.id));
    expect(t.graduated).toBe(true);
    const pending = (
      await db().select().from(reviewSchedules).where(eq(reviewSchedules.taskId, task.id))
    ).filter((r) => r.status === "pending");
    expect(pending).toHaveLength(0);
  });

  // ── 공통/에러 ───────────────────────────────────────────────────────
  // [Boundary] 이미 completed인 리뷰 재완료 → claim 실패 → 404 (atomic claim 분기)
  // 동시성 자체는 PGLite 단일 연결로 증명 불가 — claim 미스 분기 실행만 검증.
  it("[Boundary] 이미 완료된 리뷰 → claim 실패 404", async () => {
    const userId = await seedUser();
    const stratId = await seedStrategy(userId, "fixed", [1, 3]);
    const task = await seedTask(userId, stratId);
    const review = await seedReview(userId, task.id, { status: "completed" });
    auth.setUserId(userId);

    const res = await POST(postReq({ rating: 2 }), ctx(review.id));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toContain("already completed");
  });

  // [Error] 검증 실패 (rating 범위 초과) → 400
  it("[Error] rating 범위 초과 → 400", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(postReq({ rating: 99 }), ctx(NONEXISTENT));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeDefined();
  });

  // [Error] 다른 사용자의 리뷰 → claim 실패 404 (소유권 필터)
  it("[Error] 다른 사용자의 리뷰 → 404", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const stratId = await seedStrategy(other, "fixed", [1, 3]);
    const task = await seedTask(other, stratId);
    const review = await seedReview(other, task.id);
    auth.setUserId(me);

    const res = await POST(postReq({ rating: 2 }), ctx(review.id));
    expect(res.status).toBe(404);
  });

  // [Error] 미인증 → 401
  it("[Error] 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await POST(postReq({ rating: 2 }), ctx(NONEXISTENT));
    expect(res.status).toBe(401);
  });
});
