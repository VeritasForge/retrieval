// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// 발송 transport mock: vi.hoisted로 팩토리 내부에서 안전하게 참조
const { mockSendMail } = vi.hoisted(() => ({
  mockSendMail: vi.fn(),
}));

vi.mock("@/lib/email/transport", () => ({
  sendMail: mockSendMail,
}));

import { sendVerificationEmail } from "./send-verification";

describe("sendVerificationEmail", () => {
  let errSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    mockSendMail.mockReset();
    errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    errSpy.mockRestore();
  });

  // [Happy] 정상 발송 → true (+ 페이로드 검증: to/subject/text)
  it("[Happy] 정상 발송 → true", async () => {
    mockSendMail.mockResolvedValue({ ok: true });

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(true);
    expect(mockSendMail).toHaveBeenCalledWith({
      to: "user@example.com",
      subject: "[Retrieval] 가입 인증 코드",
      text: expect.stringContaining("123456"),
    });
  });

  // [Boundary] 발송 설정 부재(GMAIL_USER/GMAIL_APP_PASSWORD) → false
  it("[Boundary] 발송 설정 미설정(missing_config) → false", async () => {
    mockSendMail.mockResolvedValue({ ok: false, reason: "missing_config" });

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(false);
    // 구조화 실패 로그 계약 (rl-verify F-B)
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "verification", reason: "missing_config" }),
    );
  });

  // [Error] SMTP가 실패를 반환 → false
  it("[Error] SMTP 오류 반환(smtp_error) → false", async () => {
    mockSendMail.mockResolvedValue({ ok: false, reason: "smtp_error", detail: "Invalid login" });

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(false);
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "verification", reason: "smtp_error", detail: "Invalid login" }),
    );
  });

  // [Error] timeout — 타임아웃은 transport(connection/greeting/socket 5초)가 smtp_error로 돌려준다 → false
  it("[Error] timeout (smtp_error로 반환) → false", async () => {
    mockSendMail.mockResolvedValue({ ok: false, reason: "smtp_error", detail: "Connection timeout" });

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(false);
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "verification", reason: "smtp_error", detail: "Connection timeout" }),
    );
  });

  // [Error] transport가 예외를 throw → false
  it("[Error] transport가 예외 throw → false", async () => {
    mockSendMail.mockRejectedValue(new Error("network error"));

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(false);
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "verification", reason: "exception", detail: "network error" }),
    );
  });

  // [Error] transport가 non-Error 값(문자열)을 throw → false (String(err) 분기 커버)
  it("[Error] transport가 non-Error 값 throw → false", async () => {
    mockSendMail.mockRejectedValue("string failure");

    const result = await sendVerificationEmail("user@example.com", "123456");
    expect(result).toBe(false);
  });
});
