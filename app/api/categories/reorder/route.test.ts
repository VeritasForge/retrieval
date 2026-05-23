// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import { users, categories } from "@/db/schema";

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

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

async function seedCategory(userId: string, name: string, displayOrder: number) {
  const [c] = await db()
    .insert(categories)
    .values({ userId, name, iconName: "code", colorHex: "111111", displayOrder })
    .returning();
  return c;
}

function postReq(body: unknown) {
  return new Request("http://localhost/api/categories/reorder", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

async function orderOf(id: string) {
  const [row] = await db().select().from(categories).where(eq(categories.id, id));
  return row.displayOrder;
}

describe("POST /api/categories/reorder", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // [Happy] orderedIds 순서대로 displayOrder를 인덱스로 갱신
  it("[Happy] orderedIds 순서대로 displayOrder 갱신", async () => {
    const userId = await seedUser();
    const a = await seedCategory(userId, "A", 0);
    const b = await seedCategory(userId, "B", 1);
    const c = await seedCategory(userId, "C", 2);
    auth.setUserId(userId);

    // 역순으로 재배치: c=0, b=1, a=2
    const res = await POST(postReq({ orderedIds: [c.id, b.id, a.id] }));
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);

    expect(await orderOf(c.id)).toBe(0);
    expect(await orderOf(b.id)).toBe(1);
    expect(await orderOf(a.id)).toBe(2);
  });

  // [Boundary] 빈 배열 → success, 변경 없음
  it("[Boundary] 빈 orderedIds → success (변경 없음)", async () => {
    const userId = await seedUser();
    const a = await seedCategory(userId, "A", 5);
    auth.setUserId(userId);

    const res = await POST(postReq({ orderedIds: [] }));
    expect(res.status).toBe(200);
    expect(await orderOf(a.id)).toBe(5); // 그대로
  });

  // [Boundary] 다른 사용자의 카테고리 id는 갱신되지 않음 (소유권 필터)
  it("[Boundary] 다른 사용자의 카테고리는 갱신 안 됨", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const mine = await seedCategory(me, "내것", 0);
    const theirs = await seedCategory(other, "남의것", 7);
    auth.setUserId(me);

    // 내 것 + 남의 것 섞어 보냄
    const res = await POST(postReq({ orderedIds: [theirs.id, mine.id] }));
    expect(res.status).toBe(200);
    // 내 것은 index 1로 갱신, 남의 것은 소유권 불일치로 미갱신(7 유지)
    expect(await orderOf(mine.id)).toBe(1);
    expect(await orderOf(theirs.id)).toBe(7);
  });

  // [Error] uuid 아닌 id → 400 (zod uuid 검증)
  it("[Error] uuid 아닌 id → 400", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(postReq({ orderedIds: ["not-a-uuid"] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeDefined();
  });

  // [Error] orderedIds 누락 → 400
  it("[Error] orderedIds 누락 → 400", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(postReq({}));
    expect(res.status).toBe(400);
  });

  // [Error] 미인증 → 401
  it("[Error] 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await POST(postReq({ orderedIds: [] }));
    expect(res.status).toBe(401);
  });
});
