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

import { GET, PATCH, DELETE } from "./route";

const db = () => dbHolder.db as TestDb;

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

async function seedTask(userId: string, title = "T") {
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
    .values({ userId, name: "S", type: "fixed", intervals: [1] })
    .returning();
  const [task] = await db()
    .insert(tasks)
    .values({
      userId,
      categoryId: cat.id,
      strategyId: strat.id,
      title,
      studyDate: "2026-05-01",
    })
    .returning();
  return task;
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function patchReq(body: unknown) {
  return new Request("http://localhost/api/tasks/x", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

const NONEXISTENT = "00000000-0000-0000-0000-000000000000";

describe("GET/PATCH/DELETE /api/tasks/[id]", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // ── GET ────────────────────────────────────────────────────────────
  // [Happy] 본인 task 단건 반환
  it("[Happy] GET → 본인 task 반환", async () => {
    const userId = await seedUser();
    const task = await seedTask(userId, "내할일");
    auth.setUserId(userId);

    const res = await GET(new Request("http://localhost"), ctx(task.id));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.id).toBe(task.id);
    expect(json.title).toBe("내할일");
  });

  // [Boundary] 다른 사용자의 task → 404 (userId 필터)
  it("[Boundary] GET → 다른 사용자의 task는 404", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const task = await seedTask(other);
    auth.setUserId(me);
    const res = await GET(new Request("http://localhost"), ctx(task.id));
    expect(res.status).toBe(404);
  });

  // [Error] 존재하지 않는 id → 404
  it("[Error] GET 없는 id → 404", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await GET(new Request("http://localhost"), ctx(NONEXISTENT));
    expect(res.status).toBe(404);
  });

  // [Error] 미인증 → 401
  it("[Error] GET 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await GET(new Request("http://localhost"), ctx(NONEXISTENT));
    expect(res.status).toBe(401);
  });

  // ── PATCH ──────────────────────────────────────────────────────────
  // [Happy] body 필드 갱신 → 200 + DB 반영
  it("[Happy] PATCH title 수정 → 200 + DB 갱신", async () => {
    const userId = await seedUser();
    const task = await seedTask(userId, "원래");
    auth.setUserId(userId);

    const res = await PATCH(patchReq({ title: "수정됨" }), ctx(task.id));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("수정됨");

    const rows = await db().select().from(tasks).where(eq(tasks.id, task.id));
    expect(rows[0].title).toBe("수정됨");
  });

  // [Boundary] 다른 사용자의 task PATCH → 404 (소유권 필터, 갱신 안 됨)
  it("[Boundary] PATCH 다른 사용자의 task → 404", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const task = await seedTask(other, "남의것");
    auth.setUserId(me);

    const res = await PATCH(patchReq({ title: "탈취시도" }), ctx(task.id));
    expect(res.status).toBe(404);
    const rows = await db().select().from(tasks).where(eq(tasks.id, task.id));
    expect(rows[0].title).toBe("남의것"); // 변경 안 됨
  });

  // [Error] 없는 id PATCH → 404
  it("[Error] PATCH 없는 id → 404", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await PATCH(patchReq({ title: "x" }), ctx(NONEXISTENT));
    expect(res.status).toBe(404);
  });

  // [Error] 미인증 PATCH → 401
  it("[Error] PATCH 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await PATCH(patchReq({ title: "x" }), ctx(NONEXISTENT));
    expect(res.status).toBe(401);
  });

  // ── DELETE ─────────────────────────────────────────────────────────
  // [Happy] task + 연관 리뷰 스케줄 모두 삭제 → success
  it("[Happy] DELETE → task와 연관 리뷰 스케줄 삭제", async () => {
    const userId = await seedUser();
    const task = await seedTask(userId);
    await db().insert(reviewSchedules).values({
      userId,
      taskId: task.id,
      scheduledDate: "2026-05-02",
      reviewOrder: 0,
    });
    auth.setUserId(userId);

    const res = await DELETE(new Request("http://localhost"), ctx(task.id));
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);

    expect(await db().select().from(tasks).where(eq(tasks.id, task.id))).toHaveLength(0);
    expect(
      await db().select().from(reviewSchedules).where(eq(reviewSchedules.taskId, task.id))
    ).toHaveLength(0);
  });

  // [Boundary] 다른 사용자의 task DELETE → success지만 실제로는 미삭제(소유권 필터)
  it("[Boundary] DELETE 다른 사용자의 task → 미삭제", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const task = await seedTask(other);
    auth.setUserId(me);

    const res = await DELETE(new Request("http://localhost"), ctx(task.id));
    expect(res.status).toBe(200); // 핸들러는 항상 success 반환
    // 소유자가 아니므로 실제로 삭제되지 않음
    expect(await db().select().from(tasks).where(eq(tasks.id, task.id))).toHaveLength(1);
  });

  // [Error] 미인증 DELETE → 401 + DB 미변경
  it("[Error] DELETE 미인증 → 401 + DB 미변경", async () => {
    const userId = await seedUser();
    const task = await seedTask(userId);
    auth.setUserId(null);

    const res = await DELETE(new Request("http://localhost"), ctx(task.id));
    expect(res.status).toBe(401);
    expect(await db().select().from(tasks).where(eq(tasks.id, task.id))).toHaveLength(1);
  });
});
