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

import { GET, POST } from "./route";

const db = () => dbHolder.db as TestDb;

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

async function seedCategory(userId: string) {
  const [c] = await db()
    .insert(categories)
    .values({
      userId,
      name: "C",
      iconName: "code",
      colorHex: "111111",
      displayOrder: 0,
    })
    .returning();
  return c.id;
}

async function seedStrategy(
  userId: string,
  type: "fixed" | "sm2" = "fixed",
  intervals: number[] | null = [1, 3, 7]
) {
  const [s] = await db()
    .insert(strategies)
    .values({ userId, name: "S", type, intervals })
    .returning();
  return s.id;
}

function postReq(body: unknown) {
  return new Request("http://localhost/api/tasks", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("GET/POST /api/tasks", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // ── GET ────────────────────────────────────────────────────────────
  // [Happy] 본인 task 반환
  it("[Happy] GET → 본인 task 반환", async () => {
    const userId = await seedUser();
    const catId = await seedCategory(userId);
    const stratId = await seedStrategy(userId);
    await db().insert(tasks).values({
      userId,
      categoryId: catId,
      strategyId: stratId,
      title: "할일",
      studyDate: "2026-05-01",
    });
    auth.setUserId(userId);

    const res = await GET();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toHaveLength(1);
    expect(json[0].title).toBe("할일");
  });

  // [Boundary] task 없으면 빈 배열
  it("[Boundary] GET → task 없으면 []", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await GET();
    expect(await res.json()).toEqual([]);
  });

  // [Boundary] 다른 사용자의 task는 제외
  it("[Boundary] GET → 다른 사용자 task 제외", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const catId = await seedCategory(other);
    const stratId = await seedStrategy(other);
    await db().insert(tasks).values({
      userId: other,
      categoryId: catId,
      strategyId: stratId,
      title: "남의것",
      studyDate: "2026-05-01",
    });
    auth.setUserId(me);
    const res = await GET();
    expect(await res.json()).toEqual([]);
  });

  // [Error] 미인증 → 401
  it("[Error] GET 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  // ── POST ───────────────────────────────────────────────────────────
  // [Happy] 유효 입력 → 201 + task 저장 + 첫 리뷰 스케줄 1건 생성(reviewOrder=0)
  it("[Happy] POST 유효 입력 → 201 + task + 첫 리뷰 스케줄 생성", async () => {
    const userId = await seedUser();
    const catId = await seedCategory(userId);
    const stratId = await seedStrategy(userId, "fixed", [1, 3, 7]);
    auth.setUserId(userId);

    const studyDate = "2026-05-01";
    const res = await POST(
      postReq({ categoryId: catId, strategyId: stratId, studyDate, title: "새할일" })
    );
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.title).toBe("새할일");
    expect(json.userId).toBe(userId);

    // task가 실제 저장됨
    const taskRows = await db().select().from(tasks).where(eq(tasks.id, json.id));
    expect(taskRows).toHaveLength(1);

    // 첫 리뷰 스케줄이 calculateFirstReviewDate 결과 날짜로 1건 생성됨
    const schedRows = await db()
      .select()
      .from(reviewSchedules)
      .where(eq(reviewSchedules.taskId, json.id));
    expect(schedRows).toHaveLength(1);
    expect(schedRows[0].reviewOrder).toBe(0);
    expect(schedRows[0].scheduledDate).toBe(
      calculateFirstReviewDate(studyDate, "fixed", [1, 3, 7])
    );
    expect(schedRows[0].status).toBe("pending");
  });

  // [Boundary] sm2 전략(intervals=null) → 첫 리뷰는 studyDate+1(tomorrow) 기준
  it("[Boundary] POST sm2 전략 → 첫 리뷰 스케줄 tomorrow 기준", async () => {
    const userId = await seedUser();
    const catId = await seedCategory(userId);
    const stratId = await seedStrategy(userId, "sm2", null);
    auth.setUserId(userId);

    const studyDate = "2026-05-01";
    const res = await POST(
      postReq({ categoryId: catId, strategyId: stratId, studyDate, title: "sm2할일" })
    );
    const json = await res.json();
    expect(res.status).toBe(201);
    const schedRows = await db()
      .select()
      .from(reviewSchedules)
      .where(eq(reviewSchedules.taskId, json.id));
    expect(schedRows[0].scheduledDate).toBe(
      calculateFirstReviewDate(studyDate, "sm2", null)
    );
  });

  // [Error] 미인증 → 401 + DB 미변경
  it("[Error] POST 미인증 → 401 + DB 미변경", async () => {
    auth.setUserId(null);
    const res = await POST(
      postReq({
        categoryId: "00000000-0000-0000-0000-000000000000",
        strategyId: "00000000-0000-0000-0000-000000000000",
        studyDate: "2026-05-01",
        title: "x",
      })
    );
    expect(res.status).toBe(401);
    expect(await db().select().from(tasks)).toHaveLength(0);
  });

  // [Error] 검증 실패 (studyDate 형식 위반) → 400
  it("[Error] POST 잘못된 studyDate → 400", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(
      postReq({
        categoryId: "00000000-0000-0000-0000-000000000000",
        strategyId: "00000000-0000-0000-0000-000000000000",
        studyDate: "bad-date",
        title: "x",
      })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeDefined();
  });

  // [Error] 존재하지 않는 strategyId → 400 ("전략을 찾을 수 없습니다")
  it("[Error] POST 없는 strategyId → 400 + task 미생성", async () => {
    const userId = await seedUser();
    const catId = await seedCategory(userId);
    auth.setUserId(userId);
    const res = await POST(
      postReq({
        categoryId: catId,
        strategyId: "00000000-0000-0000-0000-000000000000",
        studyDate: "2026-05-01",
        title: "x",
      })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("전략을 찾을 수 없습니다");
    expect(await db().select().from(tasks)).toHaveLength(0);
  });
});
