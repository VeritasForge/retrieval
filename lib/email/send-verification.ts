import { logEmailFailure } from "./log";
import { sendMail } from "./transport";

export async function sendVerificationEmail(to: string, code: string): Promise<boolean> {
  try {
    const result = await sendMail({
      to,
      subject: "[Retrieval] 가입 인증 코드",
      text: `인증 코드: ${code}\n\n이 코드는 10분 동안 유효합니다.`,
    });
    if (!result.ok) {
      logEmailFailure("verification", result.reason, result.detail);
      return false;
    }
    return true;
  } catch (err) {
    logEmailFailure("verification", "exception", err instanceof Error ? err.message : String(err));
    return false;
  }
}
