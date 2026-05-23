/**
 * 통계 화면의 "사용 가능 연도" 목록을 만든다.
 *
 * 가장 오래된 완료 리뷰의 날짜(firstCompletedDate)부터 현재 연도(currentYear)까지를
 * 내림차순으로 나열한다. 완료 기록이 없으면(=firstCompletedDate가 null/undefined/빈
 * 문자열) 현재 연도 한 개만 반환한다.
 *
 * statistics route(app/api/statistics/route.ts)에서 추출한 순수 함수 — SQL 결과 가공
 * 로직만 분리해 단위 테스트하고, route는 이 함수를 호출한다(동작 보존).
 *
 * @param firstCompletedDate 가장 오래된 완료 날짜 (YYYY-MM-DD) 또는 없음
 * @param currentYear 현재 연도 (예: 2026)
 * @returns currentYear부터 firstYear까지 내림차순 연도 배열
 */
export function buildAvailableYears(
  firstCompletedDate: string | null | undefined,
  currentYear: number
): number[] {
  const firstYear = firstCompletedDate
    ? parseInt(firstCompletedDate.slice(0, 4), 10)
    : currentYear;

  const years: number[] = [];
  for (let y = currentYear; y >= firstYear; y--) {
    years.push(y);
  }
  return years;
}
