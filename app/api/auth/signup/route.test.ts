// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import { users } from "@/db/schema";

// ── mock 선언 (hoisting) ──────────────────────────────────────────────
// db: 핸들러가 import하는 `@/db`를 PGLite 인스턴스로 교체.
// signup 핸들러는 seedDefaultsForUser(@/db/seed-defaults)도 호출하는데, 그 모듈도
// 동일한 `@/db` 연결을 쓰므로 같은 PGLite 인스턴스에 시드된다.
const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

// bcryptjs hash는 cost 12라 느리다 — 결정적 stub으로 대체 (해시 알고리즘 검증은 범위 밖).
vi.mock("bcryptjs", () => ({
  hash: vi.fn(async (pw: string) => `hashed:${pw}`),
}));

// @/db/seed-defaults는 모듈 최상단에서 main()을 무조건 실행하고 process.exit를 호출한다
// (스크립트 겸 라이브러리 — import 시 side effect 발생, vitest를 종료시킴). source 수정
// 금지 제약 하에서, seedDefaultsForUser를 가벼운 spy로 대체해 핸들러가 "가입 성공 시
// 시드를 1회 호출한다"는 계약만 검증한다. 실제 시드 데이터(카테고리/전략) 자체의 검증은
// seed-defaults 전용 단위 테스트(다음 단계)에서 별도로 다룬다.
const seedSpy = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/db/seed-defaults", () => ({ seedDefaultsForUser: seedSpy }));

import { POST } from "./route";

const db = () => dbHolder.db as TestDb;

function signupReq(body: unknown) {
  return new Request("http://localhost/api/auth/signup", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("POST /api/auth/signup", () => {
  beforeEach(async () => {
    seedSpy.mockClear();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // [Happy] 신규 이메일 → 201 + user insert(해시 저장) + 새 userId로 시드 1회 호출
  it("[Happy] 신규 가입 → 201 + users 저장(해시) + 시드 호출", async () => {
    const res = await POST(
      signupReq({ email: "new@test.com", password: "password123", name: "신규" })
    );
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.id).toBeDefined();

    // user가 실제로 저장되고 비밀번호는 해시되어 저장됨
    const userRows = await db().select().from(users).where(eq(users.id, json.id));
    expect(userRows).toHaveLength(1);
    expect(userRows[0].email).toBe("new@test.com");
    expect(userRows[0].name).toBe("신규");
    expect(userRows[0].passwordHash).toBe("hashed:password123");

    // 가입 성공 시 새 user id로 기본 시드를 정확히 1회 호출
    expect(seedSpy).toHaveBeenCalledTimes(1);
    expect(seedSpy).toHaveBeenCalledWith(json.id);
  });

  // [Boundary] name 없이도 핸들러는 insert 시도 (route는 zod 검증 안 함 → DB NOT NULL이 막음)
  // → name이 undefined면 users.name NOT NULL 제약 위반으로 throw (DB 제약 검증)
  it("[Boundary] name 누락 → DB NOT NULL 제약 위반으로 throw", async () => {
    await expect(
      POST(signupReq({ email: "noname@test.com", password: "password123" }))
    ).rejects.toThrow();
    // user가 저장되지 않았음
    const rows = await db().select().from(users);
    expect(rows).toHaveLength(0);
  });

  // [Error] 중복 이메일 → 409 + 두 번째 가입은 무시됨 (1행 유지)
  it("[Error] 중복 이메일 → 409", async () => {
    await db().insert(users).values({
      email: "dup@test.com",
      name: "기존",
      passwordHash: "x",
    });

    const res = await POST(
      signupReq({ email: "dup@test.com", password: "password123", name: "중복" })
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("이미 존재");

    const rows = await db().select().from(users).where(eq(users.email, "dup@test.com"));
    expect(rows).toHaveLength(1); // 중복 insert 안 됨
    expect(seedSpy).not.toHaveBeenCalled(); // 중복이면 시드도 안 함
  });

  // [Boundary] Task 4a.0 — production에서는 410 Gone + user INSERT 0 (OTP 선검증 라우트로 대체)
  it("[Boundary] production → 410 Gone, users INSERT 0", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      const res = await POST(
        signupReq({ email: "prod@test.com", password: "password123", name: "프로드" })
      );
      expect(res.status).toBe(410);
      expect(await res.json()).toEqual({ ok: false });

      // prod에서는 어떤 user도 INSERT되지 않고 시드도 호출되지 않음
      const rows = await db().select().from(users);
      expect(rows).toHaveLength(0);
      expect(seedSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
