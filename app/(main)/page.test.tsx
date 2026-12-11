// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

// SWR mock(useSWR과 mutate를 직접 mock)과 UI store의 창 열기 spy. vi.hoisted로 mock factory보다 먼저 평가.
const { mutateSpy, useSWRSpy, openAddTaskModalSpy } = vi.hoisted(() => ({
  mutateSpy: vi.fn(),
  useSWRSpy: vi.fn(),
  openAddTaskModalSpy: vi.fn(),
}));

vi.mock("swr", () => ({
  __esModule: true,
  default: useSWRSpy,
  mutate: mutateSpy,
}));

// UI store mock
vi.mock("@/stores/ui-store", () => ({
  useUiStore: (selector?: (s: { openAddTaskModal: () => void }) => unknown) => {
    const state = { openAddTaskModal: openAddTaskModalSpy };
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
  TodayReviews: ({
    onComplete,
    onDelete,
  }: {
    onComplete: (id: string, rating?: number) => void;
    onDelete: (taskId: string) => void;
  }) => (
    <>
      <button data-testid="complete-btn" onClick={() => onComplete("review-1")}>
        complete
      </button>
      <button
        data-testid="complete-rating-btn"
        onClick={() => onComplete("review-1", 4)}
      >
        complete-with-rating
      </button>
      <button data-testid="delete-btn" onClick={() => onDelete("task-1")}>
        delete
      </button>
    </>
  ),
}));
vi.mock("@/components/dashboard/completed-reviews", () => ({
  CompletedReviews: () => <div data-testid="completed" />,
}));
vi.mock("@/components/dashboard/upcoming-reviews", () => ({
  UpcomingReviews: () => <div data-testid="upcoming" />,
}));
vi.mock("@/components/dashboard/overdue-panel", () => ({
  OverduePanel: ({
    onContinue,
    onReset,
  }: {
    onContinue: (id: string) => void;
    onReset: (id: string) => void;
  }) => (
    <>
      <button data-testid="overdue-continue-btn" onClick={() => onContinue("review-2")}>
        continue
      </button>
      <button data-testid="overdue-reset-btn" onClick={() => onReset("review-3")}>
        reset
      </button>
    </>
  ),
}));
vi.mock("@/components/task/add-task-modal", () => ({
  AddTaskModal: ({
    onAdd,
  }: {
    onAdd: (data: {
      categoryId: string;
      strategyId: string;
      studyDate: string;
      title: string;
    }) => void;
  }) => (
    <button
      data-testid="add-btn"
      onClick={() =>
        onAdd({ categoryId: "c1", strategyId: "s1", studyDate: "2026-05-15", title: "새 작업" })
      }
    >
      add
    </button>
  ),
}));
vi.mock("@/components/task/edit-task-modal", () => ({
  EditTaskModal: ({
    onEdit,
  }: {
    onEdit: (
      taskId: string,
      data: { categoryId: string; strategyId: string; studyDate: string; title: string }
    ) => void;
  }) => (
    <button
      data-testid="edit-btn"
      onClick={() =>
        onEdit("task-9", {
          categoryId: "c2",
          strategyId: "s2",
          studyDate: "2026-05-16",
          title: "수정된 작업",
        })
      }
    >
      edit
    </button>
  ),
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
  // override에 `data` 키가 명시되면(undefined여도) 그 값을 사용, 없으면 default.
  // → "data: undefined" 로딩/누락 분기를 default와 구분해 강제할 수 있음.
  const pick = (o: { data?: unknown } | undefined, fallback: unknown) =>
    o && "data" in o ? o.data : fallback;

  useSWRSpy.mockImplementation((key: string) => {
    if (key === REVIEWS_KEY) {
      return {
        data: pick(overrides.reviews, baseReviewsResponse),
        error: overrides.reviews?.error,
      };
    }
    if (key === "/api/categories") {
      return {
        data: pick(overrides.categories, []),
        error: overrides.categories?.error,
      };
    }
    if (key === "/api/strategies") {
      return {
        data: pick(overrides.strategies, []),
        error: overrides.strategies?.error,
      };
    }
    if (key === STATISTICS_KEY) {
      return {
        data: pick(overrides.statistics, { streak: { current: 5 } }),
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
    openAddTaskModalSpy.mockClear();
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

  // [Happy] handleComplete가 rating을 받으면 올바른 endpoint+method+body({rating})로 POST
  // ce-code-review F-05 (handleComplete POST body 미검증) 응답.
  it("handleComplete: POSTs /api/reviews/:id/complete with serialized rating body", async () => {
    mockUseSWRFor();
    render(<DashboardPage />);
    (await screen.findByTestId("complete-rating-btn")).click();

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/reviews/review-1/complete",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rating: 4 }),
        })
      );
    });
  });

  // [Boundary] rating 미지정 시 body는 {rating: undefined} → JSON 직렬화 시 "{}"
  it("handleComplete: rating 생략 시 body가 {} (rating undefined 직렬화)", async () => {
    mockUseSWRFor();
    render(<DashboardPage />);
    (await screen.findByTestId("complete-btn")).click();

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/reviews/review-1/complete",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ rating: undefined }),
        })
      );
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

  // [Boundary] reviews data가 아직 undefined(에러도 없음) → 로딩 분기 렌더
  it("renders loading state when reviews data is undefined and no error", () => {
    mockUseSWRFor({
      reviews: { data: undefined, error: undefined },
    });
    render(<DashboardPage />);
    expect(screen.getByText(/로딩 중/)).toBeTruthy();
    // 로딩 중에는 dashboard 본문(header) 미렌더
    expect(screen.queryByTestId("header")).toBeNull();
  });

  // [Happy] handleAddTask → POST /api/tasks + revalidateReviewsOnly (REVIEWS만, STATS 제외)
  it("handleAddTask: POSTs /api/tasks and invalidates REVIEWS_KEY only", async () => {
    mockUseSWRFor();
    render(<DashboardPage />);
    (await screen.findByTestId("add-btn")).click();

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/tasks",
        expect.objectContaining({ method: "POST" })
      );
      expect(mutateSpy).toHaveBeenCalledWith(REVIEWS_KEY);
    });
    // add는 stats 영향 없음 → STATISTICS_KEY는 invalidate 안 함
    expect(mutateSpy).not.toHaveBeenCalledWith(STATISTICS_KEY);
  });

  // [Happy] handleEditTask → PATCH /api/tasks/:id + revalidateReviewsOnly
  it("handleEditTask: PATCHes /api/tasks/:id and invalidates REVIEWS_KEY only", async () => {
    mockUseSWRFor();
    render(<DashboardPage />);
    (await screen.findByTestId("edit-btn")).click();

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/tasks/task-9",
        expect.objectContaining({ method: "PATCH" })
      );
      expect(mutateSpy).toHaveBeenCalledWith(REVIEWS_KEY);
    });
    expect(mutateSpy).not.toHaveBeenCalledWith(STATISTICS_KEY);
  });

  // [Happy] handleDeleteTask → DELETE /api/tasks/:id + revalidateReviewsAndStats
  it("handleDeleteTask: DELETEs /api/tasks/:id and invalidates REVIEWS_KEY + STATISTICS_KEY", async () => {
    mockUseSWRFor();
    render(<DashboardPage />);
    (await screen.findByTestId("delete-btn")).click();

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/tasks/task-1",
        expect.objectContaining({ method: "DELETE" })
      );
      expect(mutateSpy).toHaveBeenCalledWith(REVIEWS_KEY);
      expect(mutateSpy).toHaveBeenCalledWith(STATISTICS_KEY);
    });
  });

  // [Happy] handleOverdueContinue → POST complete + revalidateReviewsAndStats
  it("handleOverdueContinue: POSTs complete and invalidates REVIEWS_KEY + STATISTICS_KEY", async () => {
    mockUseSWRFor();
    render(<DashboardPage />);
    (await screen.findByTestId("overdue-continue-btn")).click();

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/reviews/review-2/complete",
        expect.objectContaining({ method: "POST", body: JSON.stringify({}) })
      );
      expect(mutateSpy).toHaveBeenCalledWith(REVIEWS_KEY);
      expect(mutateSpy).toHaveBeenCalledWith(STATISTICS_KEY);
    });
  });

  // [Happy] handleOverdueReset → POST reset + revalidateReviewsOnly
  it("handleOverdueReset: POSTs reset and invalidates REVIEWS_KEY only", async () => {
    mockUseSWRFor();
    render(<DashboardPage />);
    (await screen.findByTestId("overdue-reset-btn")).click();

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/reviews/review-3/reset",
        expect.objectContaining({ method: "POST" })
      );
      expect(mutateSpy).toHaveBeenCalledWith(REVIEWS_KEY);
    });
    expect(mutateSpy).not.toHaveBeenCalledWith(STATISTICS_KEY);
  });

  // [Boundary] stats가 undefined여도 streak=0 fallback으로 정상 렌더 (?? 0 분기)
  it("renders with streak=0 fallback when statistics data is undefined", () => {
    mockUseSWRFor({
      statistics: { data: undefined, error: new Error("stats down") },
    });
    render(<DashboardPage />);
    expect(screen.getByTestId("summary").textContent).toContain("streak:0");
  });

  // 추가 버튼은 화면에 띄우지 않고 본문 안, 요약 카드 바로 아래에 둔다.
  it("'복습 추가' 버튼이 요약 카드 다음, 오늘 복습 목록 앞에 있다", () => {
    mockUseSWRFor();
    render(<DashboardPage />);
    const btn = screen.getByRole("button", { name: "복습 추가" });
    const following = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(screen.getByTestId("summary").compareDocumentPosition(btn) & following).toBeTruthy();
    expect(btn.compareDocumentPosition(screen.getByTestId("complete-btn")) & following).toBeTruthy();
  });

  it("'복습 추가' 버튼을 누르면 새 학습 추가 창을 연다", () => {
    mockUseSWRFor();
    render(<DashboardPage />);
    screen.getByRole("button", { name: "복습 추가" }).click();
    expect(openAddTaskModalSpy).toHaveBeenCalledTimes(1);
  });

  // 화면에 고정하면 스크롤을 따라다니며 내용 위에 떠 있게 된다.
  it("'복습 추가' 버튼과 그 줄은 화면에 고정되지 않는다", () => {
    mockUseSWRFor();
    render(<DashboardPage />);
    const btn = screen.getByRole("button", { name: "복습 추가" });
    const tokens = [...btn.classList, ...btn.parentElement!.classList];
    expect(tokens.filter((t) => /(^|:)(fixed|sticky)$/.test(t))).toEqual([]);
  });

  // 누르는 즉시 화면 목록을 먼저 바꾸고(revalidate:false) 그 뒤에 저장 요청을 보낸다.
  describe("먼저 반영 후 저장", () => {
    const entry = (id: string, taskId: string) => ({
      review: { id, status: "pending" },
      task: { id: taskId },
    });
    const lists = {
      today: [entry("review-1", "task-1")],
      overdue: [entry("review-2", "task-2"), entry("review-3", "task-3")],
      completed: [],
      upcoming: [entry("review-9", "task-1")],
    };
    type Lists = {
      today: unknown[];
      overdue: unknown[];
      completed: { review: { id: string; status: string } }[];
      upcoming: unknown[];
    };

    async function clickAndGetUpdater(testId: string) {
      // 실제 swr처럼, 함수가 오면 현재 목록(lists)으로 불러 준다.
      mutateSpy.mockImplementation((_key: string, data: unknown) =>
        typeof data === "function" ? (data as (d: typeof lists) => unknown)(lists) : data
      );
      mockUseSWRFor();
      render(<DashboardPage />);
      (await screen.findByTestId(testId)).click();
      await waitFor(() => expect(global.fetch).toHaveBeenCalled());

      // 화면 목록을 새 값으로 바꾼 호출: (REVIEWS_KEY, 목록 객체, { revalidate: false })
      const shownAt = mutateSpy.mock.calls.findIndex(
        ([key, data]) => key === REVIEWS_KEY && typeof data === "object"
      );
      expect(shownAt).toBeGreaterThanOrEqual(0);
      expect(mutateSpy.mock.calls[shownAt][2]).toEqual({ revalidate: false });
      expect(mutateSpy.mock.invocationCallOrder[shownAt]).toBeLessThan(
        vi.mocked(global.fetch).mock.invocationCallOrder[0]
      );
      return mutateSpy.mock.calls[shownAt][1] as Lists;
    }

    it("완료: 요청 전에 오늘 항목을 완료 목록으로 옮긴다", async () => {
      const next = await clickAndGetUpdater("complete-btn");
      expect(next.today).toEqual([]);
      expect(next.completed.map((e) => e.review.id)).toEqual(["review-1"]);
      expect(next.completed[0].review.status).toBe("completed");
    });

    it("밀린 복습 계속: 요청 전에 밀림 목록에서 빼고 완료 목록에는 넣지 않는다", async () => {
      const next = await clickAndGetUpdater("overdue-continue-btn");
      expect(next.overdue).toEqual([entry("review-3", "task-3")]);
      expect(next.completed).toEqual([]);
    });

    it("밀린 복습 초기화: 요청 전에 밀림 목록에서 뺀다", async () => {
      const next = await clickAndGetUpdater("overdue-reset-btn");
      expect(next.overdue).toEqual([entry("review-2", "task-2")]);
    });

    it("삭제: 요청 전에 그 작업의 항목을 모든 목록에서 뺀다", async () => {
      const next = await clickAndGetUpdater("delete-btn");
      expect(next.today).toEqual([]);
      expect(next.upcoming).toEqual([]);
      expect(next.overdue).toHaveLength(2);
    });
  });
});
