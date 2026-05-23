// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@/test/render";
import { DashboardSummary } from "./dashboard-summary";

// 순수 프레젠테이션 + rate 계산 분기. [Error] 자연 부재 (외부 IO 없음).
describe("DashboardSummary", () => {
  // [Happy] totalToday>0 — 완료/전체 + streak 렌더
  it("[Happy] 진행 수치 + streak 렌더", () => {
    render(<DashboardSummary totalToday={4} completedToday={2} streak={7} />);
    expect(screen.getByText("오늘 복습")).toBeTruthy();
    expect(screen.getByText("2 / 4")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("일 연속")).toBeTruthy();
  });

  // [Boundary] totalToday=0 → rate 0 (division-by-zero 가드, 0/0 표시)
  it("[Boundary] totalToday=0 → 0/0 표시 (0 나눗셈 가드)", () => {
    render(<DashboardSummary totalToday={0} completedToday={0} streak={0} />);
    expect(screen.getByText("0 / 0")).toBeTruthy();
    // streak 0
    expect(screen.getByText("0")).toBeTruthy();
  });

  // [Boundary] 전부 완료 → completed===total
  it("[Boundary] 전부 완료 — completed/total 동일 표시", () => {
    render(<DashboardSummary totalToday={3} completedToday={3} streak={1} />);
    expect(screen.getByText("3 / 3")).toBeTruthy();
  });
});
