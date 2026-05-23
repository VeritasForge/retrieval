import { describe, it, expect } from "vitest";
import { buildAvailableYears } from "./available-years";

describe("buildAvailableYears", () => {
  // [Happy] 가장 오래된 완료가 과거 연도 → currentYear..firstYear 내림차순
  it("[Happy] 과거 완료일 → 내림차순 연도 목록", () => {
    expect(buildAvailableYears("2023-06-15", 2026)).toEqual([
      2026, 2025, 2024, 2023,
    ]);
  });

  // [Happy] 완료일이 올해 → 올해 1개
  it("[Happy] 올해 완료일 → [currentYear]", () => {
    expect(buildAvailableYears("2026-01-01", 2026)).toEqual([2026]);
  });

  // [Boundary] null → 완료 기록 없음 → [currentYear]
  it("[Boundary] null → [currentYear]", () => {
    expect(buildAvailableYears(null, 2026)).toEqual([2026]);
  });

  // [Boundary] undefined → [currentYear]
  it("[Boundary] undefined → [currentYear]", () => {
    expect(buildAvailableYears(undefined, 2026)).toEqual([2026]);
  });

  // [Boundary] 빈 문자열(falsy) → [currentYear]
  it("[Boundary] 빈 문자열 → [currentYear]", () => {
    expect(buildAvailableYears("", 2026)).toEqual([2026]);
  });

  // [Boundary] firstYear가 currentYear보다 미래(데이터 이상) → 빈 배열
  // (루프 조건 y >= firstYear가 처음부터 거짓 → push 없음)
  it("[Boundary] firstYear > currentYear → []", () => {
    expect(buildAvailableYears("2030-01-01", 2026)).toEqual([]);
  });

  // [Boundary] firstYear == currentYear 경계 (단일 연도)
  it("[Boundary] firstYear == currentYear → 단일 연도", () => {
    expect(buildAvailableYears("2024-12-31", 2024)).toEqual([2024]);
  });
});
