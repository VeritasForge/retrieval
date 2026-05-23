// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import { users, categories } from "@/db/schema";

// ── mock 선언 (hoisting) ──────────────────────────────────────────────
// auth: hoisted 블록에서 컨트롤러를 만든다. vi.hoisted 콜백은 일반 import보다
// 먼저 실행되므로 헬퍼는 콜백 내부에서 동적 import(await import)로 가져온다.
const auth = await vi.hoisted(async () => {
  const { createAuthMock } = await import("@/test/auth");
  return createAuthMock();
});
vi.mock("@/lib/auth-utils", () => auth.module);

// db: 핸들러가 import하는 `@/db`를 PGLite 인스턴스로 교체.
// vi.hoisted로 컨테이너를 만들어 두고, beforeEach에서 실제 PGLite db를 꽂는다.
const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

// 핸들러는 mock이 걸린 뒤 import해야 mock된 의존성을 캡처한다.
import { GET, POST } from "./route";

// beforeEach가 항상 실제 PGLite db를 채우므로 TestDb로 단언해 사용 (any 회피).
const db = () => dbHolder.db as TestDb;

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

function postReq(body: unknown) {
  return new Request("http://localhost/api/categories", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("GET/POST /api/categories", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // ── GET ────────────────────────────────────────────────────────────
  // [Happy] 본인 카테고리를 displayOrder 오름차순으로 반환
  it("[Happy] GET → 본인 카테고리를 displayOrder asc로 반환", async () => {
    const userId = await seedUser();
    await db().insert(categories).values([
      { userId, name: "B", iconName: "code", colorHex: "111111", displayOrder: 1 },
      { userId, name: "A", iconName: "book", colorHex: "222222", displayOrder: 0 },
    ]);
    auth.setUserId(userId);

    const res = await GET();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.map((c: { name: string }) => c.name)).toEqual(["A", "B"]);
  });

  // [Boundary] 카테고리가 없으면 빈 배열
  it("[Boundary] GET → 카테고리 없으면 []", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await GET();
    expect(await res.json()).toEqual([]);
  });

  // [Boundary] 다른 사용자의 카테고리는 보이지 않음 (userId 필터 검증)
  it("[Boundary] GET → 다른 사용자의 카테고리는 제외", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    await db().insert(categories).values({
      userId: other,
      name: "남의것",
      iconName: "code",
      colorHex: "333333",
      displayOrder: 0,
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
  // [Happy] 유효 입력 → 201 + DB에 displayOrder/isDefault 세팅되어 저장
  it("[Happy] POST 유효 입력 → 201 + DB 저장 (displayOrder=기존수, isDefault=false)", async () => {
    const userId = await seedUser();
    // 기존 1개 → 새 항목의 displayOrder는 1이어야 함
    await db().insert(categories).values({
      userId,
      name: "기존",
      iconName: "code",
      colorHex: "000000",
      displayOrder: 0,
    });
    auth.setUserId(userId);

    const res = await POST(
      postReq({ name: "새카테고리", iconName: "book", colorHex: "ABCDEF" })
    );
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.name).toBe("새카테고리");
    expect(json.displayOrder).toBe(1);
    expect(json.isDefault).toBe(false);

    const rows = await db().select().from(categories).where(eq(categories.id, json.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].colorHex).toBe("ABCDEF");
    expect(rows[0].userId).toBe(userId);
  });

  // [Boundary] 첫 카테고리면 displayOrder=0
  it("[Boundary] POST 첫 카테고리 → displayOrder=0", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(
      postReq({ name: "첫번째", iconName: "book", colorHex: "ABCDEF" })
    );
    const json = await res.json();
    expect(json.displayOrder).toBe(0);
  });

  // [Error] 미인증 → 401 (DB 변화 없음)
  it("[Error] POST 미인증 → 401 + DB 미변경", async () => {
    auth.setUserId(null);
    const res = await POST(
      postReq({ name: "x", iconName: "book", colorHex: "ABCDEF" })
    );
    expect(res.status).toBe(401);
    const rows = await db().select().from(categories);
    expect(rows).toHaveLength(0);
  });

  // [Error] 검증 실패 (colorHex 형식 위반) → 400
  it("[Error] POST 잘못된 colorHex → 400", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(
      postReq({ name: "x", iconName: "book", colorHex: "nothex" })
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBeDefined();
  });

  // [Error] 검증 실패 (name 빈 문자열) → 400
  it("[Error] POST 빈 name → 400", async () => {
    const userId = await seedUser();
    auth.setUserId(userId);
    const res = await POST(
      postReq({ name: "", iconName: "book", colorHex: "ABCDEF" })
    );
    expect(res.status).toBe(400);
  });
});
