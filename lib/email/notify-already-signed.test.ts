// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted로 팩토리/mock 내부에서 안전하게 참조
const { mockEmailsSend, mockCheckDailyLimitForNotify } = vi.hoisted(() => ({
  mockEmailsSend: vi.fn(),
  mockCheckDailyLimitForNotify: vi.fn(),
}));

vi.mock("resend", () => {
  return {
    Resend: class MockResend {
      emails = { send: mockEmailsSend };
    },
  };
});

vi.mock("@/lib/rate-limit", () => ({
  checkDailyLimitForNotify: mockCheckDailyLimitForNotify,
}));

import { notifyAlreadySigned } from "./notify-already-signed";

describe("notifyAlreadySigned", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    mockEmailsSend.mockReset();
    mockCheckDailyLimitForNotify.mockReset();
  });

  // [Happy] dedupe 통과 → Resend 발송 호출
  it("[Happy] dedupe 통과(ok:true) → Resend 발송 호출", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockEmailsSend.mockResolvedValue({ data: { id: "msg-2" }, error: null });

    await notifyAlreadySigned("user@example.com", "user-key");

    expect(mockEmailsSend).toHaveBeenCalledOnce();
    expect(mockEmailsSend).toHaveBeenCalledWith({
      from: "noreply@example.com",
      to: "user@example.com",
      subject: "[Retrieval] 이미 가입된 계정 안내",
      text: expect.stringContaining("이미 Retrieval에 가입"),
    });
  });

  // [Boundary] dedupe 차단(ok:false) → Resend 미호출
  it("[Boundary] dedupe 차단(ok:false) → Resend 미호출", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: false });

    await notifyAlreadySigned("user@example.com", "user-key");

    expect(mockEmailsSend).not.toHaveBeenCalled();
  });

  // [Boundary] RESEND_API_KEY 미설정 → checkDailyLimit 이후 silent return (예외 없음)
  it("[Boundary] RESEND_API_KEY 미설정 → 예외 없이 return", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });

    await expect(notifyAlreadySigned("user@example.com", "user-key")).resolves.toBeUndefined();
    expect(mockEmailsSend).not.toHaveBeenCalled();
  });

  // [Error] Resend가 error 반환 → silent (예외 throw 없음, void 반환)
  it("[Error] Resend error 반환 → silent (예외 없음)", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockEmailsSend.mockResolvedValue({ data: null, error: { statusCode: 429, message: "Rate limited" } });

    await expect(notifyAlreadySigned("user@example.com", "user-key")).resolves.toBeUndefined();
  });

  // [Error] timeout — send가 5초 응답 없음 → silent (예외 throw 없음)
  it("[Error] timeout (hanging Promise) → silent", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockEmailsSend.mockReturnValue(new Promise(() => {}));

    vi.useFakeTimers();
    const promise = notifyAlreadySigned("user@example.com", "user-key");
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBeUndefined();
    vi.useRealTimers();
  });

  // [Error] Resend가 예외 throw → silent (예외 전파 없음)
  it("[Error] Resend 예외 throw → silent (예외 전파 없음)", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockEmailsSend.mockRejectedValue(new Error("connection refused"));

    await expect(notifyAlreadySigned("user@example.com", "user-key")).resolves.toBeUndefined();
  });

  // [Error] Resend가 non-Error 값(문자열) throw → silent (String(err) 분기 커버)
  it("[Error] Resend non-Error 값 throw → silent", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockEmailsSend.mockRejectedValue("string failure");

    await expect(notifyAlreadySigned("user@example.com", "user-key")).resolves.toBeUndefined();
  });
});
