import { describe, it, expect } from "vitest";
import { calculateCurrentStreak, buildCompletedDateSet } from "./streak";

describe("calculateCurrentStreak", () => {
  // [Happy] 정상 흐름 — 오늘부터 연속 5일 완료
  it("returns streak length when consecutive days are completed", () => {
    const dates = new Set([
      "2026-05-22",
      "2026-05-21",
      "2026-05-20",
      "2026-05-19",
      "2026-05-18",
    ]);
    expect(calculateCurrentStreak(dates, "2026-05-22")).toBe(5);
  });

  // [Boundary] 완료 0개 (빈 Set)
  it("returns 0 when there are no completed dates", () => {
    expect(calculateCurrentStreak(new Set(), "2026-05-22")).toBe(0);
  });

  // [Boundary] 오늘만 완료
  it("returns 1 when only today is completed", () => {
    expect(calculateCurrentStreak(new Set(["2026-05-22"]), "2026-05-22")).toBe(1);
  });

  // [Boundary] 오늘 미완료 → streak 0 (어제까지 연속이어도)
  it("returns 0 when today is not completed even if previous days were", () => {
    const dates = new Set(["2026-05-21", "2026-05-20", "2026-05-19"]);
    expect(calculateCurrentStreak(dates, "2026-05-22")).toBe(0);
  });

  // [Boundary] 중간 누락 — today부터 연속된 부분만 카운트
  it("counts only the consecutive run starting from today", () => {
    const dates = new Set([
      "2026-05-22",
      "2026-05-21",
      // 2026-05-20 누락
      "2026-05-19",
      "2026-05-18",
    ]);
    expect(calculateCurrentStreak(dates, "2026-05-22")).toBe(2);
  });

  // [Boundary] KST 월 경계 — addDays 연동 확인
  it("handles month boundary correctly via addDays (KST)", () => {
    const dates = new Set([
      "2026-06-01",
      "2026-05-31",
      "2026-05-30",
    ]);
    expect(calculateCurrentStreak(dates, "2026-06-01")).toBe(3);
  });

  // [Error] — pure function이며 외부 IO 부재. 내부에서 사용하는 addDays는 utils의 검증된 함수.
  // 입력 형식 위반은 호출 측 책임 (API 라우트에서 DB가 YYYY-MM-DD 문자열을 보장).
  // CLAUDE.md TDD 규칙의 "외부 호출/IO 부재로 예외 케이스 없음" 예외 적용.
});

describe("buildCompletedDateSet", () => {
  // [Happy]
  it("converts DB rows to Set of date strings", () => {
    const rows = [{ date: "2026-05-22" }, { date: "2026-05-21" }];
    expect(buildCompletedDateSet(rows)).toEqual(
      new Set(["2026-05-22", "2026-05-21"])
    );
  });

  // [Boundary] empty input
  it("returns empty Set for empty rows", () => {
    expect(buildCompletedDateSet([])).toEqual(new Set());
  });

  // [Boundary] duplicate dates dedup naturally
  it("dedups duplicate dates via Set semantics", () => {
    const rows = [{ date: "2026-05-22" }, { date: "2026-05-22" }];
    expect(buildCompletedDateSet(rows)).toEqual(new Set(["2026-05-22"]));
  });

  // [Error] null/empty defensive filter
  it("filters out null, undefined, and empty string defensively", () => {
    const rows = [
      { date: "2026-05-22" },
      { date: null },
      { date: undefined },
      { date: "" },
    ];
    expect(buildCompletedDateSet(rows)).toEqual(new Set(["2026-05-22"]));
  });
});
