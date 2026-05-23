// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@/test/render";
import { CompletionRate } from "./completion-rate";

// 순수 프레젠테이션 + rate 계산 분기.
// [Error] 카테고리는 자연 부재 (외부 호출/IO 없음, props만 계산).
describe("CompletionRate", () => {
  // [Happy] total>0 → 비율 계산
  it("[Happy] total>0이면 완료율을 % 로 계산해 렌더", () => {
    render(<CompletionRate total={4} completed={1} />);
    expect(screen.getByText("이번 주 완료율")).toBeTruthy();
    expect(screen.getByText("25%")).toBeTruthy();
    expect(screen.getByText("1 / 4건")).toBeTruthy();
  });

  it("[Happy] 반올림 — 1/3 → 33%", () => {
    render(<CompletionRate total={3} completed={1} />);
    expect(screen.getByText("33%")).toBeTruthy();
  });

  // [Boundary] total=0 → 0% (0 나눗셈 가드)
  it("[Boundary] total=0이면 0% (division-by-zero 가드)", () => {
    render(<CompletionRate total={0} completed={0} />);
    expect(screen.getByText("0%")).toBeTruthy();
    expect(screen.getByText("0 / 0건")).toBeTruthy();
  });

  // [Boundary] 100% 도달
  it("[Boundary] completed===total → 100%", () => {
    render(<CompletionRate total={5} completed={5} />);
    expect(screen.getByText("100%")).toBeTruthy();
  });
});
