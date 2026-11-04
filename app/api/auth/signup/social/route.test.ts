// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";

// ── next/headers cookies mock ────────────────────────────────────────────────
// Map 기반 in-memory store — readPendingSocial/createSessionForUser/recordLastLoginMethod를
// 실제로 실행하며 쿠키 get/set 동작을 검증한다.
type CookieEntry = { value: string; options?: Record<string, unknown> };

const cookieHolder = vi.hoisted(() => ({
  store: new Map<string, CookieEntry>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get(name: string) {
      const entry = cookieHolder.store.get(name);
      return entry ? { name, value: entry.value } : undefined;
    },
    set(name: string, value: string, options?: Record<string, unknown>) {
      cookieHolder.store.set(name, { value, options });
    },
  }),
}));

// ── next-auth/jwt mock ────────────────────────────────────────────────────────
// decode: 대기 쿠키 값(PENDING_TOKEN)일 때만 가입 대기 payload를 돌려준다(그 외 null).
// encode: 정식 세션 토큰 문자열을 돌려준다 → 쿠키 값이 이 값으로 교체됐는지 검증.
const jwtHolder = vi.hoisted(() => ({
  pendingToken: "pending-cookie-token",
  pendingPayload: {
    sub: "4123",
    pendingSocial: { provider: "kakao", providerAccountId: "4123" },
  },
}));

vi.mock("next-auth/jwt", () => ({
  encode: vi.fn(async () => "mock-session-token"),
  decode: vi.fn(async ({ token }: { token: string }) =>
    token === jwtHolder.pendingToken ? jwtHolder.pendingPayload : null,
  ),
}));

// ── assertSameOriginJsonRequest mock ─────────────────────────────────────────
const guardHolder = vi.hoisted(() => ({
  override: null as null | (() => void),
}));

vi.mock("@/lib/utils", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/utils")>();
  return {
    ...original,
    assertSameOriginJsonRequest: vi.fn((req: { headers: Headers }) => {
      if (guardHolder.override) return guardHolder.override();
      return original.assertSameOriginJsonRequest(req);
    }),
  };
});

// ── db mock ───────────────────────────────────────────────────────────────────
const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

// ── social-users: 기본은 실제 구현, 실패 테스트에서만 mockRejectedValueOnce ─────────
vi.mock("@/lib/social-users", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/social-users")>();
  return { ...actual, createSocialUser: vi.fn(actual.createSocialUser) };
});

import { makeTestDb, type TestDb } from "@/test/db";
import { users, userIdentities } from "@/db/schema";
import { encode, decode } from "next-auth/jwt";
import { DrizzleQueryError, eq } from "drizzle-orm";
import { sessionCookieName } from "@/lib/auth-session";
import { createSocialUser } from "@/lib/social-users";
import { POST } from "./route";

const db = () => dbHolder.db as TestDb;

// ── 헬퍼 ─────────────────────────────────────────────────────────────────────

/** Same-Origin JSON POST 요청 빌더. rawBody가 있으면 JSON 직렬화 없이 그대로 보낸다. */
function makeReq(body: unknown, opts: { origin?: string; rawBody?: string } = {}) {
  const headers = new Headers();
  headers.set("content-type", "application/json");
  headers.set("origin", opts.origin ?? "http://localhost:3000");
  return new Request("http://localhost:3000/api/auth/signup/social", {
    method: "POST",
    headers,
    body: opts.rawBody ?? JSON.stringify(body),
  });
}

/** 카카오 첫 로그인 직후 상태: 세션 쿠키에 가입 대기 토큰이 들어 있다. */
function setPendingCookie() {
  cookieHolder.store.set(sessionCookieName(), { value: jwtHolder.pendingToken });
}

const LAST_LOGIN = "last-login-method";

// ── 테스트 ────────────────────────────────────────────────────────────────────

describe("POST /api/auth/signup/social", () => {
  beforeEach(async () => {
    cookieHolder.store.clear();
    guardHolder.override = null;
    vi.clearAllMocks();

    process.env.AUTH_SECRET = "test-auth-secret-32bytes-padding!!";
    process.env.APP_HOSTS = "localhost:3000";

    dbHolder.db = (await makeTestDb()).db;
  });

  // ── [Happy] ─────────────────────────────────────────────────────────────────

  it("[Happy] 성공 → 200 {ok:true}, 계정·연결 생성, 세션 쿠키 교체, last-login-method=kakao", async () => {
    setPendingCookie();

    const res = await POST(makeReq({ name: "철수" }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(1);
    expect(usersInDb[0]).toMatchObject({ name: "철수", email: null });

    const identities = await db().select().from(userIdentities);
    expect(identities).toHaveLength(1);
    expect(identities[0]).toMatchObject({
      provider: "kakao",
      providerAccountId: "4123",
      userId: usersInDb[0].id,
    });

    // 대기 토큰이 정식 세션 토큰으로 교체됨
    expect(cookieHolder.store.get(sessionCookieName())?.value).toBe("mock-session-token");
    expect(vi.mocked(encode)).toHaveBeenCalledWith(
      expect.objectContaining({
        token: { sub: usersInDb[0].id, id: usersInDb[0].id, email: null, name: "철수" },
      }),
    );

    expect(cookieHolder.store.get(LAST_LOGIN)?.value).toBe("kakao");
  });

  // ── [Security] ──────────────────────────────────────────────────────────────

  it("[Security] body에 providerAccountId \"9999\"를 넣어도 쿠키의 \"4123\"으로 연결된다", async () => {
    setPendingCookie();

    const res = await POST(
      makeReq({ name: "철수", provider: "kakao", providerAccountId: "9999" }),
    );

    expect(res.status).toBe(200);
    const identities = await db().select().from(userIdentities);
    expect(identities).toHaveLength(1);
    expect(identities[0].providerAccountId).toBe("4123");
  });

  // ── [Boundary] ──────────────────────────────────────────────────────────────

  it("[Boundary] 같은 대기 쿠키로 두 번 제출 → 두 번 모두 200, users 1행", async () => {
    setPendingCookie();
    const first = await POST(makeReq({ name: "철수" }));

    // 다른 탭처럼 같은 대기 쿠키를 다시 보낸다(첫 제출이 쿠키를 교체했으므로 복원).
    setPendingCookie();
    const second = await POST(makeReq({ name: "철수" }));

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await db().select().from(users)).toHaveLength(1);
    expect(await db().select().from(userIdentities)).toHaveLength(1);
  });

  // ── [Error] ──────────────────────────────────────────────────────────────────

  it("[Error] 다른 Origin → 403, DB 변화 없음", async () => {
    setPendingCookie();

    const res = await POST(makeReq({ name: "철수" }, { origin: "http://evil.com" }));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ ok: false });
    expect(vi.mocked(decode)).not.toHaveBeenCalled();
    expect(await db().select().from(users)).toHaveLength(0);
    expect(cookieHolder.store.get(sessionCookieName())?.value).toBe(jwtHolder.pendingToken);
  });

  it("[Error] guard가 비-SameOriginGuardError throw → 재던지기(403 아님)", async () => {
    guardHolder.override = () => {
      throw new TypeError("unexpected guard failure");
    };
    setPendingCookie();

    await expect(POST(makeReq({ name: "철수" }))).rejects.toThrow("unexpected guard failure");
    expect(await db().select().from(users)).toHaveLength(0);
  });

  it("[Error] 대기 쿠키 없음 → 401", async () => {
    const res = await POST(makeReq({ name: "철수" }));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false });
    expect(await db().select().from(users)).toHaveLength(0);
  });

  it("[Error] 이름 \"\" → 400", async () => {
    setPendingCookie();

    const res = await POST(makeReq({ name: "" }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false });
    expect(await db().select().from(users)).toHaveLength(0);
  });

  it("[Error] 이름 51자 → 400", async () => {
    setPendingCookie();

    const res = await POST(makeReq({ name: "가".repeat(51) }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false });
    expect(await db().select().from(users)).toHaveLength(0);
  });

  it("[Error] body가 JSON 아님 → 400", async () => {
    setPendingCookie();

    const res = await POST(makeReq(null, { rawBody: "not-json{" }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false });
    expect(await db().select().from(users)).toHaveLength(0);
  });

  it("[Error] 계정 생성 후 세션 발급 실패(encode 1회 reject) → 500, 재제출 → 200이고 users 1행", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(encode).mockRejectedValueOnce(new Error("session error"));
    setPendingCookie();

    const failed = await POST(makeReq({ name: "철수" }));

    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ ok: false });
    expect(errorSpy).toHaveBeenCalledWith("[signup/social] failed", { name: "Error" });
    // 세션 발급 전 실패 → 대기 쿠키 유지, 최근 로그인 방식 미기록
    expect(cookieHolder.store.get(sessionCookieName())?.value).toBe(jwtHolder.pendingToken);
    expect(cookieHolder.store.has(LAST_LOGIN)).toBe(false);
    expect(await db().select().from(users)).toHaveLength(1);

    const retried = await POST(makeReq({ name: "철수" }));

    expect(retried.status).toBe(200);
    expect(await retried.json()).toEqual({ ok: true });
    expect(await db().select().from(users)).toHaveLength(1);
    expect(cookieHolder.store.get(sessionCookieName())?.value).toBe("mock-session-token");
    errorSpy.mockRestore();
  });

  it("[Error] 계정 생성 실패(createSocialUser reject) → 500", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createSocialUser).mockRejectedValueOnce(new Error("db down"));
    setPendingCookie();

    const res = await POST(makeReq({ name: "철수" }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false });
    expect(errorSpy).toHaveBeenCalledWith("[signup/social] failed", { name: "Error" });
    expect(vi.mocked(encode)).not.toHaveBeenCalled();
    expect(cookieHolder.store.has(LAST_LOGIN)).toBe(false);
    errorSpy.mockRestore();
  });

  it("[Error] Error가 아닌 값으로 실패해도 500 + 값의 타입만 로그", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createSocialUser).mockRejectedValueOnce("non-error-rejection");
    setPendingCookie();

    const res = await POST(makeReq({ name: "철수" }));

    expect(res.status).toBe(500);
    expect(errorSpy).toHaveBeenCalledWith("[signup/social] failed", { name: "string" });
    errorSpy.mockRestore();
  });

  // ── 로그에 개인정보를 남기지 않는다 ───────────────────────────────────────────

  it("[Security] DB 오류 message에 이름·회원번호가 있어도 로그에는 오류 이름과 코드만 남는다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    // drizzle가 드라이버 오류를 감싸면 message에 쿼리와 params(이름·회원번호)가 들어간다.
    const pgError = Object.assign(new Error("connection terminated"), { code: "08006" });
    vi.mocked(createSocialUser).mockRejectedValueOnce(
      new DrizzleQueryError(
        'insert into "user_identities" values ($1, $2)',
        ["철수", "4123"],
        pgError,
      ),
    );
    setPendingCookie();

    const res = await POST(makeReq({ name: "철수" }));

    expect(res.status).toBe(500);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const [label, logged] = errorSpy.mock.calls[0];
    expect(label).toBe("[signup/social] failed");
    expect(logged).toEqual({ name: "Error", code: "08006" });
    expect(JSON.stringify(logged)).not.toContain("철수");
    expect(JSON.stringify(logged)).not.toContain("4123");
    errorSpy.mockRestore();
  });

  it("[Error] 오류 자체에 Postgres code가 있으면 그 code를 로그에 남긴다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createSocialUser).mockRejectedValueOnce(
      Object.assign(new Error("value 철수 4123"), { code: "57P01" }),
    );
    setPendingCookie();

    const res = await POST(makeReq({ name: "철수" }));

    expect(res.status).toBe(500);
    expect(errorSpy).toHaveBeenCalledWith("[signup/social] failed", {
      name: "Error",
      code: "57P01",
    });
    errorSpy.mockRestore();
  });

  // ── 세션 이름은 DB에 저장된 이름 ───────────────────────────────────────────────

  it("[Boundary] 가입 성공 후 다른 이름으로 재제출 → 세션 이름은 처음 저장된 이름, DB 이름 불변", async () => {
    setPendingCookie();
    await POST(makeReq({ name: "철수" }));

    setPendingCookie();
    const res = await POST(makeReq({ name: "영희" }));

    expect(res.status).toBe(200);
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(1);
    expect(usersInDb[0].name).toBe("철수");
    expect(vi.mocked(encode).mock.calls.at(-1)?.[0].token).toEqual({
      sub: usersInDb[0].id,
      id: usersInDb[0].id,
      email: null,
      name: "철수",
    });
  });

  it("[Boundary] 세션 발급 실패 후 다른 이름으로 재제출 → 세션 이름은 처음 저장된 이름", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(encode).mockRejectedValueOnce(new Error("session error"));
    setPendingCookie();
    expect((await POST(makeReq({ name: "철수" }))).status).toBe(500);

    const res = await POST(makeReq({ name: "영희" }));

    expect(res.status).toBe(200);
    const [stored] = await db().select().from(users).where(eq(users.name, "철수"));
    expect(stored).toBeDefined();
    expect(await db().select().from(users)).toHaveLength(1);
    expect(vi.mocked(encode).mock.calls.at(-1)?.[0].token).toMatchObject({
      id: stored.id,
      name: "철수",
    });
    errorSpy.mockRestore();
  });
});
