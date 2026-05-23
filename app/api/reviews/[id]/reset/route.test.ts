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
import { calculateFirstReviewDate } from "@/lib/review-scheduler";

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
      studyDate: addDays(TODAY, -30),
      level: 3,
      graduated: true,
      graduatedAt: new Date(),
      ...overrides,
    })
    .returning();
  return task;
}

async function seedReview(
  userId: string,
  taskId: string,
  opts: { status?: "pending" | "completed"; reviewOrder?: number } = {}
) {
  const [r] = await db()
    .insert(reviewSchedules)
    .values({
      userId,
      taskId,
      scheduledDate: addDays(TODAY, -5),
      reviewOrder: opts.reviewOrder ?? 0,
      status: opts.status ?? "pending",
    })
    .returning();
  return r;
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

const NONEXISTENT = "00000000-0000-0000-0000-000000000000";

describe("POST /api/reviews/[id]/reset", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // [Happy] fixed 전략 리뷰 reset → pending 삭제, task 초기화, 첫 스케줄 재생성
  it("[Happy] fixed reset → task 초기화 + 첫 스케줄 재생성", async () => {
    const userId = await seedUser();
    const stratId = await seedStrategy(userId, "fixed", [1, 3, 7]);
    const task = await seedTask(userId, stratId, {
      level: 3,
      graduated: true,
    });
    const review = await seedReview(userId, task.id, { status: "pending" });
    auth.setUserId(userId);

    const res = await POST(new Request("http://localhost"), ctx(review.id));
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);

    // task: level 0, studyDate=today, graduated false, graduatedAt null
    const [t] = await db().select().from(tasks).where(eq(tasks.id, task.id));
    expect(t.level).toBe(0);
    expect(t.studyDate).toBe(TODAY);
    expect(t.graduated).toBe(false);
    expect(t.graduatedAt).toBeNull();

    // 기존 pending 삭제 + 새 pending 1건 (reviewOrder 0, calculateFirstReviewDate)
    const all = await db()
      .select()
      .from(reviewSchedules)
      .where(eq(reviewSchedules.taskId, task.id));
    const pending = all.filter((r) => r.status === "pending");
    expect(pending).toHaveLength(1);
    expect(pending[0].reviewOrder).toBe(0);
    expect(pending[0].scheduledDate).toBe(
      calculateFirstReviewDate(TODAY, "fixed", [1, 3, 7])
    );
  });

  // [Boundary] 기존 completed 리뷰는 보존 (pending만 삭제됨)
  it("[Boundary] reset 시 completed 리뷰는 보존, pending만 삭제", async () => {
    const userId = await seedUser();
    const stratId = await seedStrategy(userId, "fixed", [1, 3]);
    const task = await seedTask(userId, stratId);
    const completed = await seedReview(userId, task.id, {
      status: "completed",
      reviewOrder: 0,
    });
    const pending = await seedReview(userId, task.id, {
      status: "pending",
      reviewOrder: 1,
    });
    auth.setUserId(userId);

    await POST(new Request("http://localhost"), ctx(pending.id));

    const rows = await db()
      .select()
      .from(reviewSchedules)
      .where(eq(reviewSchedules.taskId, task.id));
    // completed 1건 보존 + 새 pending 1건 = 2건 (기존 pending은 삭제됨)
    const completedRows = rows.filter((r) => r.status === "completed");
    const pendingRows = rows.filter((r) => r.status === "pending");
    expect(completedRows.map((r) => r.id)).toContain(completed.id);
    expect(pendingRows.map((r) => r.id)).not.toContain(pending.id);
    expect(pendingRows).toHaveLength(1);
  });

  // [Error] sm2 전략 리뷰 reset → 400 (fixed 전략만 지원)
  it("[Error] sm2 전략 reset → 400", async () => {
    const userId = await seedUser();
    const stratId = await seedStrategy(userId, "sm2", null);
    const task = await seedTask(userId, stratId);
    const review = await seedReview(userId, task.id);
    auth.setUserId(userId);

    const res = await POST(new Request("http://localhost"), ctx(review.id));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("fixed");
  });

  // [Error] 없는 리뷰 id → 404
  it("[Error] 없는 리뷰 id → 404", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(new Request("http://localhost"), ctx(NONEXISTENT));
    expect(res.status).toBe(404);
  });

  // [Error] 다른 사용자의 리뷰 → 404 (소유권 필터)
  it("[Error] 다른 사용자의 리뷰 → 404", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const stratId = await seedStrategy(other, "fixed", [1, 3]);
    const task = await seedTask(other, stratId);
    const review = await seedReview(other, task.id);
    auth.setUserId(me);
    const res = await POST(new Request("http://localhost"), ctx(review.id));
    expect(res.status).toBe(404);
  });

  // [Error] 미인증 → 401
  it("[Error] 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await POST(new Request("http://localhost"), ctx(NONEXISTENT));
    expect(res.status).toBe(401);
  });

  // ── 방어 분기 (FK상 실제로는 도달 불가) ────────────────────────────────
  // review.taskId/task.strategyId는 FK 제약이 있어 review가 있으면 task/strategy도
  // 반드시 존재한다 → !task / !strategy 404 분기는 정상 DB로는 도달 불가능한 방어
  // 코드다. 분기 실행 자체를 검증하기 위해, select 호출 순서대로 결과를 돌려주는
  // 최소 chainable stub db로 교체한다 (route가 쓰는 .select().from().where().limit()
  // 체인만 흉내. 라우트의 방어 의도를 회귀로 고정하는 목적).
  function makeSeqStub(results: unknown[][]) {
    let call = 0;
    const chain = {
      select: () => chain,
      from: () => chain,
      where: () => chain,
      // limit이 then-able이 아니라 await 시 Promise를 반환하도록 limit 자체가
      // Promise를 resolve. route는 `await db.select()...limit(1)` 형태.
      limit: () => Promise.resolve(results[call++] ?? []),
    };
    return chain;
  }

  // [Error] task 없음(방어 분기) → 404
  it("[Error] task 누락(방어 분기) → 404", async () => {
    auth.setUserId("user-1");
    // 1) review 1건 반환 2) task 빈 배열 → !task 분기
    dbHolder.db = makeSeqStub([
      [{ id: "r1", userId: "user-1", taskId: "t-missing" }],
      [],
    ]);

    const res = await POST(new Request("http://localhost"), ctx("r1"));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Not found");
  });

  // [Error] strategy 없음(방어 분기) → 404
  it("[Error] strategy 누락(방어 분기) → 404", async () => {
    auth.setUserId("user-1");
    // 1) review 2) task 3) strategy 빈 배열 → !strategy 분기
    dbHolder.db = makeSeqStub([
      [{ id: "r1", userId: "user-1", taskId: "t1" }],
      [{ id: "t1", strategyId: "s-missing" }],
      [],
    ]);

    const res = await POST(new Request("http://localhost"), ctx("r1"));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Not found");
  });
});
