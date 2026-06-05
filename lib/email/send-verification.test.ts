// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Resend mock: vi.hoisted로 팩토리 내부에서 안전하게 참조
const { mockEmailsSend } = vi.hoisted(() => ({
  mockEmailsSend: vi.fn(),
}));

vi.mock("resend", () => {
  return {
    Resend: class MockResend {
      emails = { send: mockEmailsSend };
    },
  };
});

import { sendVerificationEmail } from "./send-verification";

describe("sendVerificationEmail", () => {
  let errSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.unstubAllEnvs();
    mockEmailsSend.mockReset();
    errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    errSpy.mockRestore();
  });

  // [Happy] 정상 발송 → true (+ 페이로드 검증: from/to/subject/text)
  it("[Happy] 정상 발송 → true", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockEmailsSend.mockResolvedValue({ data: { id: "msg-1" }, error: null });

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(true);
    expect(mockEmailsSend).toHaveBeenCalledWith({
      from: "noreply@example.com",
      to: "user@example.com",
      subject: "[Retrieval] 가입 인증 코드",
      text: expect.stringContaining("123456"),
    });
  });

  // [Boundary] RESEND_API_KEY 부재 → false (환경변수 없음)
  it("[Boundary] RESEND_API_KEY 미설정 → false", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(false);
    // 구조화 실패 로그 계약 (rl-verify F-B)
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "verification", reason: "missing_config" }),
    );
  });

  // [Boundary] RESEND_FROM 미설정 → false
  it("[Boundary] RESEND_FROM 미설정 → false", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "");

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(false);
  });

  // [Error] Resend가 error 객체를 반환 → false
  it("[Error] Resend error 객체 반환 → false", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockEmailsSend.mockResolvedValue({ data: null, error: { statusCode: 500, message: "Internal Server Error" } });

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(false);
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "verification", reason: "resend_error" }),
    );
  });

  // [Error] timeout — send가 5초 이내 응답하지 않음 → false
  it("[Error] timeout (hanging Promise) → false", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    // never resolves
    mockEmailsSend.mockReturnValue(new Promise(() => {}));

    vi.useFakeTimers();
    const promise = sendVerificationEmail("user@example.com", "123456");
    await vi.runAllTimersAsync();
    const result = await promise;
    vi.useRealTimers();

    expect(result).toBe(false);
  });

  // [Error] send가 예외를 throw → false
  it("[Error] Resend가 예외 throw → false", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockEmailsSend.mockRejectedValue(new Error("network error"));

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(false);
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "verification", reason: "exception", detail: "network error" }),
    );
  });

  // [Error] send가 non-Error 값(문자열)을 throw → false (String(err) 분기 커버)
  it("[Error] Resend가 non-Error 값 throw → false", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "noreply@example.com");
    mockEmailsSend.mockRejectedValue("string failure");

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(false);
  });
});
