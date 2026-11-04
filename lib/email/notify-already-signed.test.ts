// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// vi.hoisted로 팩토리/mock 내부에서 안전하게 참조
const { mockSendMail, mockCheckDailyLimitForNotify } = vi.hoisted(() => ({
  mockSendMail: vi.fn(),
  mockCheckDailyLimitForNotify: vi.fn(),
}));

vi.mock("@/lib/email/transport", () => ({
  sendMail: mockSendMail,
}));

vi.mock("@/lib/rate-limit", () => ({
  checkDailyLimitForNotify: mockCheckDailyLimitForNotify,
}));

import { notifyAlreadySigned } from "./notify-already-signed";

describe("notifyAlreadySigned", () => {
  let errSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    mockSendMail.mockReset();
    mockCheckDailyLimitForNotify.mockReset();
    errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    errSpy.mockRestore();
    warnSpy.mockRestore();
  });

  // [Happy] dedupe 통과 → 발송 호출
  it("[Happy] dedupe 통과(ok:true) → 발송 호출", async () => {
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockSendMail.mockResolvedValue({ ok: true });

    await notifyAlreadySigned("user@example.com", "user-key");

    expect(mockSendMail).toHaveBeenCalledOnce();
    expect(mockSendMail).toHaveBeenCalledWith({
      to: "user@example.com",
      subject: "[Retrieval] 이미 가입된 계정 안내",
      text: expect.stringContaining("이미 Retrieval에 가입"),
    });
  });

  // [Boundary] dedupe 차단(ok:false) → 발송 미호출
  it("[Boundary] dedupe 차단(ok:false) → 발송 미호출", async () => {
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: false });

    await notifyAlreadySigned("user@example.com", "user-key");

    expect(mockSendMail).not.toHaveBeenCalled();
  });

  // [Boundary] 발송 설정 미설정 → checkDailyLimit 이후 silent return (예외 없음)
  it("[Boundary] 발송 설정 미설정(missing_config) → 예외 없이 return", async () => {
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockSendMail.mockResolvedValue({ ok: false, reason: "missing_config" });

    await expect(notifyAlreadySigned("user@example.com", "user-key")).resolves.toBeUndefined();
    // 안내 메일 미설정은 의도적 skip → 구조화 warn (실패 아님)
    expect(warnSpy).toHaveBeenCalledWith(
      "[email] send_skipped",
      expect.objectContaining({ channel: "already_signed", reason: "missing_config" }),
    );
    expect(errSpy).not.toHaveBeenCalled();
  });

  // [Error] SMTP 오류 반환 → silent (예외 throw 없음, void 반환)
  it("[Error] SMTP 오류 반환(smtp_error) → silent (예외 없음)", async () => {
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockSendMail.mockResolvedValue({ ok: false, reason: "smtp_error", detail: "Rate limited" });

    await expect(notifyAlreadySigned("user@example.com", "user-key")).resolves.toBeUndefined();
    // 구조화 실패 로그 계약 (rl-verify F-B)
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "already_signed", reason: "smtp_error", detail: "Rate limited" }),
    );
  });

  // [Error] timeout — 타임아웃은 transport(connection/greeting/socket 5초)가 smtp_error로 돌려준다 → silent
  it("[Error] timeout (smtp_error로 반환) → silent", async () => {
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockSendMail.mockResolvedValue({ ok: false, reason: "smtp_error", detail: "Connection timeout" });

    await expect(notifyAlreadySigned("user@example.com", "user-key")).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "already_signed", reason: "smtp_error" }),
    );
  });

  // [Error] transport가 예외 throw → silent (예외 전파 없음)
  it("[Error] transport 예외 throw → silent (예외 전파 없음)", async () => {
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockSendMail.mockRejectedValue(new Error("connection refused"));

    await expect(notifyAlreadySigned("user@example.com", "user-key")).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "already_signed", reason: "exception", detail: "connection refused" }),
    );
  });

  // [Error] transport가 non-Error 값(문자열) throw → silent (String(err) 분기 커버)
  it("[Error] transport non-Error 값 throw → silent", async () => {
    mockCheckDailyLimitForNotify.mockResolvedValue({ ok: true });
    mockSendMail.mockRejectedValue("string failure");

    await expect(notifyAlreadySigned("user@example.com", "user-key")).resolves.toBeUndefined();
  });
});
