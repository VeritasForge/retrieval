// 이메일 발송 실패를 단일 구조화 이벤트로 기록한다 (rl-verify F-B).
// 흩어진 자유 문자열 console.error 대신 `[email] send_failed` 단일 태그 + 구조화 객체로 통일해,
// 배포 환경의 로그 drain이 이 이벤트를 키로 잡아 집계/알림(예: 발송 실패율 임계 경보)할 수 있게 한다.
// 알림 임계·라우팅 자체는 관측 인프라(배포) 책임이며, 여기서는 관측 가능한 신호만 보장한다.

export type EmailChannel = "verification" | "already_signed";
export type EmailFailureReason = "missing_config" | "smtp_error" | "exception";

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

// 발송 오류를 로그에 남길 때 쓰는 개인정보 안전 요약. Error.message·String(err)에는
// Nodemailer/SMTP 서버가 수신자 주소를 그대로 넣을 수 있어(예: `Invalid recipient "a@b.com"`) 쓰지 않는다.
// 고정 토큰인 code·responseCode·command만 이어 붙이고(예: "EAUTH 535", "EENVELOPE"),
// 없으면 err.name, Error가 아니면 typeof를 반환한다.
export function safeErrorDetail(err: unknown): string {
  if (!(err instanceof Error)) return typeof err;
  const { code, responseCode, command } = err as Error & {
    code?: unknown;
    responseCode?: unknown;
    command?: unknown;
  };
  const parts = [code, responseCode, command].filter(
    (v): v is string | number => typeof v === "string" || typeof v === "number",
  );
  return parts.length > 0 ? parts.join(" ") : err.name;
}
