// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";

// ── next/headers cookies mock ────────────────────────────────────────────────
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
// resend 라우트는 이메일 발송을 after()로 응답 후 처리한다. 단위 테스트에는 request scope가
// 없으므로 after를 콜백 동기 실행으로 stub해 발송 호출을 검증 가능하게 한다. NextResponse는 보존.
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: (cb: () => unknown) => { void cb(); } };
});

// ── rate-limit mock ───────────────────────────────────────────────────────────
const rateLimitHolder = vi.hoisted(() => ({
  resendOk: true,
  resendEmail: "test@example.com",
}));

vi.mock("@/lib/rate-limit", () => ({
  reserveSignupResend: vi.fn(async () => ({
    ok: rateLimitHolder.resendOk,
    email: rateLimitHolder.resendOk ? rateLimitHolder.resendEmail : undefined,
  })),
}));

// ── otp mock ──────────────────────────────────────────────────────────────────
vi.mock("@/lib/otp", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/otp")>();
  return {
    ...actual,
    generateOtp: vi.fn(() => "654321"),
    hashOtp: vi.fn(() => "new-otp-hash-hex"),
    getOtpPepper: vi.fn(() => "test-pepper"),
    getPepperVersion: vi.fn(() => 1),
  };
});

// ── send-verification mock ────────────────────────────────────────────────────
const sendHolder = vi.hoisted(() => ({ called: false }));
vi.mock("@/lib/email/send-verification", () => ({
  sendVerificationEmail: vi.fn(async () => {
    sendHolder.called = true;
    return true;
  }),
}));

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

import { reserveSignupResend } from "@/lib/rate-limit";
import { sendVerificationEmail } from "@/lib/email/send-verification";
import { getOtpPepper } from "@/lib/otp";
import { attemptCookieName } from "@/lib/auth-session";
import { enforceMinLatency } from "@/lib/utils";
import { POST } from "./route";

const VALID_ATTEMPT_ID = "550e8400-e29b-41d4-a716-446655440000";

// ── 헬퍼 ─────────────────────────────────────────────────────────────────────

/** Same-Origin JSON POST 요청 빌더 (body 없음 — attemptId 쿠키 기반) */
function makeReq(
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
  return new Request("http://localhost:3000/api/auth/signup/resend", {
    method: "POST",
    headers,
    body: null,
  });
}

/** attempt 쿠키를 미리 저장 */
function setAttemptCookie(value: string = VALID_ATTEMPT_ID) {
  cookieHolder.store.set(attemptCookieName(), { value });
}

// ── 테스트 ────────────────────────────────────────────────────────────────────

describe("POST /api/auth/signup/resend", () => {
  beforeEach(() => {
    cookieHolder.store.clear();
    rateLimitHolder.resendOk = true;
    rateLimitHolder.resendEmail = "test@example.com";
    sendHolder.called = false;
    guardHolder.override = null;
    vi.clearAllMocks();

    process.env.OTP_PEPPER = "test-pepper";
    process.env.APP_HOSTS = "localhost:3000";
  });

  // ── [Happy] ─────────────────────────────────────────────────────────────────

  it("[Happy] 유효 attemptId 쿠키 + pending 존재 + cooldown 통과 → 200 + setAttemptCookie(새값) + sendVerificationEmail 호출", async () => {
    setAttemptCookie();

    const res = await POST(makeReq());
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });

    // reserveSignupResend 호출됨
    expect(reserveSignupResend).toHaveBeenCalledTimes(1);
    expect(reserveSignupResend).toHaveBeenCalledWith(
      expect.objectContaining({
        attemptId: VALID_ATTEMPT_ID,
        ipKey: expect.any(String),
        newOtpHash: expect.any(String),
        newAttemptId: expect.any(String),
        pepperVersion: expect.any(Number),
      }),
    );

    // 쿠키가 새 값으로 갱신됨 (VALID_ATTEMPT_ID와 달라야 함)
    const newCookieValue = cookieHolder.store.get(attemptCookieName())?.value;
    expect(typeof newCookieValue).toBe("string");
    expect(newCookieValue).not.toBe(VALID_ATTEMPT_ID); // rotate됨

    // sendVerificationEmail 호출됨
    expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(sendVerificationEmail).toHaveBeenCalledWith("test@example.com", "654321");

    // enforceMinLatency 호출됨
    expect(enforceMinLatency).toHaveBeenCalled();
  });

  // ── [Boundary] ─────────────────────────────────────────────────────────────

  it("[Boundary] attemptId 쿠키 없음 → 200 generic + reserveSignupResend 미호출 + 미발송", async () => {
    // 쿠키 set 안 함

    const res = await POST(makeReq());
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });

    expect(reserveSignupResend).not.toHaveBeenCalled();
    expect(sendVerificationEmail).not.toHaveBeenCalled();
    expect(enforceMinLatency).toHaveBeenCalled(); // timing 균등화는 수행
  });

  it("[Boundary] cooldown 미경과(reserveSignupResend → ok:false) → 200 generic + 미발송 + 쿠키 미변경", async () => {
    rateLimitHolder.resendOk = false;
    setAttemptCookie();

    const res = await POST(makeReq());
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });

    expect(sendVerificationEmail).not.toHaveBeenCalled();

    // 쿠키 미변경 (기존 값 그대로)
    expect(cookieHolder.store.get(attemptCookieName())?.value).toBe(VALID_ATTEMPT_ID);
  });

  it("[Boundary] 만료 pending → reserveSignupResend ok:false → 200 + 미발송", async () => {
    rateLimitHolder.resendOk = false;
    setAttemptCookie();

    const res = await POST(makeReq());
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("[Boundary] email 일 10통 도달 → ok:false → 200 미발송", async () => {
    rateLimitHolder.resendOk = false;
    setAttemptCookie();

    const res = await POST(makeReq());
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("[Boundary] pending 없음(fake attemptId) → ok:false → 200 미발송", async () => {
    rateLimitHolder.resendOk = false;
    setAttemptCookie("ffffffff-fake-0000-0000-000000000000");

    const res = await POST(makeReq());
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("[Boundary] 성공 vs 거부 응답이 동일 — enumeration 방지", async () => {
    // 성공
    setAttemptCookie();
    const resOk = await POST(makeReq());
    const jsonOk = await resOk.json();

    // 거부
    rateLimitHolder.resendOk = false;
    cookieHolder.store.clear();
    setAttemptCookie();
    const resFail = await POST(makeReq());
    const jsonFail = await resFail.json();

    expect(resOk.status).toBe(resFail.status);
    expect(jsonOk).toEqual(jsonFail);
  });

  it("[Boundary] x-forwarded-for 존재 → ipToRateLimitKey 경로로 정상 200", async () => {
    setAttemptCookie();

    const res = await POST(makeReq({ forwardedFor: "203.0.113.7" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true });
    expect(reserveSignupResend).toHaveBeenCalledWith(
      expect.objectContaining({ ipKey: "v4:203.0.113.7" }),
    );
  });

  // ── [Error] ─────────────────────────────────────────────────────────────────

  it("[Error] CSRF — origin 불일치 → 403, side-effect 0", async () => {
    setAttemptCookie();

    const res = await POST(makeReq({ origin: "http://evil.com" }));
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json).toEqual({ ok: false });

    // CSRF는 모든 side-effect 0
    expect(reserveSignupResend).not.toHaveBeenCalled();
    expect(sendVerificationEmail).not.toHaveBeenCalled();
    expect(enforceMinLatency).not.toHaveBeenCalled();
  });

  it("[Error] CSRF — Content-Type 불일치 → 403, side-effect 0", async () => {
    setAttemptCookie();

    const res = await POST(makeReq({ contentType: "text/plain" }));

    expect(res.status).toBe(403);
    expect(reserveSignupResend).not.toHaveBeenCalled();
  });

  it("[Error] guard가 비-SameOriginGuardError throw → 재던지기(403 아님)", async () => {
    guardHolder.override = () => {
      throw new TypeError("unexpected guard failure");
    };
    setAttemptCookie();

    await expect(POST(makeReq())).rejects.toThrow("unexpected guard failure");
    expect(reserveSignupResend).not.toHaveBeenCalled();
  });

  it("[Error] DB 에러(reserveSignupResend throw) → 그대로 전파 (fail-close)", async () => {
    vi.mocked(reserveSignupResend).mockRejectedValueOnce(new Error("db down"));
    setAttemptCookie();

    await expect(POST(makeReq())).rejects.toThrow("db down");
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("[Error] OTP_PEPPER 미설정 → getOtpPepper throw → 그대로 전파", async () => {
    // @/lib/otp가 mock되어 있으므로 해당 테스트에서만 getOtpPepper를 throw로 오버라이드한다.
    vi.mocked(getOtpPepper).mockImplementationOnce(() => {
      throw new Error("OTP_PEPPER required");
    });
    setAttemptCookie();

    await expect(POST(makeReq())).rejects.toThrow("OTP_PEPPER required");
    expect(reserveSignupResend).not.toHaveBeenCalled();
  });
});
