// 계정 관리 CLI 코어 가드 (테스트 대상, lib/admin/).
// db 연결/value import 없이 순수 검사만 수행 — assertSafeTarget은 glue 최상단에서
// `@/db` import(즉시 연결) 前에 호출되어야 한다 (spec §6-2).

// 회원가입 pending-signups와 동일한 bcrypt cost.
export const BCRYPT_COST = 12;

// signupSchema(z.string().min(8))와 동일한 비밀번호 최소 길이 정책.
const MIN_PASSWORD_LENGTH = 8;

export function validateNewPassword(pw: string): { ok: boolean; error?: string } {
  if (pw.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: `비밀번호는 최소 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다` };
  }
  return { ok: true };
}

// prod DB 보호 allow-list (default-closed). deny-list(prod 패턴 매칭)는 신규 prod 호스트를
// 놓치므로 금지 — lib/utils.ts appHosts 패턴 차용. 일회성 CLI라 캐시는 생략.
function safeDbHosts(): Set<string> {
  const env = process.env.ADMIN_SAFE_DB_HOSTS ?? "localhost,127.0.0.1";
  return new Set(
    env
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * 쓰기 대상 DB가 안전한지(=prod가 아닌지) URL 문자열만으로 검사한다 (연결 없음).
 * - `--force`: 두 가드를 우회 (glue가 경고 + DB명 타이핑 재확인을 별도 수행).
 * - 1차: NODE_ENV=production 차단.
 * - 2차: DATABASE_URL host가 allow-list(default-closed)에 없으면 차단.
 */
export function assertSafeTarget(opts: {
  url: string;
  nodeEnv: string | undefined;
  force: boolean;
}): void {
  const { url, nodeEnv, force } = opts;
  if (force) return;

  if (nodeEnv === "production") {
    throw new Error("NODE_ENV=production — admin 쓰기를 거부합니다 (의도적이면 --force).");
  }

  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    throw new Error("DATABASE_URL을 파싱할 수 없습니다 — admin 쓰기를 거부합니다 (--force로 우회).");
  }

  if (!safeDbHosts().has(host)) {
    throw new Error(
      `DB host '${host}'가 admin safe allow-list에 없습니다 — 거부합니다 (--force로 우회하거나 ADMIN_SAFE_DB_HOSTS로 허용).`,
    );
  }
}

/**
 * DATABASE_URL에서 DB 이름(URL path)을 추출한다. 파싱 불가/path 없음이면 "" 반환.
 * --force 재확인이 빈 DB명에서 빈 입력으로 통과되지 않도록(fail-closed) glue가 이 값으로 판단한다.
 */
export function dbNameFromUrl(url: string): string {
  try {
    return new URL(url).pathname.replace(/^\//, "");
  } catch {
    return "";
  }
}
