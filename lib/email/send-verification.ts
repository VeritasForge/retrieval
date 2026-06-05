import { Resend } from "resend";
import { logEmailFailure } from "./log";

const RESEND_TIMEOUT_MS = 5_000;

export async function sendVerificationEmail(to: string, code: string): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!apiKey || !from) {
    logEmailFailure("verification", "missing_config");
    return false;
  }
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    const resend = new Resend(apiKey);
    const sendPromise = resend.emails.send({
      from,
      to,
      subject: "[Retrieval] 가입 인증 코드",
      text: `인증 코드: ${code}\n\n이 코드는 10분 동안 유효합니다.`,
    });
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new Error("resend timeout")), RESEND_TIMEOUT_MS);
    });
    const { error } = await Promise.race([sendPromise, timeoutPromise]);
    if (error) {
      logEmailFailure("verification", "resend_error", error);
      return false;
    }
    return true;
  } catch (err) {
    logEmailFailure("verification", "exception", err instanceof Error ? err.message : String(err));
    return false;
  } finally {
    clearTimeout(timeoutHandle);
  }
}
