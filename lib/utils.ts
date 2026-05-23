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
