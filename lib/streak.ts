import { addDays } from "./utils";

/**
 * 오늘부터 역순으로 연속 완료일을 계산한다.
 *
 * 호출 측에서 완료된 날짜를 한 번의 SQL 쿼리로 미리 가져온 뒤
 * Set으로 전달하면 O(streak) 시간에 계산 가능.
 *
 * @param completedDates 완료된 날짜 Set (YYYY-MM-DD)
 * @param todayStr 오늘 날짜 (YYYY-MM-DD, KST 기준)
 */
export function calculateCurrentStreak(
  completedDates: Set<string>,
  todayStr: string
): number {
  let streak = 0;
  let cursor = todayStr;
  while (completedDates.has(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/**
 * DB 조회 결과(rows)에서 YYYY-MM-DD 문자열만 추출하여 Set으로 반환.
 * null/undefined/빈 문자열은 방어적으로 필터링.
 */
export function buildCompletedDateSet(
  rows: { date: string | null | undefined }[]
): Set<string> {
  return new Set(
    rows
      .map((r) => r.date)
      .filter((d): d is string => typeof d === "string" && d.length > 0)
  );
}
