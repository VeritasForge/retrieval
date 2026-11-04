/**
 * 로그에 남길 오류 정보. drizzle의 DrizzleQueryError message에는 쿼리 params(이메일·이름·
 * 비밀번호 해시·회원번호)가 들어가므로 message는 남기지 않고 오류 이름과 Postgres 오류 코드만 남긴다.
 */
export function errorLogFields(err: unknown): { name: string; code?: string } {
  if (!(err instanceof Error)) return { name: typeof err };
  const e = err as Error & { code?: unknown; cause?: { code?: unknown } };
  const code = e.code ?? e.cause?.code;
  return typeof code === "string" ? { name: e.name, code } : { name: e.name };
}
