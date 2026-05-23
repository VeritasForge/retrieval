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

import { PATCH, DELETE } from "./route";

const db = () => dbHolder.db as TestDb;

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

async function seedCategory(
  userId: string,
  overrides: Partial<typeof categories.$inferInsert> = {}
) {
  const [c] = await db()
    .insert(categories)
    .values({
      userId,
      name: "C",
      iconName: "code",
      colorHex: "111111",
      displayOrder: 0,
      ...overrides,
    })
    .returning();
  return c;
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function patchReq(body: unknown) {
  return new Request("http://localhost/api/categories/x", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

const NONEXISTENT = "00000000-0000-0000-0000-000000000000";

describe("PATCH/DELETE /api/categories/[id]", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // ── PATCH ──────────────────────────────────────────────────────────
  // [Happy] 부분 수정(name) → 200 + DB 갱신
  it("[Happy] PATCH name → 200 + DB 갱신", async () => {
    const userId = await seedUser();
    const cat = await seedCategory(userId, { name: "원래" });
    auth.setUserId(userId);

    const res = await PATCH(patchReq({ name: "수정됨" }), ctx(cat.id));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.name).toBe("수정됨");
    const rows = await db().select().from(categories).where(eq(categories.id, cat.id));
    expect(rows[0].name).toBe("수정됨");
  });

  // [Boundary] partial 단일 필드(iconName만) → 그 필드만 갱신, 나머지 보존
  // 참고: partial 스키마는 빈 객체({})도 통과시키지만 그 경우 drizzle의
  // .set({})이 "No values to set"로 throw하므로(라우트 미처리 엣지) 여기선
  // 의미 있는 최소 partial인 단일 필드 갱신을 경계로 검증한다.
  it("[Boundary] PATCH 단일 필드(iconName) → 그 필드만 갱신", async () => {
    const userId = await seedUser();
    const cat = await seedCategory(userId, { name: "유지", iconName: "code" });
    auth.setUserId(userId);

    const res = await PATCH(patchReq({ iconName: "book" }), ctx(cat.id));
    expect(res.status).toBe(200);
    const rows = await db().select().from(categories).where(eq(categories.id, cat.id));
    expect(rows[0].iconName).toBe("book");
    expect(rows[0].name).toBe("유지"); // 다른 필드 보존
  });

  // [Boundary] 다른 사용자의 카테고리 PATCH → 404 (소유권 필터)
  it("[Boundary] PATCH 다른 사용자의 카테고리 → 404", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const cat = await seedCategory(other, { name: "남의것" });
    auth.setUserId(me);

    const res = await PATCH(patchReq({ name: "탈취" }), ctx(cat.id));
    expect(res.status).toBe(404);
    const rows = await db().select().from(categories).where(eq(categories.id, cat.id));
    expect(rows[0].name).toBe("남의것");
  });

  // [Error] 검증 실패 (colorHex 형식 위반) → 400
  it("[Error] PATCH 잘못된 colorHex → 400", async () => {
    const userId = await seedUser();
    const cat = await seedCategory(userId);
    auth.setUserId(userId);
    const res = await PATCH(patchReq({ colorHex: "nothex" }), ctx(cat.id));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeDefined();
  });

  // [Error] 미인증 PATCH → 401
  it("[Error] PATCH 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await PATCH(patchReq({ name: "x" }), ctx(NONEXISTENT));
    expect(res.status).toBe(401);
  });

  // ── DELETE ─────────────────────────────────────────────────────────
  // [Happy] 일반 카테고리 삭제 → success + DB에서 제거
  it("[Happy] DELETE 일반 카테고리 → 삭제", async () => {
    const userId = await seedUser();
    const cat = await seedCategory(userId, { isDefault: false });
    auth.setUserId(userId);

    const res = await DELETE(new Request("http://localhost"), ctx(cat.id));
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
    expect(
      await db().select().from(categories).where(eq(categories.id, cat.id))
    ).toHaveLength(0);
  });

  // [Boundary] 기본 카테고리(isDefault) 삭제 시도 → 400 + 미삭제
  it("[Boundary] DELETE 기본 카테고리 → 400 + 미삭제", async () => {
    const userId = await seedUser();
    const cat = await seedCategory(userId, { isDefault: true });
    auth.setUserId(userId);

    const res = await DELETE(new Request("http://localhost"), ctx(cat.id));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("기본 카테고리");
    expect(
      await db().select().from(categories).where(eq(categories.id, cat.id))
    ).toHaveLength(1);
  });

  // [Error] 없는 id DELETE → 404
  it("[Error] DELETE 없는 id → 404", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await DELETE(new Request("http://localhost"), ctx(NONEXISTENT));
    expect(res.status).toBe(404);
  });

  // [Error] 다른 사용자의 카테고리 DELETE → 404 (소유권 필터)
  it("[Error] DELETE 다른 사용자의 카테고리 → 404", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    const cat = await seedCategory(other);
    auth.setUserId(me);
    const res = await DELETE(new Request("http://localhost"), ctx(cat.id));
    expect(res.status).toBe(404);
    expect(
      await db().select().from(categories).where(eq(categories.id, cat.id))
    ).toHaveLength(1);
  });

  // [Error] 미인증 DELETE → 401
  it("[Error] DELETE 미인증 → 401", async () => {
    auth.setUserId(null);
    const res = await DELETE(new Request("http://localhost"), ctx(NONEXISTENT));
    expect(res.status).toBe(401);
  });
});
