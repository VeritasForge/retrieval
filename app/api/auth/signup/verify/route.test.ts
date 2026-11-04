// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";

// ── next/headers cookies mock ────────────────────────────────────────────────
// Map 기반 in-memory store — readAttemptCookie/createSessionForUser를 실제로 실행하며
// 쿠키 get/set 동작을 검증한다.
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
vi.mock("next-auth/jwt", () => ({
  encode: vi.fn(async () => "mock-session-token"),
}));

// ── rate-limit mock ───────────────────────────────────────────────────────────
const rateLimitHolder = vi.hoisted(() => ({
  ipOk: true,
  lockoutOk: true,
  sessionCreateThrow: false,
}));

vi.mock("@/lib/rate-limit", () => ({
  checkAndRecordSignupIpHourly: vi.fn(async () => ({
    ok: rateLimitHolder.ipOk,
  })),
  checkVerifyAttemptLockout: vi.fn(async () => ({
    ok: rateLimitHolder.lockoutOk,
  })),
  recordVerifyCodeMismatch: vi.fn(async () => {}),
}));

// ── otp mock ──────────────────────────────────────────────────────────────────
const otpHolder = vi.hoisted(() => ({
  valid: true,
}));

vi.mock("@/lib/otp", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/otp")>();
  return {
    ...actual,
    verifyOtp: vi.fn(() => otpHolder.valid),
    getOtpPepper: vi.fn(() => "test-pepper"),
    getPepperVersion: vi.fn(() => 1),
  };
});

// ── enforceMinLatency / assertSameOriginJsonRequest mock ─────────────────────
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

// ── db mock ───────────────────────────────────────────────────────────────────
const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

// ── seed-defaults mock ────────────────────────────────────────────────────────
vi.mock("@/db/seed-defaults", () => ({
  seedDefaultsForUser: vi.fn(async () => {}),
}));

import { makeTestDb, type TestDb } from "@/test/db";
import { users, pendingSignups } from "@/db/schema";
import { eq } from "drizzle-orm";
import { attemptCookieName, sessionCookieName } from "@/lib/auth-session";
import { enforceMinLatency } from "@/lib/utils";
import { checkAndRecordSignupIpHourly, checkVerifyAttemptLockout, recordVerifyCodeMismatch } from "@/lib/rate-limit";
import { verifyOtp, getOtpPepper } from "@/lib/otp";
import { seedDefaultsForUser } from "@/db/seed-defaults";
import { POST } from "./route";

const db = () => dbHolder.db as TestDb;

// ── 상수 ──────────────────────────────────────────────────────────────────────
const VALID_ATTEMPT_ID = "550e8400-e29b-41d4-a716-446655440000";
const VALID_EMAIL = "test@example.com";
const VALID_CODE = "123456";
const OTP_HASH = "deadbeef";
const FUTURE_EXPIRES = new Date(Date.now() + 600_000); // 10분 후
const PAST_EXPIRES = new Date(Date.now() - 1000); // 이미 만료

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
  return new Request("http://localhost:3000/api/auth/signup/verify", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

const validBody = {
  email: VALID_EMAIL,
  code: VALID_CODE,
};

/** DB에 pending_signups 행 삽입 */
async function insertPending(opts: {
  email?: string;
  emailKey?: string;
  attemptId?: string;
  expiresAt?: Date;
  attempts?: number;
  otpHash?: string;
} = {}) {
  const email = opts.email ?? VALID_EMAIL;
  const emailKey = opts.emailKey ?? VALID_EMAIL;
  await db()
    .insert(pendingSignups)
    .values({
      email,
      emailKey,
      name: "테스터",
      passwordHash: "hashed:password123",
      otpHash: opts.otpHash ?? OTP_HASH,
      pepperVersion: 1,
      attemptId: opts.attemptId ?? VALID_ATTEMPT_ID,
      expiresAt: opts.expiresAt ?? FUTURE_EXPIRES,
      attempts: opts.attempts ?? 0,
      lastSentAt: new Date(),
    });
}

/** attempt 쿠키를 미리 저장 */
function setAttemptCookie(value: string = VALID_ATTEMPT_ID) {
  cookieHolder.store.set(attemptCookieName(), { value });
}

// ── 테스트 ────────────────────────────────────────────────────────────────────

describe("POST /api/auth/signup/verify", () => {
  beforeEach(async () => {
    // 상태 초기화
    cookieHolder.store.clear();
    rateLimitHolder.ipOk = true;
    rateLimitHolder.lockoutOk = true;
    rateLimitHolder.sessionCreateThrow = false;
    otpHolder.valid = true;
    guardHolder.override = null;
    vi.clearAllMocks();

    // 환경 변수
    process.env.OTP_PEPPER = "test-pepper";
    process.env.AUTH_SECRET = "test-auth-secret-32bytes-padding!!";
    process.env.APP_HOSTS = "localhost:3000";

    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // ── [Happy] ─────────────────────────────────────────────────────────────────

  it("[Happy] 올바른 코드 → users INSERT + seedDefaults + pending DELETE + 세션 → {ok:true, verified:true}", async () => {
    await insertPending();
    setAttemptCookie();

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: true });

    // users에 삽입됐는지 확인
    const inserted = await db().select().from(users).where(eq(users.email, VALID_EMAIL));
    expect(inserted).toHaveLength(1);
    expect(inserted[0].email).toBe(VALID_EMAIL);
    expect(inserted[0].emailVerifiedAt).toBeTruthy();

    // seedDefaultsForUser 호출됨
    expect(seedDefaultsForUser).toHaveBeenCalledTimes(1);
    expect(seedDefaultsForUser).toHaveBeenCalledWith(inserted[0].id, expect.anything());

    // pending_signups에서 삭제됐는지 확인
    const remaining = await db().select().from(pendingSignups).where(eq(pendingSignups.emailKey, VALID_EMAIL));
    expect(remaining).toHaveLength(0);

    // 세션 쿠키 설정됨
    const sessName = sessionCookieName();
    expect(cookieHolder.store.has(sessName)).toBe(true);

    // enforceMinLatency 호출됨
    expect(enforceMinLatency).toHaveBeenCalled();
  });

  // ── [Boundary] ─────────────────────────────────────────────────────────────

  it("[Boundary] attemptId 불일치 → attempts 미증가 + {ok:true, verified:false}", async () => {
    await insertPending({ attemptId: "660e8400-e29b-41d4-a716-446655440000" });
    setAttemptCookie("770e8400-e29b-41d4-a716-446655440000");

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // attempts가 증가하지 않아야 함 (recordVerifyCodeMismatch 미호출)
    expect(recordVerifyCodeMismatch).not.toHaveBeenCalled();

    // users INSERT 없음
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);
  });

  it("[Boundary] 만료된 pending → pending DELETE + {ok:true, verified:false}", async () => {
    await insertPending({ expiresAt: PAST_EXPIRES });
    setAttemptCookie();

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // 만료 pending은 삭제돼야 함
    const remaining = await db().select().from(pendingSignups).where(eq(pendingSignups.emailKey, VALID_EMAIL));
    expect(remaining).toHaveLength(0);

    // users INSERT 없음
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);
  });

  it("[Boundary] 코드 불일치 → attempts++ (1→2) → {ok:true, verified:false}", async () => {
    otpHolder.valid = false;
    await insertPending({ attempts: 1 });
    setAttemptCookie();

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // recordVerifyCodeMismatch 호출됨
    expect(recordVerifyCodeMismatch).toHaveBeenCalledTimes(1);
    expect(recordVerifyCodeMismatch).toHaveBeenCalledWith(VALID_EMAIL, expect.anything());

    // attempts가 2로 업데이트됨
    const [updated] = await db().select().from(pendingSignups).where(eq(pendingSignups.emailKey, VALID_EMAIL));
    expect(updated.attempts).toBe(2);

    // users INSERT 없음
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);

    // code_mismatch 경로(fail())도 timing 균등화 수행
    expect(enforceMinLatency).toHaveBeenCalled();
  });

  it("[Boundary] 재발송 직후(attempts=0) 1회 불일치 → attempts 1 + pending 유지 (3-strike reset 효과)", async () => {
    // reserveSignupResend는 재발송 시 attempts를 0으로 리셋한다(lib/rate-limit.test.ts에서 검증).
    // 그 직후 상태(attempts=0)에서 1회 불일치하면 next=1 < MAX_VERIFY_ATTEMPTS(3)이므로
    // pending이 삭제되지 않고 유지되어야 한다 → 재발송이 strike 카운터를 실제로 리셋해
    // 누적 실패가 재발송 경계를 넘어 carry-over되지 않음을 (resend-reset 테스트와 합성하여) 확인.
    otpHolder.valid = false;
    await insertPending({ attempts: 0 });
    setAttemptCookie();

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // attempts 0 → 1, pending 유지(삭제 안 됨)
    const [updated] = await db().select().from(pendingSignups).where(eq(pendingSignups.emailKey, VALID_EMAIL));
    expect(updated.attempts).toBe(1);

    expect(enforceMinLatency).toHaveBeenCalled();
  });

  it("[Boundary] 3회째 코드 불일치 → pending DELETE + {ok:true, verified:false}", async () => {
    otpHolder.valid = false;
    await insertPending({ attempts: 2 }); // 2회 실패 이력, 3번째 시도
    setAttemptCookie();

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // recordVerifyCodeMismatch 호출됨
    expect(recordVerifyCodeMismatch).toHaveBeenCalledTimes(1);

    // 3회 누적 → pending DELETE
    const remaining = await db().select().from(pendingSignups).where(eq(pendingSignups.emailKey, VALID_EMAIL));
    expect(remaining).toHaveLength(0);

    // users INSERT 없음
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);

    // attempts_exceeded 경로(fail())도 timing 균등화 수행
    expect(enforceMinLatency).toHaveBeenCalled();
  });

  it("[Boundary] 세션 발급 실패 → {ok:true, verified:true, loginRequired:true}", async () => {
    // next-auth/jwt encode가 throw되도록
    const { encode } = await import("next-auth/jwt");
    vi.mocked(encode).mockRejectedValueOnce(new Error("session error"));

    await insertPending();
    setAttemptCookie();

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: true, loginRequired: true });

    // users INSERT는 성공됨
    const usersInDb = await db().select().from(users).where(eq(users.email, VALID_EMAIL));
    expect(usersInDb).toHaveLength(1);

    // enforceMinLatency 호출됨 (fallback 경로에서도)
    expect(enforceMinLatency).toHaveBeenCalled();
  });

  it("[Boundary] 성공 트랜잭션 실패 → {ok:true, verified:false}", async () => {
    // 올바른 코드로 verifyOtp는 통과(otpHolder.valid=true)하지만, 성공 트랜잭션 내부의
    // seedDefaultsForUser가 throw → 트랜잭션 롤백 → catch 경로(verified:false) 진입.
    vi.mocked(seedDefaultsForUser).mockRejectedValueOnce(new Error("seed failure"));

    await insertPending();
    setAttemptCookie();

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // 트랜잭션 롤백 → users INSERT가 커밋되지 않아야 함
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);

    // pending도 롤백되어 그대로 남아 있어야 함 (DELETE도 롤백)
    const remaining = await db()
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, VALID_EMAIL));
    expect(remaining).toHaveLength(1);

    // 세션 발급 단계까지 도달하지 않음
    expect(cookieHolder.store.has(sessionCookieName())).toBe(false);

    // catch 경로도 enforceMinLatency 호출됨 (timing 균등화)
    expect(enforceMinLatency).toHaveBeenCalled();
  });

  it("[Boundary] pending 없음 (pending SELECT 0건) → {ok:true, verified:false}", async () => {
    setAttemptCookie();
    // pending 없이 요청

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);
  });

  // ── [Error] ──────────────────────────────────────────────────────────────────

  it("[Error] CSRF — origin 불일치 → 403, side-effect 0", async () => {
    const res = await POST(makeReq(validBody, { origin: "http://evil.com" }));
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json).toEqual({ ok: false });

    // 어떤 side-effect도 없어야 함
    expect(checkAndRecordSignupIpHourly).not.toHaveBeenCalled();
    expect(checkVerifyAttemptLockout).not.toHaveBeenCalled();
    expect(verifyOtp).not.toHaveBeenCalled();
    // CSRF는 본문 파싱 전 origin 거절 — timing 균등화 대상 아님 (의도적)
    expect(enforceMinLatency).not.toHaveBeenCalled();
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);
  });

  it("[Error] CSRF — Content-Type 불일치 → 403, side-effect 0", async () => {
    const res = await POST(makeReq(validBody, { contentType: "text/plain" }));

    expect(res.status).toBe(403);
    expect(checkAndRecordSignupIpHourly).not.toHaveBeenCalled();
  });

  it("[Error] guard가 비-SameOriginGuardError throw → 재던지기(403 아님)", async () => {
    // assertSameOriginJsonRequest가 SameOriginGuardError 외 예외를 던지면 route는
    // 삼키지 않고 그대로 re-throw 해야 한다 (예상치 못한 장애를 200/403으로 숨기지 않음).
    guardHolder.override = () => {
      throw new TypeError("unexpected guard failure");
    };

    await expect(POST(makeReq(validBody))).rejects.toThrow("unexpected guard failure");
    expect(checkAndRecordSignupIpHourly).not.toHaveBeenCalled();
  });

  it("[Error] schema 400 — email 형식 위반, side-effect 0", async () => {
    const res = await POST(makeReq({ email: "not-an-email", code: "123456" }));
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json).toEqual({ ok: false });

    // 본문 파싱 후 경로 — 완료조건 #12에 따라 timing 균등화 적용
    expect(enforceMinLatency).toHaveBeenCalled();
    expect(checkAndRecordSignupIpHourly).not.toHaveBeenCalled();
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("[Error] schema 400 — code 없음, side-effect 0", async () => {
    const res = await POST(makeReq({ email: VALID_EMAIL }));
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json).toEqual({ ok: false });

    expect(checkAndRecordSignupIpHourly).not.toHaveBeenCalled();
  });

  it("[Error] schema 400 — code 비6자리(형식 위반) → verifyOtp 미도달 (rl-verify F-A: HMAC 증폭 차단)", async () => {
    // 거대/비정상 code는 verifyOtp의 HMAC 연산에 도달하기 전에 schema 경계에서 거절돼야 한다.
    const res = await POST(makeReq({ email: VALID_EMAIL, code: "1".repeat(100000) }));
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json).toEqual({ ok: false });

    // HMAC 연산(verifyOtp) 미도달 + rate-limit 기록 0
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(checkAndRecordSignupIpHourly).not.toHaveBeenCalled();
  });

  it("[Error] schema 400 — body 비-JSON, side-effect 0", async () => {
    const headers = new Headers();
    headers.set("content-type", "application/json");
    headers.set("origin", "http://localhost:3000");
    const req = new Request("http://localhost:3000/api/auth/signup/verify", {
      method: "POST",
      headers,
      body: "not-json{{{{",
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json).toEqual({ ok: false });

    expect(checkAndRecordSignupIpHourly).not.toHaveBeenCalled();
  });

  it("[Error] IP lockout → fail {ok:true, verified:false}", async () => {
    rateLimitHolder.ipOk = false;
    setAttemptCookie();
    await insertPending();

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    expect(checkVerifyAttemptLockout).not.toHaveBeenCalled();
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("[Error] verify lockout → fail {ok:true, verified:false}", async () => {
    rateLimitHolder.lockoutOk = false;
    setAttemptCookie();
    await insertPending();

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("[Error] cookie 부재 → fail {ok:true, verified:false}, verifyOtp 미호출", async () => {
    await insertPending();
    // 쿠키를 set하지 않음

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    expect(verifyOtp).not.toHaveBeenCalled();

    // users INSERT 없음
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);
  });

  // ── takeover 회귀 (필수) ────────────────────────────────────────────────────

  it("[Security] takeover 방지: 공격자가 start로 pending 생성 → victim이 attemptId 없이 verify → users INSERT 0", async () => {
    // 공격자가 pending을 생성했지만 victim에게 attemptId 쿠키가 없는 상황
    await insertPending({ attemptId: VALID_ATTEMPT_ID });
    // victim: 쿠키 없음

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // users INSERT가 없어야 함
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);

    // attempts 미증가
    expect(recordVerifyCodeMismatch).not.toHaveBeenCalled();
  });

  it("[Security] takeover 방지: 다른 attemptId 쿠키 → attemptId_mismatch → users INSERT 0", async () => {
    await insertPending({ attemptId: VALID_ATTEMPT_ID });
    // 공격자/다른 브라우저의 쿠키
    setAttemptCookie("aaaabbbb-0000-1111-2222-ffffffffffff");

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // users INSERT 없음
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);

    // attempts 미증가
    expect(recordVerifyCodeMismatch).not.toHaveBeenCalled();
  });

  // ── timing ─────────────────────────────────────────────────────────────────

  it("[Timing] 성공 경로도 enforceMinLatency 호출됨", async () => {
    await insertPending();
    setAttemptCookie();

    await POST(makeReq(validBody));

    expect(enforceMinLatency).toHaveBeenCalled();
  });

  it("[Timing] 실패 경로(만료)도 enforceMinLatency 호출됨", async () => {
    await insertPending({ expiresAt: PAST_EXPIRES });
    setAttemptCookie();

    await POST(makeReq(validBody));

    expect(enforceMinLatency).toHaveBeenCalled();
  });

  it("[Timing] CSRF 403은 enforceMinLatency 없이 즉시 반환", async () => {
    const res = await POST(makeReq(validBody, { origin: "http://evil.com" }));

    expect(res.status).toBe(403);
    // CSRF는 빠른 거절 — enforceMinLatency 불필요
    expect(enforceMinLatency).not.toHaveBeenCalled();
  });

  // ── coverage 보강 ────────────────────────────────────────────────────────────

  it("[Boundary] x-forwarded-for 존재 → ipToRateLimitKey 경로로 정상 처리", async () => {
    // IP 헤더가 있으면 getClientIp가 IP를 반환 → ipKey는 "v4:unknown"이 아닌
    // ipToRateLimitKey(ip) 결과를 사용한다 (삼항 true 분기).
    await insertPending();
    setAttemptCookie();

    const res = await POST(makeReq(validBody, { forwardedFor: "203.0.113.7" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: true });
    expect(checkAndRecordSignupIpHourly).toHaveBeenCalledWith("v4:203.0.113.7");
  });

  it("[Error] OTP_PEPPER 미설정 → verifyOtp 인자 평가 시 throw 전파(숨기지 않음)", async () => {
    // getOtpPepper는 pepper env가 없으면 throw. 코드 검증 직전(attemptId 일치 통과 후)에만
    // 도달하며, 환경설정 누락은 200/403으로 숨기지 않고 그대로 전파되어야 한다.
    // @/lib/otp가 mock되어 있으므로 해당 테스트에서만 getOtpPepper를 throw로 오버라이드한다.
    vi.mocked(getOtpPepper).mockImplementationOnce(() => {
      throw new Error("OTP_PEPPER required");
    });

    await insertPending();
    setAttemptCookie();

    await expect(POST(makeReq(validBody))).rejects.toThrow("OTP_PEPPER required");

    // 코드 검증 전까지 진행하므로 IP/lockout 게이트는 호출됨, users INSERT는 미도달
    expect(checkAndRecordSignupIpHourly).toHaveBeenCalledTimes(1);
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);
  });

  it("[Boundary] 성공 트랜잭션이 non-Error 값 throw → catch String(err) 경로 → {ok:true, verified:false}", async () => {
    // seedDefaultsForUser가 Error가 아닌 값(문자열)을 throw → catch의 String(err) 분기 커버.
    vi.mocked(seedDefaultsForUser).mockImplementationOnce(async () => {
      throw "non-error-rejection";
    });

    await insertPending();
    setAttemptCookie();

    const res = await POST(makeReq(validBody));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // 롤백되어 users INSERT 없음
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);
  });

  it("[Security] 성공 트랜잭션 실패 로그에 이메일·이름·비밀번호 해시가 남지 않는다 (message 미기록)", async () => {
    // drizzle DrizzleQueryError의 message에는 쿼리 params(이메일·이름·해시)가 들어간다.
    const leaky = Object.assign(
      new Error(
        'Failed query: insert into "users" params: leak@example.com,유출이름,hashed:leak-secret',
      ),
      { cause: { code: "23505" } },
    );
    vi.mocked(seedDefaultsForUser).mockRejectedValueOnce(leaky);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await insertPending();
    setAttemptCookie();

    const res = await POST(makeReq(validBody));
    expect(await res.json()).toEqual({ ok: true, verified: false });

    const call = errorSpy.mock.calls.find((c) => c[0] === "[signup/verify] success_tx_failed");
    expect(call).toBeDefined();
    expect(call![1]).toEqual({ name: "Error", code: "23505" });
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).not.toContain("leak@example.com");
    expect(logged).not.toContain("유출이름");
    expect(logged).not.toContain("leak-secret");
    errorSpy.mockRestore();
  });

  // ── 최근 로그인 방식 기록 ────────────────────────────────────────────────────

  it("[Happy] 가입 완료 시 last-login-method = \"email\"", async () => {
    await insertPending();
    setAttemptCookie();

    const res = await POST(makeReq(validBody));

    expect(await res.json()).toEqual({ ok: true, verified: true });
    expect(cookieHolder.store.get("last-login-method")?.value).toBe("email");
  });

  it("[Error] 세션 발급 실패 시 last-login-method 기록 안 함", async () => {
    const { encode } = await import("next-auth/jwt");
    vi.mocked(encode).mockRejectedValueOnce(new Error("session error"));

    await insertPending();
    setAttemptCookie();

    const res = await POST(makeReq(validBody));

    expect(await res.json()).toEqual({ ok: true, verified: true, loginRequired: true });
    expect(cookieHolder.store.has("last-login-method")).toBe(false);
  });
});
