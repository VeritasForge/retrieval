// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@/test/render";
import { StreakCard } from "./streak-card";

// 순수 프레젠테이션 컴포넌트 — 외부 호출/IO 없음.
// [Error] 카테고리는 자연 부재 (받은 number prop을 그대로 렌더만 함).
describe("StreakCard", () => {
  // [Happy]
  it("[Happy] current 값을 '일' 단위로 렌더", () => {
    render(<StreakCard current={7} />);
    expect(screen.getByText("스트릭")).toBeTruthy();
    expect(screen.getByText("7일")).toBeTruthy();
    expect(screen.getByText("연속 복습")).toBeTruthy();
  });

  // [Boundary] 0건
  it("[Boundary] current=0 → '0일' 렌더", () => {
    render(<StreakCard current={0} />);
    expect(screen.getByText("0일")).toBeTruthy();
  });

  // [Boundary] 큰 수
  it("[Boundary] 큰 current 값도 그대로 렌더", () => {
    render(<StreakCard current={365} />);
    expect(screen.getByText("365일")).toBeTruthy();
  });
});
