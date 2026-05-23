const STOP_LIST = new Set([
  "questions",
  "pull",
  "issues",
  "blob",
  "tree",
  "commit",
  "commits",
  "wiki",
  "edit",
  "details",
  "index",
  "home",
  "main",
  "master",
  "latest",
  "v1",
  "v2",
  "v3",
]);

const EXTENSION_RE = /\.(html?|php|aspx|jsp)$/i;
const TOKEN_SPLIT_RE = /[-_\s.]+/;
const NUMERIC_RE = /^\d+$/;

function stripExtension(segment: string): string {
  return segment.replace(EXTENSION_RE, "");
}

function isNoise(segment: string): boolean {
  if (segment === "") return true;
  if (NUMERIC_RE.test(segment)) return true;
  if (STOP_LIST.has(segment.toLowerCase())) return true;
  return false;
}

function titleCaseToken(token: string): string {
  /* v8 ignore next -- 도달불가 방어 가드: 호출부에서 length>0 토큰만 filter 후 전달 */
  if (token.length === 0) return token;
  return token[0].toUpperCase() + token.slice(1).toLowerCase();
}

export function getUrlHint(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  const rawSegments = url.pathname.split("/").filter((s) => s.length > 0);
  if (rawSegments.length === 0) return null;

  let segments: string[];
  try {
    segments = rawSegments.map((s) => stripExtension(decodeURIComponent(s)));
  } catch {
    return null;
  }

  while (segments.length > 0 && isNoise(segments[segments.length - 1])) {
    segments.pop();
  }

  if (segments.length === 0) return null;

  const last = segments[segments.length - 1];
  const tokens = last.split(TOKEN_SPLIT_RE).filter((t) => t.length > 0);
  if (tokens.length === 0) return null;

  return tokens.map(titleCaseToken).join(" ");
}
