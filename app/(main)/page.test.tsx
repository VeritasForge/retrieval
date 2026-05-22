// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

// SWR mock — useSWR과 mutate를 직접 mock. vi.hoisted로 mock factory보다 먼저 평가.
const { mutateSpy, useSWRSpy } = vi.hoisted(() => ({
  mutateSpy: vi.fn(),
  useSWRSpy: vi.fn(),
}));

vi.mock("swr", () => ({
  __esModule: true,
  default: useSWRSpy,
  mutate: mutateSpy,
}));

// UI store mock
vi.mock("@/stores/ui-store", () => ({
  useUiStore: (selector?: (s: { openAddTaskModal: () => void }) => unknown) => {
    const state = { openAddTaskModal: vi.fn() };
    return selector ? selector(state) : state;
  },
}));

// 자식 컴포넌트 mock — onComplete prop만 노출
vi.mock("@/components/dashboard/dashboard-header", () => ({
  DashboardHeader: () => <div data-testid="header" />,
}));
vi.mock("@/components/dashboard/dashboard-summary", () => ({
  DashboardSummary: ({ streak }: { streak: number }) => (
    <div data-testid="summary">streak:{streak}</div>
  ),
}));
vi.mock("@/components/dashboard/today-reviews", () => ({
  TodayReviews: ({ onComplete }: { onComplete: (id: string) => void }) => (
    <button
      data-testid="complete-btn"
      onClick={() => onComplete("review-1")}
    >
      complete
    </button>
  ),
}));
vi.mock("@/components/dashboard/completed-reviews", () => ({
  CompletedReviews: () => <div data-testid="completed" />,
}));
vi.mock("@/components/dashboard/upcoming-reviews", () => ({
  UpcomingReviews: () => <div data-testid="upcoming" />,
}));
vi.mock("@/components/dashboard/overdue-panel", () => ({
  OverduePanel: () => <div data-testid="overdue" />,
}));
vi.mock("@/components/task/add-task-modal", () => ({
  AddTaskModal: () => <div data-testid="add-modal" />,
}));
vi.mock("@/components/task/edit-task-modal", () => ({
  EditTaskModal: () => <div data-testid="edit-modal" />,
}));

import DashboardPage from "./page";
import { REVIEWS_KEY, STATISTICS_KEY } from "@/lib/dashboard-mutations";

const baseReviewsResponse = {
  today: [],
  overdue: [],
  completed: [],
  upcoming: [],
};

/**
 * useSWR mock factory — key 기반으로 적절한 응답 반환.
 * 각 key별로 data/error를 오버라이드 가능.
 */
function mockUseSWRFor(overrides: {
  reviews?: { data?: unknown; error?: unknown };
  categories?: { data?: unknown; error?: unknown };
  strategies?: { data?: unknown; error?: unknown };
  statistics?: { data?: unknown; error?: unknown };
} = {}) {
  useSWRSpy.mockImplementation((key: string) => {
    if (key === REVIEWS_KEY) {
      return {
        data: overrides.reviews?.data ?? baseReviewsResponse,
        error: overrides.reviews?.error,
      };
    }
    if (key === "/api/categories") {
      return {
        data: overrides.categories?.data ?? [],
        error: overrides.categories?.error,
      };
    }
    if (key === "/api/strategies") {
      return {
        data: overrides.strategies?.data ?? [],
        error: overrides.strategies?.error,
      };
    }
    if (key === STATISTICS_KEY) {
      return {
        data: overrides.statistics?.data ?? { streak: { current: 5 } },
        error: overrides.statistics?.error,
      };
    }
    return { data: undefined, error: undefined };
  });
}

describe("DashboardPage", () => {
  beforeEach(() => {
    mutateSpy.mockClear();
    useSWRSpy.mockReset();
    // mutation fetch는 mock — 실제 호출 안 함
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "OK",
      json: () => Promise.resolve({}),
    } as Response);
  });

  // [Happy] handleComplete가 reviews + stats 둘 다 invalidate — 회귀 보호
  // ce-code-review P1 #5 (mutate helper coverage too narrow) 응답.
  it("invalidates REVIEWS_KEY + STATISTICS_KEY when complete is clicked", async () => {
    mockUseSWRFor();
    render(<DashboardPage />);

    const completeBtn = await screen.findByTestId("complete-btn");
    completeBtn.click();

    await waitFor(() => {
      expect(mutateSpy).toHaveBeenCalledWith(REVIEWS_KEY);
      expect(mutateSpy).toHaveBeenCalledWith(STATISTICS_KEY);
    });
  });

  // [Error] reviewsError 시 fallback 메시지 렌더 — 무한 로딩 회귀 보호
  // ce-code-review P1 #6 (SWR error 분기 RTL 테스트) 응답.
  it("renders error fallback when /api/reviews fails", () => {
    mockUseSWRFor({
      reviews: { data: undefined, error: new Error("500") },
    });
    render(<DashboardPage />);

    expect(
      screen.getByText(/복습 데이터를 불러오지 못했습니다/)
    ).toBeTruthy();
  });

  // [Boundary] categories만 5xx여도 reviews는 정상 렌더 — partial failure UX 회귀 보호
  // ce-code-review P1 #2 (Dashboard partial failure UX 회귀) 응답.
  it("renders dashboard normally when only categories fetch fails", () => {
    mockUseSWRFor({
      categories: { data: [], error: new Error("500") },
    });
    render(<DashboardPage />);

    // dashboard가 정상 render되어 header가 보여야 함 (error fallback 아님)
    expect(screen.getByTestId("header")).toBeTruthy();
    expect(
      screen.queryByText(/복습 데이터를 불러오지 못했습니다/)
    ).toBeNull();
  });
});
