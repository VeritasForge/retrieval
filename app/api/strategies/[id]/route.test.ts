// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import { users, strategies } from "@/db/schema";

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

import { PATCH, DELETE } from "./route";

const db = () => dbHolder.db as TestDb;

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

async function seedStrategy(
  userId: string,
  overrides: Partial<typeof strategies.$inferInsert> = {}
) {
  const [s] = await db()
    .insert(strategies)
    .values({
      userId,
      name: "S",
      type: "fixed",
      intervals: [1, 3, 7],
      ...overrides,
    })
    .returning();
  return s;
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function patchReq(body: unknown) {
  return new Request("http://localhost/api/strategies/x", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

const NONEXISTENT = "00000000-0000-0000-0000-000000000000";

describe("PATCH/DELETE /api/strategies/[id]", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // ── PATCH ──────────────────────────────────────────────────────────
  // [Happy] fixed 전략 name/intervals 수정 → 200 + DB 갱신
  it("[Happy] PATCH fixed 전략 → 200 + name/intervals 갱신", async () => {
    const userId = await seedUser();
    const strat = await seedStrategy(userId, { name: "원래", intervals: [1, 3] });
    auth.setUserId(userId);

    const res = await PATCH(
      patchReq({ name: "수정됨", intervals: [2, 4, 8] }),
      ctx(strat.id)
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.name).toBe("수정됨");
    expect(json.intervals).toEqual([2, 4, 8]);

    const rows = await db().select().from(strategies).where(eq(strategies.id, strat.id));
    expect(rows[0].name).toBe("수정됨");
    expect(rows[0].intervals).toEqual([2, 4, 8]);
  });

  // [Boundary] sm2 전략 수정 시도 → 400 (수정 불가) + 미변경
  it("[Boundary] PATCH sm2 전략 → 400 + 미변경", async () => {
    const userId = await seedUser();
    const strat = await seedStrategy(userId, {
      name: "SM2",
      type: "sm2",
      intervals: null,
    });
    auth.setUserId(userId);

    const res = await PATCH(patchReq({ name: "변경", intervals: [1] }), ctx(strat.id));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("SM-2");
    const rows = await db().select().from(strategies).where(eq(strategies.id, strat.id));
    expect(rows[0].name).toBe("SM2");
  });

  // [Boundary] 다른 사용자의 전략 PATCH → 404 (소유권 필터)
  it("[Boundary] PATCH 다른 사용자의 전략 → 404", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const strat = await seedStrategy(other, { name: "남의것" });
    auth.setUserId(me);

    const res = await PATCH(patchReq({ name: "탈취", intervals: [1] }), ctx(strat.id));
    expect(res.status).toBe(404);
    const rows = await db().select().from(strategies).where(eq(strategies.id, strat.id));
    expect(rows[0].name).toBe("남의것");
  });

  // [Error] 검증 실패 (빈 intervals) → 400
  it("[Error] PATCH 빈 intervals → 400", async () => {
    const userId = await seedUser();
    const strat = await seedStrategy(userId);
    auth.setUserId(userId);
    const res = await PATCH(patchReq({ name: "x", intervals: [] }), ctx(strat.id));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeDefined();
  });

  // [Error] 없는 id PATCH → 404
  it("[Error] PATCH 없는 id → 404", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await PATCH(patchReq({ name: "x", intervals: [1] }), ctx(NONEXISTENT));
    expect(res.status).toBe(404);
  });

  // [Error] 미인증 PATCH → 401
  it("[Error] PATCH 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await PATCH(patchReq({ name: "x", intervals: [1] }), ctx(NONEXISTENT));
    expect(res.status).toBe(401);
  });

  // ── DELETE ─────────────────────────────────────────────────────────
  // [Happy] 일반 전략 삭제 → success + DB 제거
  it("[Happy] DELETE 일반 전략 → 삭제", async () => {
    const userId = await seedUser();
    const strat = await seedStrategy(userId, { isDefault: false });
    auth.setUserId(userId);

    const res = await DELETE(new Request("http://localhost"), ctx(strat.id));
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
    expect(
      await db().select().from(strategies).where(eq(strategies.id, strat.id))
    ).toHaveLength(0);
  });

  // [Boundary] 기본 전략(isDefault) 삭제 시도 → 400 + 미삭제
  it("[Boundary] DELETE 기본 전략 → 400 + 미삭제", async () => {
    const userId = await seedUser();
    const strat = await seedStrategy(userId, { isDefault: true });
    auth.setUserId(userId);

    const res = await DELETE(new Request("http://localhost"), ctx(strat.id));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("기본 전략");
    expect(
      await db().select().from(strategies).where(eq(strategies.id, strat.id))
    ).toHaveLength(1);
  });

  // [Error] 없는 id DELETE → 404
  it("[Error] DELETE 없는 id → 404", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await DELETE(new Request("http://localhost"), ctx(NONEXISTENT));
    expect(res.status).toBe(404);
  });

  // [Error] 다른 사용자의 전략 DELETE → 404 (소유권 필터)
  it("[Error] DELETE 다른 사용자의 전략 → 404", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const strat = await seedStrategy(other);
    auth.setUserId(me);
    const res = await DELETE(new Request("http://localhost"), ctx(strat.id));
    expect(res.status).toBe(404);
    expect(
      await db().select().from(strategies).where(eq(strategies.id, strat.id))
    ).toHaveLength(1);
  });

  // [Error] 미인증 DELETE → 401
  it("[Error] DELETE 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await DELETE(new Request("http://localhost"), ctx(NONEXISTENT));
    expect(res.status).toBe(401);
  });
});
