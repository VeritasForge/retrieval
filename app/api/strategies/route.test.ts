// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import { users, strategies } from "@/db/schema";

// ── mock 선언 (hoisting) ──────────────────────────────────────────────
// auth: hoisted 블록 + 동적 import로 헬퍼를 가져와 컨트롤러 생성 (test/auth.ts 참고).
const auth = await vi.hoisted(async () => {
  const { createAuthMock } = await import("@/test/auth");
  return createAuthMock();
});
vi.mock("@/lib/auth-utils", () => auth.module);

// db: 핸들러가 import하는 `@/db`를 PGLite 인스턴스로 교체.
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

function postReq(body: unknown) {
  return new Request("http://localhost/api/strategies", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("GET/POST /api/strategies", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // ── GET ────────────────────────────────────────────────────────────
  // [Happy] 본인 전략 반환
  it("[Happy] GET → 본인 전략 반환", async () => {
    const userId = await seedUser();
    await db().insert(strategies).values({
      userId,
      name: "에빙하우스",
      type: "fixed",
      intervals: [1, 3, 7],
    });
    auth.setUserId(userId);

    const res = await GET();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toHaveLength(1);
    expect(json[0].name).toBe("에빙하우스");
    expect(json[0].intervals).toEqual([1, 3, 7]);
  });

  // [Boundary] 전략 없으면 빈 배열
  it("[Boundary] GET → 전략 없으면 []", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await GET();
    expect(await res.json()).toEqual([]);
  });

  // [Boundary] 다른 사용자의 전략은 제외
  it("[Boundary] GET → 다른 사용자의 전략은 제외", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    await db().insert(strategies).values({
      userId: other,
      name: "남의전략",
      type: "fixed",
      intervals: [1],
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
  // [Happy] 유효 입력 → 201 + type=fixed, isDefault=false로 저장
  it("[Happy] POST 유효 입력 → 201 + DB 저장 (type=fixed, isDefault=false)", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);

    const res = await POST(postReq({ name: "내전략", intervals: [1, 2, 5] }));
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.name).toBe("내전략");
    expect(json.type).toBe("fixed");
    expect(json.isDefault).toBe(false);
    expect(json.intervals).toEqual([1, 2, 5]);

    const rows = await db().select().from(strategies).where(eq(strategies.id, json.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(userId);
  });

  // [Boundary] intervals 단일 원소 → 통과 (min(1) 경계)
  it("[Boundary] POST intervals 1개 → 201", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(postReq({ name: "단일", intervals: [1] }));
    expect(res.status).toBe(201);
    expect((await res.json()).intervals).toEqual([1]);
  });

  // [Error] 미인증 → 401 + DB 미변경
  it("[Error] POST 미인증 → 401 + DB 미변경", async () => {
    auth.setUserId(null);
    const res = await POST(postReq({ name: "x", intervals: [1] }));
    expect(res.status).toBe(401);
    const rows = await db().select().from(strategies);
    expect(rows).toHaveLength(0);
  });

  // [Error] 빈 intervals → 400 (min(1) 위반)
  it("[Error] POST 빈 intervals → 400", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(postReq({ name: "x", intervals: [] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeDefined();
  });

  // [Error] intervals 음수 → 400 (positive 위반)
  it("[Error] POST 음수 interval → 400", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(postReq({ name: "x", intervals: [1, -2] }));
    expect(res.status).toBe(400);
  });
});
