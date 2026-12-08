// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

// BaseBarChart mock — 전달된 data와 tooltipFormatter를 노출해
// DailyReviewsChart의 날짜 포맷팅(ko-KR) + count 매핑을 검증한다.
vi.mock("./base-bar-chart", () => ({
  BaseBarChart: (props: Record<string, unknown>) => {
    const data = props.data as Array<{ label: string; value: number; date: string }>;
    const tooltipFormatter = props.tooltipFormatter as ((v: number) => string) | undefined;
    return (
      <div data-testid="chart" data-value-label={String(props.valueLabel ?? "")}>
        {data.map((d, i) => (
          <div key={i} data-testid="row" data-date={d.date} data-label={d.label}>
            {tooltipFormatter ? tooltipFormatter(d.value) : d.value}
          </div>
        ))}
      </div>
    );
  },
}));

import { DailyReviewsChart } from "./daily-reviews-chart";

describe("DailyReviewsChart", () => {
  // [Happy] date → ko-KR 라벨 변환 + count → value + tooltip '건' 포맷
  it("[Happy] 날짜를 ko-KR 라벨로 포맷 + count를 '건' 으로 표시", () => {
    render(
      <DailyReviewsChart
        data={[
          { date: "2026-05-01", count: 3 },
          { date: "2026-05-02", count: 0 },
        ]}
      />
    );
    expect(screen.getByText("일별 복습수")).toBeTruthy();
    // 툴팁에 표시되는 값 이름
    expect(screen.getByTestId("chart").getAttribute("data-value-label")).toBe("복습수");
    const rows = screen.getAllByTestId("row");
    expect(rows).toHaveLength(2);
    // tooltipFormatter(count) → "N건"
    expect(rows[0].textContent).toBe("3건");
    expect(rows[1].textContent).toBe("0건");
    // 원본 date 보존
    expect(rows[0].getAttribute("data-date")).toBe("2026-05-01");
    // 라벨은 ko-KR 월/일 (정확한 텍스트는 로캘 의존 → 5와 1 포함 확인)
    expect(rows[0].getAttribute("data-label")).toMatch(/5.*1/);
  });

  // [Boundary] 빈 데이터 → row 없음
  it("[Boundary] 빈 데이터 — row 없이 차트만 렌더", () => {
    render(<DailyReviewsChart data={[]} />);
    expect(screen.getByTestId("chart")).toBeTruthy();
    expect(screen.queryByTestId("row")).toBeNull();
  });

  // 순수 변환 컴포넌트 — [Error] 자연 부재 (외부 호출/IO 없음).
});
