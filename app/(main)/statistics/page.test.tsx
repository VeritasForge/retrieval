// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@/test/render";

// SWR mock
const { useSWRSpy } = vi.hoisted(() => ({ useSWRSpy: vi.fn() }));
vi.mock("swr", () => ({
  __esModule: true,
  default: useSWRSpy,
}));

// today() 결정론화 (나머지 utils export는 원본 유지)
vi.mock("@/lib/utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/utils")>();
  return { ...actual, today: () => "2026-05-15" };
});

// next/link mock
vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

// 자식 컴포넌트 mock — props 전달 검증용 testid + 핵심 값 표시
vi.mock("@/components/statistics/daily-reviews-chart", () => ({
  DailyReviewsChart: ({ data }: { data: unknown[] }) => (
    <div data-testid="daily">daily:{data.length}</div>
  ),
}));
vi.mock("@/components/statistics/completion-rate", () => ({
  CompletionRate: ({ total, completed }: { total: number; completed: number }) => (
    <div data-testid="completion">
      {completed}/{total}
    </div>
  ),
}));
vi.mock("@/components/statistics/streak-card", () => ({
  StreakCard: ({ current }: { current: number }) => (
    <div data-testid="streak">streak:{current}</div>
  ),
}));
vi.mock("@/components/statistics/contribution-graph", () => ({
  ContributionGraph: ({ todayISO }: { todayISO: string }) => (
    <div data-testid="graph">today:{todayISO}</div>
  ),
}));
vi.mock("@/components/statistics/category-performance", () => ({
  CategoryPerformance: ({ data }: { data: unknown[] }) => (
    <div data-testid="catperf">cat:{data.length}</div>
  ),
}));
vi.mock("@/components/statistics/graduation-status", () => ({
  GraduationStatus: ({ count }: { count: number }) => (
    <div data-testid="grad">grad:{count}</div>
  ),
}));

import StatisticsPage from "./page";

const stats = {
  dailyCounts: [
    { date: "2026-05-14", count: 3 },
    { date: "2026-05-15", count: 5 },
  ],
  completionRate: { total: 10, completed: 7 },
  streak: { current: 4 },
  heatmap: [],
  availableYears: [2026],
  categoryPerformance: [
    { categoryName: "수학", colorHex: "ff0000", total: 5, completed: 3 },
  ],
  graduation: { count: 2 },
};

function mockSWR(opts: { data?: unknown; error?: unknown } = {}) {
  useSWRSpy.mockReturnValue({ data: opts.data, error: opts.error });
}

describe("StatisticsPage", () => {
  beforeEach(() => {
    useSWRSpy.mockReset();
  });

  // [Happy] 정상 데이터 → 모든 자식 컴포넌트에 props 전달 + history 링크
  it("[Happy] 통계 데이터 렌더 + 자식에 props 전달", () => {
    mockSWR({ data: stats });
    render(<StatisticsPage />);

    expect(screen.getByText("통계")).toBeTruthy();
    expect(screen.getByTestId("daily").textContent).toBe("daily:2");
    expect(screen.getByTestId("completion").textContent).toBe("7/10");
    expect(screen.getByTestId("streak").textContent).toBe("streak:4");
    // today() mock → todayISO 전달
    expect(screen.getByTestId("graph").textContent).toBe("today:2026-05-15");
    expect(screen.getByTestId("catperf").textContent).toBe("cat:1");
    expect(screen.getByTestId("grad").textContent).toBe("grad:2");

    const link = screen.getByRole("link", { name: "복습 기록 보기" });
    expect(link.getAttribute("href")).toBe("/history");
  });

  // [Boundary] 빈/0 데이터 → 0건도 정상 렌더 (falsy 값 통과)
  it("[Boundary] 빈/0 데이터 → 0값으로 정상 렌더", () => {
    mockSWR({
      data: {
        dailyCounts: [],
        completionRate: { total: 0, completed: 0 },
        streak: { current: 0 },
        heatmap: [],
        availableYears: [],
        categoryPerformance: [],
        graduation: { count: 0 },
      },
    });
    render(<StatisticsPage />);
    expect(screen.getByTestId("daily").textContent).toBe("daily:0");
    expect(screen.getByTestId("completion").textContent).toBe("0/0");
    expect(screen.getByTestId("streak").textContent).toBe("streak:0");
    expect(screen.getByTestId("grad").textContent).toBe("grad:0");
  });

  // [Boundary] data undefined → 로딩 상태 ("로딩 중...")
  it("[Boundary] data undefined → 로딩 상태 렌더", () => {
    mockSWR({ data: undefined });
    render(<StatisticsPage />);
    expect(screen.getByText("로딩 중...")).toBeTruthy();
    expect(screen.queryByText("통계")).toBeNull();
  });

  // [Error] SWR error → 에러 fallback
  it("[Error] SWR error → 에러 fallback 표시", () => {
    mockSWR({ data: undefined, error: new Error("500") });
    render(<StatisticsPage />);
    expect(screen.getByText(/통계를 불러오지 못했습니다/)).toBeTruthy();
    expect(screen.queryByText("로딩 중...")).toBeNull();
  });
});
