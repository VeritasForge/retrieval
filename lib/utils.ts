import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

/* v8 ignore start -- twMerge(clsx) 위임 유틸 (자체 로직·분기 없음). 실패 시 외부 패키지 버그이므로 측정 제외 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
/* v8 ignore stop */

const KST_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const KST_DISPLAY_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
});

function dateStringToKstMillis(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  // KST 자정(UTC+9) → UTC epoch ms
  return Date.UTC(y, m - 1, d, -9, 0, 0, 0);
}

function kstMillisToDateString(ms: number): string {
  return KST_FORMATTER.format(new Date(ms));
}

export function today(): string {
  return KST_FORMATTER.format(new Date());
}

/** Date 또는 ISO 문자열을 KST 기준 YYYY-MM-DD로 변환 */
export function kstDateOf(d: Date | string): string {
  return KST_FORMATTER.format(typeof d === "string" ? new Date(d) : d);
}

export function addDays(dateStr: string, days: number): string {
  const base = dateStringToKstMillis(dateStr);
  return kstMillisToDateString(base + days * 86400000);
}

export function daysBetween(from: string, to: string): number {
  const a = dateStringToKstMillis(from);
  const b = dateStringToKstMillis(to);
  return Math.round((b - a) / 86400000);
}

export function isPast(dateStr: string): boolean {
  return dateStr < today();
}

export function formatDate(dateStr: string): string {
  return KST_DISPLAY_FORMATTER.format(new Date(dateStringToKstMillis(dateStr)));
}

/**
 * YYYY-MM-DD 문자열에서 KST 기준 요일을 반환 (0=일요일, 6=토요일).
 * 서버 TZ에 영향받지 않도록 UTC 산술로 계산.
 */
export function getKstDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  // KST 정오(12:00 KST = 03:00 UTC)를 기준으로 안전하게 weekday 계산
  // (자정 부근은 UTC 환산 시 날짜 경계 모호함 회피)
  const kstNoonUtc = new Date(Date.UTC(y, m - 1, d, 3, 0, 0, 0));
  return kstNoonUtc.getUTCDay();
}

// ===== Task 0.2: email normalization (storage vs key) =====

/** Storage form: trim + lowercase. Preserves dots/plus for display. */
export function normalizeForStorageUse(raw: string): string {
  return raw.trim().toLowerCase();
}

// v10 F-019: module-level cache to avoid re-parsing GMAIL_CLASS_DOMAINS env on every call.
let _gmailClassCache: Set<string> | null = null;

/** Test helper — resets the gmail-class-domains cache. */
export function _resetGmailClassCache(): void {
  _gmailClassCache = null;
}

function gmailClassDomains(): Set<string> {
  if (_gmailClassCache) return _gmailClassCache;
  const env = process.env.GMAIL_CLASS_DOMAINS ?? "gmail.com,googlemail.com";
  _gmailClassCache = new Set(
    env
      .split(",")
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
  );
  return _gmailClassCache;
}

/**
 * Key form for uniqueness: gmail-class domains strip dots + plus-tags.
 * Non-gmail domains are returned in storage form as-is.
 */
export function normalizeForKeyUse(raw: string): string {
  const storage = normalizeForStorageUse(raw);
  const [local, domain] = storage.split("@");
  if (!local || !domain) return storage;
  if (!gmailClassDomains().has(domain)) return storage;
  const stripped = local.split("+")[0].replace(/\./g, "");
  return `${stripped}@${domain}`;
}

// ===== Task 0.3: enforceMinLatency =====

/**
 * Ensures at least `floorMs + random(0..jitterMs)` has elapsed since `startMs`.
 * Used by auth endpoints to flatten timing side-channels.
 */
export async function enforceMinLatency(
  startMs: number,
  floorMs: number = Number(process.env.RATE_LIMIT_TIMING_FLOOR_MS ?? 800),
  jitterMs: number = 200,
): Promise<void> {
  const elapsed = Date.now() - startMs;
  const jitter = Math.floor(Math.random() * (jitterMs + 1));
  const target = floorMs + jitter;
  if (elapsed < target) {
    await new Promise((r) => setTimeout(r, target - elapsed));
  }
}

// ===== Task 0.4: assertSameOriginJsonRequest (v9 P1-5) =====

export class SameOriginGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SameOriginGuardError";
  }
}

// v9 P1-5: APP_HOSTS env (comma-separated) is the source of truth — Host header is proxy-fragile.
let _appHostsCache: Set<string> | null = null;

/** Test helper — resets the APP_HOSTS allow-list cache. */
export function _resetAppHostsCache(): void {
  _appHostsCache = null;
}

function appHosts(): Set<string> {
  if (_appHostsCache) return _appHostsCache;
  const env = process.env.APP_HOSTS ?? "localhost:3000";
  _appHostsCache = new Set(
    env
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  return _appHostsCache;
}

function safeUrl(s: string): URL | null {
  try {
    return new URL(s);
  } catch {
    return null;
  }
}

/**
 * Throws SameOriginGuardError if the request is not a same-origin JSON POST.
 * - Validates Content-Type as application/json (charset param allowed).
 * - Validates Origin header against APP_HOSTS allow-list.
 * - Falls back to Referer when Origin is absent.
 */
export function assertSameOriginJsonRequest(req: { headers: Headers }): void {
  const ct = req.headers.get("content-type") ?? "";
  if (!/^application\/json(\s*;.*)?$/i.test(ct)) {
    throw new SameOriginGuardError("invalid content-type");
  }
  const allow = appHosts();
  const origin = req.headers.get("origin");
  if (origin) {
    const url = safeUrl(origin);
    if (!url || !allow.has(url.host)) {
      throw new SameOriginGuardError("origin mismatch");
    }
    return;
  }
  const referer = req.headers.get("referer");
  if (referer) {
    const url = safeUrl(referer);
    if (!url || !allow.has(url.host)) {
      throw new SameOriginGuardError("referer mismatch");
    }
    return;
  }
  throw new SameOriginGuardError("missing origin and referer");
}
