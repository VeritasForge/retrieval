// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

// nodemailer mock: vi.hoisted로 팩토리 내부에서 안전하게 참조
const { mockCreateTransport, mockSendMail } = vi.hoisted(() => ({
  mockCreateTransport: vi.fn(),
  mockSendMail: vi.fn(),
}));

vi.mock("nodemailer", () => ({
  createTransport: mockCreateTransport,
}));

import { sendMail } from "./transport";

const MSG = { to: "user@example.com", subject: "제목", text: "본문" };

describe("sendMail", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    mockCreateTransport.mockReset();
    mockSendMail.mockReset();
    mockCreateTransport.mockReturnValue({ sendMail: mockSendMail });
  });

  // [Happy] 성공 → ok:true + Gmail SMTP 고정 설정 + from = GMAIL_USER
  it("[Happy] 정상 발송 → { ok: true }, Gmail SMTP 설정·from 검증", async () => {
    vi.stubEnv("GMAIL_USER", "sender@gmail.com");
    vi.stubEnv("GMAIL_APP_PASSWORD", "app-password");
    mockSendMail.mockResolvedValue({ messageId: "m-1" });

    const result = await sendMail(MSG);

    expect(result).toEqual({ ok: true });
    expect(mockCreateTransport).toHaveBeenCalledOnce();
    expect(mockCreateTransport.mock.calls[0][0]).toMatchObject({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 5000,
      auth: { user: "sender@gmail.com", pass: "app-password" },
    });
    expect(mockSendMail).toHaveBeenCalledWith({
      from: "sender@gmail.com",
      to: "user@example.com",
      subject: "제목",
      text: "본문",
    });
  });

  // [Error] GMAIL_USER 없음 → missing_config, createTransport 미호출
  it("[Error] GMAIL_USER 없음 → missing_config (createTransport 미호출)", async () => {
    vi.stubEnv("GMAIL_USER", "");
    vi.stubEnv("GMAIL_APP_PASSWORD", "app-password");

    const result = await sendMail(MSG);

    expect(result).toEqual({ ok: false, reason: "missing_config" });
    expect(mockCreateTransport).not.toHaveBeenCalled();
  });

  // [Error] GMAIL_APP_PASSWORD 없음 → missing_config, createTransport 미호출
  it("[Error] GMAIL_APP_PASSWORD 없음 → missing_config (createTransport 미호출)", async () => {
    vi.stubEnv("GMAIL_USER", "sender@gmail.com");
    vi.stubEnv("GMAIL_APP_PASSWORD", "");

    const result = await sendMail(MSG);

    expect(result).toEqual({ ok: false, reason: "missing_config" });
    expect(mockCreateTransport).not.toHaveBeenCalled();
  });

  // [Error] sendMail이 Error로 reject → smtp_error + detail = 메시지
  it("[Error] sendMail이 Error reject → smtp_error + detail", async () => {
    vi.stubEnv("GMAIL_USER", "sender@gmail.com");
    vi.stubEnv("GMAIL_APP_PASSWORD", "app-password");
    mockSendMail.mockRejectedValue(new Error("Invalid login"));

    const result = await sendMail(MSG);

    expect(result).toEqual({ ok: false, reason: "smtp_error", detail: "Invalid login" });
  });

  // [Error] sendMail이 non-Error(문자열)로 reject → detail 문자열 (String(err) 분기)
  it("[Error] sendMail이 문자열 reject → detail 문자열", async () => {
    vi.stubEnv("GMAIL_USER", "sender@gmail.com");
    vi.stubEnv("GMAIL_APP_PASSWORD", "app-password");
    mockSendMail.mockRejectedValue("string failure");

    const result = await sendMail(MSG);

    expect(result).toEqual({ ok: false, reason: "smtp_error", detail: "string failure" });
  });
});
