import { createTransport } from "nodemailer";

// Gmail SMTP(Nodemailer) 발송 어댑터. 호출 측(send-verification, notify-already-signed)은
// 이 함수의 결과만 보고 로그/반환값을 정한다.
// 연결·인사·소켓 타임아웃을 각각 5초로 제한해 SMTP 서버가 응답하지 않아도 요청이 매달리지 않게 한다.
const SMTP_TIMEOUT_MS = 5_000;

export type SendResult =
  | { ok: true }
  | { ok: false; reason: "missing_config" | "smtp_error"; detail?: string };

export async function sendMail(msg: {
  to: string;
  subject: string;
  text: string;
}): Promise<SendResult> {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) {
    return { ok: false, reason: "missing_config" };
  }
  try {
    const transporter = createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      connectionTimeout: SMTP_TIMEOUT_MS,
      greetingTimeout: SMTP_TIMEOUT_MS,
      socketTimeout: SMTP_TIMEOUT_MS,
      auth: { user, pass },
    });
    await transporter.sendMail({ from: user, ...msg });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: "smtp_error",
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}
