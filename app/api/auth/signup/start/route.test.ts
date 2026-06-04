// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";

// ── next/headers cookies mock ────────────────────────────────────────────────
// Map 기반 in-memory store — setAttemptCookie/readAttemptCookie를 실제로 실행하며
// 쿠키 set/get 동작을 검증한다.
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

// ── next/server after() mock ─────────────────────────────────────────────────
// 라우트는 이메일 발송을 after()로 응답 후 처리한다. 단위 테스트에는 request scope가
// 없으므로 after를 콜백 동기 실행으로 stub해 발송 호출을 검증 가능하게 한다. NextResponse는 보존.
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: (cb: () => unknown) => { void cb(); } };
});

// ── 외부 의존성 mock ──────────────────────────────────────────────────────────

// bcrypt: cost 12는 느리므로 결정적 stub으로 대체
vi.mock("bcryptjs", () => ({
  hash: vi.fn(async (pw: string) => `hashed:${pw}`),
}));

// rate-limit: preflight/reserve 동작을 시나리오별로 제어
const rateLimitHolder = vi.hoisted(() => ({
  preflightOk: true,
  reserveOk: true,
}));

vi.mock("@/lib/rate-limit", () => ({
  preflightSignupStart: vi.fn(async () => ({
    ok: rateLimitHolder.preflightOk,
  })),
  reserveSignupStart: vi.fn(async () => ({
    ok: rateLimitHolder.reserveOk,
  })),
}));

// otp: 결정적 값으로 대체 (importOriginal로 실제 구현 포함 → v8 coverage aggregation 유지)
vi.mock("@/lib/otp", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/otp")>();
  return {
    ...actual,
    generateOtp: vi.fn(() => "123456"),
    hashOtp: vi.fn(() => "hashed-otp-hex"),
    getOtpPepper: vi.fn(() => "test-pepper"),
    getPepperVersion: vi.fn(() => 1),
  };
});

// send-verification: 기본 true, 시나리오별 제어 가능
const sendHolder = vi.hoisted(() => ({ result: true }));
vi.mock("@/lib/email/send-verification", () => ({
  sendVerificationEmail: vi.fn(async () => sendHolder.result),
}));

// notify-already-signed: 호출 확인용
vi.mock("@/lib/email/notify-already-signed", () => ({
  notifyAlreadySigned: vi.fn(async () => {}),
}));

// enforceMinLatency: 타이밍 지연 없이 즉시 반환.
// assertSameOriginJsonRequest는 실제 구현을 쓰되, 비-SameOriginGuardError 예외
// 재던지기(route의 `throw e`) 경로 검증을 위해 케이스별 오버라이드를 허용한다.
const guardHolder = vi.hoisted(() => ({
  override: null as null | (() => void),
}));
vi.mock("@/lib/utils", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/utils")>();
  return {
    ...original,
    enforceMinLatency: vi.fn(async () => {}),
    assertSameOriginJsonRequest: vi.fn((req: { headers: Headers }) => {
      if (guardHolder.override) return guardHolder.override();
      return original.assertSameOriginJsonRequest(req);
    }),
  };
});

// db: PGLite 통합 DB
const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

import { makeTestDb, type TestDb } from "@/test/db";
import { users } from "@/db/schema";
import { notifyAlreadySigned } from "@/lib/email/notify-already-signed";
import { sendVerificationEmail } from "@/lib/email/send-verification";
import { preflightSignupStart, reserveSignupStart } from "@/lib/rate-limit";
import { getOtpPepper } from "@/lib/otp";
import { attemptCookieName } from "@/lib/auth-session";
import { enforceMinLatency } from "@/lib/utils";
import { POST } from "./route";

const db = () => dbHolder.db as TestDb;

// ── 헬퍼 ─────────────────────────────────────────────────────────────────────

/** 유효한 Same-Origin JSON POST 요청 빌더 */
function makeReq(
  body: unknown,
  opts: { origin?: string; contentType?: string; forwardedFor?: string } = {},
) {
  const headers = new Headers();
  headers.set("content-type", opts.contentType ?? "application/json");
  if (opts.origin !== undefined) {
    headers.set("origin", opts.origin);
  } else {
    headers.set("origin", "http://localhost:3000");
  }
  if (opts.forwardedFor !== undefined) {
    headers.set("x-forwarded-for", opts.forwardedFor);
  }
  return new Request("http://localhost:3000/api/auth/signup/start", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

const validBody = {
  email: "new@test.com",
  password: "password123",
  name: "테스터",
};

// ── 테스트 ────────────────────────────────────────────────────────────────────

describe("POST /api/auth/signup/start", () => {
  beforeEach(async () => {
    // 상태 초기화
    cookieHolder.store.clear();
    rateLimitHolder.preflightOk = true;
    rateLimitHolder.reserveOk = true;
    sendHolder.result = true;
    guardHolder.override = null;
    vi.clearAllMocks();

    // OTP_PEPPER 설정
    process.env.OTP_PEPPER = "test-pepper";
    process.env.APP_HOSTS = "localhost:3000";

    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // ── [Happy] ─────────────────────────────────────────────────────────────────

  it("[Happy] 신규 이메일 정상 → 200 {ok:true}, pending+쿠키 set+send 호출", async () => {
    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });

    // reserveSignupStart 호출됨
    expect(reserveSignupStart).toHaveBeenCalledTimes(1);

    // sendVerificationEmail 호출됨
    expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(sendVerificationEmail).toHaveBeenCalledWith("new@test.com", "123456");

    // attempt 쿠키가 set됨
    const cookieName = attemptCookieName();
    expect(cookieHolder.store.has(cookieName)).toBe(true);
    const cookieValue = cookieHolder.store.get(cookieName)?.value;
    expect(typeof cookieValue).toBe("string");
    expect(cookieValue?.length).toBeGreaterThan(0);

    // 정상 경로도 timing 균등화 수행 (enforceMinLatency 호출 보장)
    expect(enforceMinLatency).toHaveBeenCalled();
  });

  it("[Happy] body에 attemptId 미포함 — enumeration 방지", async () => {
    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });
    expect(json).not.toHaveProperty("attemptId");
  });

  it("[Boundary] x-forwarded-for 존재 → ipToRateLimitKey 경로로 정상 200", async () => {
    // IP 헤더가 있으면 getClientIp가 IP를 반환 → ipKey는 "v4:unknown"이 아닌
    // ipToRateLimitKey(ip) 결과를 사용한다.
    const res = await POST(makeReq(validBody, { forwardedFor: "203.0.113.7" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });
    expect(preflightSignupStart).toHaveBeenCalledWith("new@test.com", "v4:203.0.113.7");
  });

  // ── [Boundary] ─────────────────────────────────────────────────────────────

  it("[Boundary] preflight 차단 → fakeReturn(200 {ok:true}), side effect 0", async () => {
    rateLimitHolder.preflightOk = false;

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });

    // reserveSignupStart, sendVerificationEmail 미호출
    expect(reserveSignupStart).not.toHaveBeenCalled();
    expect(sendVerificationEmail).not.toHaveBeenCalled();
    expect(notifyAlreadySigned).not.toHaveBeenCalled();

    // fakeReturn 경로도 timing 균등화 수행
    expect(enforceMinLatency).toHaveBeenCalled();
  });

  it("[Boundary] preflight 차단 + 기존 쿠키 없을 때 → fake attemptId 쿠키 설정", async () => {
    rateLimitHolder.preflightOk = false;

    const res = await POST(makeReq(validBody));
    expect(res.status).toBe(200);

    const cookieName = attemptCookieName();
    expect(cookieHolder.store.has(cookieName)).toBe(true);
  });

  it("[Boundary] preflight 차단 + 기존 쿠키 있을 때 → 쿠키 회전(Set-Cookie 항상 발행, enumeration oracle 차단)", async () => {
    rateLimitHolder.preflightOk = false;

    // 미리 쿠키 세팅
    const existingAttemptId = "existing-attempt-id-12345";
    cookieHolder.store.set(attemptCookieName(), {
      value: existingAttemptId,
      options: {},
    });

    const res = await POST(makeReq(validBody));
    expect(res.status).toBe(200);

    // security P1: fakeReturn은 기존 쿠키 유무와 무관하게 항상 새 attemptId로 회전한다.
    // 정상 신규 경로와 Set-Cookie 발행 패턴을 동일화해 가입 여부 추론(enumeration) 차단.
    const rotated = cookieHolder.store.get(attemptCookieName())?.value;
    expect(typeof rotated).toBe("string");
    expect(rotated).not.toBe(existingAttemptId);
  });

  it("[Security] enumeration: 기존 user 경로도 클라 제출 쿠키를 회전 → 값-변화 패턴이 신규와 동일", async () => {
    // 공격자가 보낸(=클라가 가진) attempt 쿠키와, 응답 후 쿠키 값이 달라지는지를
    // 신규/기존 이메일에서 동일하게 만들어 "값 비교" enumeration oracle을 차단한다.
    await db()
      .insert(users)
      .values({ email: "new@test.com", name: "기존", passwordHash: "x" });
    const sentAttemptId = "client-sent-attempt-id-9999";
    cookieHolder.store.set(attemptCookieName(), { value: sentAttemptId, options: {} });

    const res = await POST(makeReq(validBody));
    expect(res.status).toBe(200);

    // 기존 user(fakeReturn) 경로도 항상 새 값으로 회전 → 공격자가 보낸 값과 달라진다.
    // happy(신규) 경로도 새 attemptId로 회전하므로 두 경로의 값-변화 패턴이 동일하다.
    const rotated = cookieHolder.store.get(attemptCookieName())?.value;
    expect(typeof rotated).toBe("string");
    expect(rotated).not.toBe(sentAttemptId);
  });

  it("[Boundary] 기존 user → notifyAlreadySigned 호출 + fakeReturn(200)", async () => {
    // DB에 기존 user 삽입
    await db()
      .insert(users)
      .values({ email: "new@test.com", name: "기존유저", passwordHash: "hashed:pw" });

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });

    expect(notifyAlreadySigned).toHaveBeenCalledTimes(1);
    expect(notifyAlreadySigned).toHaveBeenCalledWith("new@test.com", "new@test.com");
    expect(sendVerificationEmail).not.toHaveBeenCalled();
    expect(reserveSignupStart).not.toHaveBeenCalled();

    // 기존 user(fakeReturn) 경로도 timing 균등화 수행
    expect(enforceMinLatency).toHaveBeenCalled();
  });

  it("[Boundary] gmail 정규화 — notifyAlreadySigned(emailStorage, emailKey) 역할 구분", async () => {
    // gmail-class 도메인: storage form은 dot/plus 보존, key form은 strip.
    //   "New.User+tag@gmail.com" → storage "new.user+tag@gmail.com", key "newuser@gmail.com"
    // 기존 user는 storage form으로 저장되어 있으므로 emailStorage 매칭으로 발견되어야 하고,
    // notify에는 (storage=발송주소, key=dedupe키)가 올바른 역할로 전달되어야 한다.
    const emailStorage = "new.user+tag@gmail.com";
    const emailKey = "newuser@gmail.com";
    await db()
      .insert(users)
      .values({ email: emailStorage, name: "지메일유저", passwordHash: "x" });

    const res = await POST(makeReq({ ...validBody, email: "New.User+tag@gmail.com" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });

    // 첫 인자=발송 주소(storage), 둘째 인자=dedupe 키(key) — 두 값이 실제로 달라야 의미 있음
    expect(emailStorage).not.toBe(emailKey);
    expect(notifyAlreadySigned).toHaveBeenCalledTimes(1);
    expect(notifyAlreadySigned).toHaveBeenCalledWith(emailStorage, emailKey);
    expect(reserveSignupStart).not.toHaveBeenCalled();
  });

  it("[Boundary] 신규·기존 user 응답이 동일 — enumeration 안전", async () => {
    // 신규 user 응답
    const resNew = await POST(makeReq(validBody));
    const jsonNew = await resNew.json();

    // 기존 user 삽입
    await db()
      .insert(users)
      .values({ email: "existing@test.com", name: "기존", passwordHash: "x" });

    // 기존 user 응답
    const resExisting = await POST(
      makeReq({ ...validBody, email: "existing@test.com" })
    );
    const jsonExisting = await resExisting.json();

    expect(resNew.status).toBe(resExisting.status);
    expect(jsonNew).toEqual(jsonExisting);
  });

  it("[Boundary] reserve 실패 → fakeReturn(200), pending 없음", async () => {
    rateLimitHolder.reserveOk = false;

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });

    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("[Boundary] sendVerificationEmail 실패해도 200 유지 + 쿠키 설정됨", async () => {
    sendHolder.result = false;
    vi.mocked(sendVerificationEmail).mockResolvedValueOnce(false);

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });

    // 쿠키는 set됨 (pending 유지)
    expect(cookieHolder.store.has(attemptCookieName())).toBe(true);
  });

  // ── [Error] ─────────────────────────────────────────────────────────────────

  it("[Error] CSRF — origin 불일치 → 403 side-effect 0", async () => {
    const req = makeReq(validBody, { origin: "http://evil.com" });
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json).toEqual({ ok: false });

    expect(preflightSignupStart).not.toHaveBeenCalled();
    expect(reserveSignupStart).not.toHaveBeenCalled();
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("[Error] CSRF — Content-Type 불일치 → 403 side-effect 0", async () => {
    const req = makeReq(validBody, { contentType: "text/plain" });
    const res = await POST(req);

    expect(res.status).toBe(403);
    expect(preflightSignupStart).not.toHaveBeenCalled();
  });

  it("[Error] guard가 비-SameOriginGuardError throw → 재던지기(403 아님)", async () => {
    // assertSameOriginJsonRequest가 SameOriginGuardError 외 예외를 던지면 route는
    // 삼키지 않고 그대로 re-throw 해야 한다 (예상치 못한 장애를 200/403으로 숨기지 않음).
    guardHolder.override = () => {
      throw new TypeError("unexpected guard failure");
    };

    await expect(POST(makeReq(validBody))).rejects.toThrow("unexpected guard failure");
    expect(preflightSignupStart).not.toHaveBeenCalled();
  });

  it("[Error] schema 실패 (email 형식 위반) → 400 side-effect 0", async () => {
    const res = await POST(makeReq({ email: "not-an-email", password: "pw123456", name: "x" }));
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json).toEqual({ ok: false });

    expect(preflightSignupStart).not.toHaveBeenCalled();
    expect(reserveSignupStart).not.toHaveBeenCalled();
  });

  it("[Error] schema 실패 (password 8자 미만) → 400", async () => {
    const res = await POST(makeReq({ email: "test@test.com", password: "short", name: "x" }));
    expect(res.status).toBe(400);
  });

  it("[Error] body 비-JSON → 400 side-effect 0", async () => {
    const headers = new Headers();
    headers.set("content-type", "application/json");
    headers.set("origin", "http://localhost:3000");
    const req = new Request("http://localhost:3000/api/auth/signup/start", {
      method: "POST",
      headers,
      body: "not-json-at-all{{{",
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json).toEqual({ ok: false });

    expect(preflightSignupStart).not.toHaveBeenCalled();
  });

  it("[Error] OTP_PEPPER 미설정 → 신규 user 경로에서 throw (서버 오류 노출 안 함)", async () => {
    // getOtpPepper는 pepper env가 없으면 throw. 신규 user(=otpHash 생성) 경로에서만
    // 도달하며, 환경설정 누락은 200/403으로 숨기지 않고 그대로 전파되어야 한다.
    // @/lib/otp가 mock되어 있으므로, 해당 테스트에서만 getOtpPepper를 실제 동작처럼 throw로 오버라이드한다.
    vi.mocked(getOtpPepper).mockImplementationOnce(() => {
      throw new Error("OTP_PEPPER required");
    });

    await expect(POST(makeReq(validBody))).rejects.toThrow("OTP_PEPPER required");
    // 신규 user 판별까지는 진행하므로 preflight는 호출됨, reserve는 미도달
    expect(preflightSignupStart).toHaveBeenCalledTimes(1);
    expect(reserveSignupStart).not.toHaveBeenCalled();
  });
});
