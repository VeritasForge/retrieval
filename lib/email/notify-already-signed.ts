import { checkDailyLimitForNotify } from "@/lib/rate-limit";
import { logEmailFailure } from "./log";
import { sendMail } from "./transport";

/**
 * 이미 가입된 이메일로 회원가입을 시도한 경우 안내 메일을 보낸다 (enumeration 방지).
 *
 * @param toEmailStorage 발송 대상 주소 (storage form — 실제 메일이 전송되는 주소)
 * @param toKey          dedupe 식별 키 (key form — Gmail-class strip된 정규화 키)
 *
 * 네이밍은 spec 용어를 따른다.
 */
export async function notifyAlreadySigned(toEmailStorage: string, toKey: string): Promise<void> {
  // 1) dedupe 게이트: 24시간 내 1통 제한
  const { ok } = await checkDailyLimitForNotify(toKey);
  if (!ok) return;

  // 2) 발송 (실패 시 silent)
  try {
    const result = await sendMail({
      to: toEmailStorage,
      subject: "[Retrieval] 이미 가입된 계정 안내",
      text: `이 이메일 주소는 이미 Retrieval에 가입되어 있습니다.\n\n본인이 가입을 시도하지 않으셨다면 이 메일을 무시하세요.`,
    });
    if (result.ok) return;
    if (result.reason === "missing_config") {
      // 안내 메일은 best-effort — 미설정은 실패가 아닌 의도적 skip(구조화 warn).
      console.warn("[email] send_skipped", {
        channel: "already_signed",
        reason: "missing_config",
        ts: new Date().toISOString(),
      });
      return;
    }
    logEmailFailure("already_signed", result.reason, result.detail);
  } catch (err) {
    logEmailFailure("already_signed", "exception", err instanceof Error ? err.message : String(err));
  }
}
