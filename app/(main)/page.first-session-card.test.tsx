// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const { useSWRSpy } = vi.hoisted(() => ({ useSWRSpy: vi.fn() }));
vi.mock("swr", () => ({ __esModule: true, default: useSWRSpy, mutate: vi.fn() }));
vi.mock("@/stores/ui-store", () => ({
  useUiStore: (selector: (s: { openAddTaskModal: () => void }) => unknown) =>
    selector({ openAddTaskModal: () => {} }),
}));
vi.mock("@/components/dashboard/dashboard-header", () => ({ DashboardHeader: () => null }));
vi.mock("@/components/dashboard/dashboard-summary", () => ({ DashboardSummary: () => null }));
vi.mock("@/components/dashboard/today-reviews", () => ({ TodayReviews: () => null }));
vi.mock("@/components/dashboard/completed-reviews", () => ({ CompletedReviews: () => null }));
vi.mock("@/components/dashboard/upcoming-reviews", () => ({ UpcomingReviews: () => null }));
vi.mock("@/components/dashboard/overdue-panel", () => ({ OverduePanel: () => null }));
vi.mock("@/components/task/add-task-modal", () => ({ AddTaskModal: () => null }));
vi.mock("@/components/task/edit-task-modal", () => ({ EditTaskModal: () => null }));
vi.mock("@/components/guest/first-session-card", () => ({
  FirstSessionCard: ({ completedTodayCount }: { completedTodayCount: number }) => (
    <div data-testid="first-session-card">{completedTodayCount}</div>
  ),
}));

import DashboardPage from "./page";

function mockReviews(reviews: { today: unknown[]; overdue: unknown[]; completed: unknown[] }) {
  useSWRSpy.mockImplementation((key: string) =>
    key === "/api/reviews"
      ? { data: { upcoming: [], ...reviews }, error: undefined }
      : { data: undefined, error: undefined },
  );
}

describe("DashboardPage 첫 세션 카드", () => {
  beforeEach(() => useSWRSpy.mockReset());

  it("대기·지연 복습이 모두 없고 오늘 완료가 1개 이상일 때만 카드를 렌더한다", () => {
    mockReviews({ today: [], overdue: [], completed: [{}, {}] });
    const { unmount } = render(<DashboardPage />);
    expect(screen.getByTestId("first-session-card").textContent).toBe("2");
    unmount();

    for (const reviews of [
      { today: [{}], overdue: [], completed: [{}] },
      { today: [], overdue: [{}], completed: [{}] },
      { today: [], overdue: [], completed: [] },
    ]) {
      mockReviews(reviews);
      const view = render(<DashboardPage />);
      expect(screen.queryByTestId("first-session-card")).toBeNull();
      view.unmount();
    }
  });

  // '복습 추가' 버튼은 요약 카드 바로 아래에 둔다. 안내 카드가 그 사이에 끼면 버튼이 카드 밑으로 밀려난다.
  it("안내 카드는 '복습 추가' 버튼 다음에 온다", () => {
    mockReviews({ today: [], overdue: [], completed: [{}] });
    render(<DashboardPage />);
    const btn = screen.getByRole("button", { name: "복습 추가" });
    const card = screen.getByTestId("first-session-card");
    expect(btn.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
