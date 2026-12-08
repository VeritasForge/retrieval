// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

// BaseBarChart는 mock — 전달된 data/colorAccessor/tooltipFormatter를 노출해
// CategoryPerformance의 데이터 변환 로직(완료율 계산, colorHex→# 변환)을 검증한다.
const { capturedProps } = vi.hoisted(() => ({
  capturedProps: { current: null as Record<string, unknown> | null },
}));

vi.mock("./base-bar-chart", () => ({
  BaseBarChart: (props: Record<string, unknown>) => {
    capturedProps.current = props;
    const data = props.data as Array<{ label: string; value: number; colorHex: string }>;
    const colorAccessor = props.colorAccessor as ((i: unknown) => string) | undefined;
    const tooltipFormatter = props.tooltipFormatter as ((v: number) => string) | undefined;
    return (
      <div data-testid="chart" data-value-label={String(props.valueLabel ?? "")}>
        {data.map((d, i) => (
          <div key={i} data-testid="row" data-color={colorAccessor?.(d)}>
            {d.label}:{tooltipFormatter ? tooltipFormatter(d.value) : d.value}
          </div>
        ))}
      </div>
    );
  },
}));

import { CategoryPerformance } from "./category-performance";

describe("CategoryPerformance", () => {
  // [Happy] 완료율 계산 + colorHex → #hex 변환
  it("[Happy] total>0 카테고리 — 완료율 % 계산 + 색상 변환", () => {
    render(
      <CategoryPerformance
        data={[
          { categoryName: "수학", colorHex: "ff0000", total: 4, completed: 2 },
          { categoryName: "영어", colorHex: "00ff00", total: 10, completed: 9 },
        ]}
      />
    );
    expect(screen.getByText("카테고리별 성과")).toBeTruthy();
    // 툴팁에 표시되는 값 이름
    expect(screen.getByTestId("chart").getAttribute("data-value-label")).toBe("완료율");
    const rows = screen.getAllByTestId("row");
    // 2/4 → 50%, 9/10 → 90%
    expect(rows[0].textContent).toBe("수학:50%");
    expect(rows[1].textContent).toBe("영어:90%");
    // colorAccessor → #colorHex
    expect(rows[0].getAttribute("data-color")).toBe("#ff0000");
  });

  // [Boundary] total=0 → 0% (division-by-zero 가드)
  it("[Boundary] total=0 카테고리 → 0% (0 나눗셈 가드)", () => {
    render(
      <CategoryPerformance
        data={[{ categoryName: "신규", colorHex: "0000ff", total: 0, completed: 0 }]}
      />
    );
    expect(screen.getByTestId("row").textContent).toBe("신규:0%");
  });

  // [Boundary] 빈 데이터 → row 없음
  it("[Boundary] 빈 데이터 — 차트는 렌더되나 row 없음", () => {
    render(<CategoryPerformance data={[]} />);
    expect(screen.getByTestId("chart")).toBeTruthy();
    expect(screen.queryByTestId("row")).toBeNull();
  });

  // 순수 변환 컴포넌트 — [Error] 자연 부재 (외부 호출/IO 없음).
});
