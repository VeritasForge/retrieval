// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@/test/render";
import { DashboardSummary } from "./dashboard-summary";

// 순수 프레젠테이션 + rate 계산 분기. [Error] 자연 부재 (외부 IO 없음).
describe("DashboardSummary", () => {
  // [Happy] totalToday>0 — 완료/전체 + streak 렌더 + rate가 Progress value로 전달
  it("[Happy] 진행 수치 + streak 렌더 + rate=50 Progress 전달", () => {
    render(<DashboardSummary totalToday={4} completedToday={2} streak={7} />);
    expect(screen.getByText("오늘 복습")).toBeTruthy();
    expect(screen.getByText("2 / 4")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("일 연속")).toBeTruthy();
    // rate = Math.round((2/4)*100) = 50 → Progress value (base-ui는 aria-valuenow로 노출)
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
  });

  // [Boundary] totalToday=0 → rate 0 (division-by-zero 가드, 0/0 표시)
  it("[Boundary] totalToday=0 → 0/0 표시 + rate=0 (0 나눗셈 가드)", () => {
    render(<DashboardSummary totalToday={0} completedToday={0} streak={0} />);
    expect(screen.getByText("0 / 0")).toBeTruthy();
    // streak 0
    expect(screen.getByText("0")).toBeTruthy();
    // totalToday>0 false 분기 → rate=0
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
  });

  // [Boundary] 전부 완료 → completed===total → rate=100
  it("[Boundary] 전부 완료 — completed/total 동일 표시 + rate=100", () => {
    render(<DashboardSummary totalToday={3} completedToday={3} streak={1} />);
    expect(screen.getByText("3 / 3")).toBeTruthy();
    // rate = Math.round((3/3)*100) = 100
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
  });
});
