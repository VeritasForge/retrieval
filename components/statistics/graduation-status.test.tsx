// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@/test/render";
import { GraduationStatus } from "./graduation-status";

// 순수 프레젠테이션 컴포넌트 — 외부 호출/IO 없음.
// [Error] 카테고리는 자연 부재 (받은 number prop을 그대로 렌더만 함).
describe("GraduationStatus", () => {
  // [Happy]
  it("[Happy] count 값을 '개' 단위로 렌더", () => {
    render(<GraduationStatus count={12} />);
    expect(screen.getByText("졸업 현황")).toBeTruthy();
    expect(screen.getByText("12개")).toBeTruthy();
    expect(screen.getByText("마스터한 태스크")).toBeTruthy();
  });

  // [Boundary] 0건
  it("[Boundary] count=0 → '0개' 렌더", () => {
    render(<GraduationStatus count={0} />);
    expect(screen.getByText("0개")).toBeTruthy();
  });
});
