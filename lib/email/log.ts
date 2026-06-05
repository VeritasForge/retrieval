// 이메일 발송 실패를 단일 구조화 이벤트로 기록한다 (rl-verify F-B).
// 흩어진 자유 문자열 console.error 대신 `[email] send_failed` 단일 태그 + 구조화 객체로 통일해,
// 배포 환경의 로그 drain이 이 이벤트를 키로 잡아 집계/알림(예: 발송 실패율 임계 경보)할 수 있게 한다.
// 알림 임계·라우팅 자체는 관측 인프라(배포) 책임이며, 여기서는 관측 가능한 신호만 보장한다.

export type EmailChannel = "verification" | "already_signed";
export type EmailFailureReason = "missing_config" | "resend_error" | "exception";

export function logEmailFailure(
  channel: EmailChannel,
  reason: EmailFailureReason,
  detail?: unknown,
): void {
  console.error("[email] send_failed", {
    channel,
    reason,
    detail,
    ts: new Date().toISOString(),
  });
}
