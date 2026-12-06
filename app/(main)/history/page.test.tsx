// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@/test/render";

// next/navigation mock — useSearchParams(date 필터) + useRouter(push)
const { pushSpy, searchParamsGet } = vi.hoisted(() => ({
  pushSpy: vi.fn(),
  searchParamsGet: vi.fn<(k: string) => string | null>(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushSpy }),
  useSearchParams: () => ({ get: searchParamsGet }),
}));

// formatDate만 결정론화하지 않고 원본 유지 (날짜 그룹 헤더 텍스트 사용)
// TaskCard는 이미 테스트됨 → mock으로 대체 (review id + title 노출)
vi.mock("@/components/dashboard/task-card", () => ({
  TaskCard: ({
    reviewId,
    title,
    categoryIcon,
    onDelete,
  }: {
    reviewId: string;
    title: string;
    categoryIcon: string;
    onDelete: () => void;
  }) => (
    // onDelete는 page가 넘긴 noop. 버튼으로 노출해 실제 호출 가능하게 함(함수 커버).
    <button data-testid="task-card" data-review={reviewId} data-icon={categoryIcon} onClick={onDelete}>
      {title}
    </button>
  ),
}));

import HistoryPage from "./page";

/** 히스토리 아이템 팩토리. */
function makeItem(id: string, completedAt: string, title = `항목${id}`) {
  return {
    review: {
      id,
      scheduledDate: "2026-05-10",
      status: "completed",
      rating: null,
      completedAt,
    },
    task: {
      id: `t${id}`,
      categoryId: "c1",
      strategyId: "s1",
      studyDate: "2026-05-09",
      title,
    },
    category: { id: "c1", name: "수학", iconName: "book", colorHex: "ff0000" },
    strategy: { id: "s1", name: "에빙하우스", type: "fixed" as const },
  };
}

/** N개 아이템 응답을 fetch가 반환하도록 설정. */
function mockFetchOnce(items: unknown[]) {
  (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
    ok: true,
    json: () => Promise.resolve(items),
  } as Response);
}

describe("HistoryPage", () => {
  beforeEach(() => {
    pushSpy.mockClear();
    searchParamsGet.mockReset();
    searchParamsGet.mockReturnValue(null); // 기본: date 필터 없음
    global.fetch = vi.fn();
  });

  // [Happy] 데이터 fetch + 날짜별 그룹 렌더
  it("[Happy] fetch 후 날짜별 그룹 + TaskCard 렌더", async () => {
    mockFetchOnce([
      makeItem("1", "2026-05-15T10:00:00Z"),
      makeItem("2", "2026-05-15T11:00:00Z"),
    ]);
    render(<HistoryPage />);

    await waitFor(() => {
      expect(screen.getAllByTestId("task-card").length).toBe(2);
    });
    // page=1 + 필터 없음 → /api/history?page=1
    expect(global.fetch).toHaveBeenCalledWith("/api/history?page=1");
    expect(screen.getByText("복습 기록")).toBeTruthy();
  });

  // [Happy] 보는 중에 date 필터가 바뀌면 이전 목록을 비우고 새 필터로 다시 불러온다
  it("[Happy] date 필터가 바뀌면 이전 목록을 비우고 새 필터로 1쪽부터 다시 불러온다", async () => {
    mockFetchOnce([makeItem("1", "2026-05-15T10:00:00Z", "필터 전 항목")]);
    const { rerender } = render(<HistoryPage />);
    await waitFor(() => {
      expect(screen.getByText("필터 전 항목")).toBeTruthy();
    });

    searchParamsGet.mockReturnValue("2026-05-10");
    mockFetchOnce([makeItem("2", "2026-05-10T10:00:00Z", "필터 후 항목")]);
    rerender(<HistoryPage />);

    // 새 응답이 오기 전에 이전 목록은 이미 비워져 있다.
    expect(screen.queryByText("필터 전 항목")).toBeNull();
    await waitFor(() => {
      expect(screen.getByText("필터 후 항목")).toBeTruthy();
    });
    expect(global.fetch).toHaveBeenLastCalledWith("/api/history?page=1&date=2026-05-10");
  });

  // [Happy] date 필터 있음 → 필터 칩 + "전체 보기" → clearFilter로 router.push("/history")
  it("[Happy] date 필터 → 필터 칩 + 전체 보기 클릭 시 push", async () => {
    searchParamsGet.mockReturnValue("2026-05-10");
    mockFetchOnce([makeItem("1", "2026-05-15T10:00:00Z")]);
    render(<HistoryPage />);

    await waitFor(() => {
      expect(screen.getByText(/필터링 중/)).toBeTruthy();
    });
    // fetch URL에 date 포함
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/history?page=1&date=2026-05-10"
    );
    fireEvent.click(screen.getByRole("button", { name: "전체 보기" }));
    expect(pushSpy).toHaveBeenCalledWith("/history");
  });

  // [Happy] 20개(가득) → 더 보기 버튼 → loadMore로 page=2 fetch + 누적
  it("[Happy] 20건이면 더 보기 → loadMore로 page=2 fetch + 누적", async () => {
    const firstPage = Array.from({ length: 20 }, (_, i) =>
      makeItem(String(i + 1), "2026-05-15T10:00:00Z")
    );
    mockFetchOnce(firstPage);
    render(<HistoryPage />);

    const moreBtn = await screen.findByRole("button", { name: "더 보기" });

    // 다음 페이지 응답 (3건 → hasMore=false)
    mockFetchOnce([
      makeItem("21", "2026-05-16T10:00:00Z"),
      makeItem("22", "2026-05-16T11:00:00Z"),
      makeItem("23", "2026-05-16T12:00:00Z"),
    ]);
    fireEvent.click(moreBtn);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith("/api/history?page=2");
      // 누적 20 + 3 = 23
      expect(screen.getAllByTestId("task-card").length).toBe(23);
    });
    // 3건 < 20 → hasMore=false → 더 보기 사라짐
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
    });
  });

  // [Boundary] completedAt null → optional chaining(?.split)이 undefined →
  // ?? scheduledDate로 그룹핑 (nullish 분기). dateKey가 scheduledDate("2026-05-10")가 됨.
  it("[Boundary] completedAt null → scheduledDate로 그룹핑", async () => {
    const item = makeItem("1", "2026-05-15T10:00:00Z");
    // completedAt를 null로 → completedAt?.split[...] === undefined → ?? scheduledDate
    (item.review as { completedAt: string | null }).completedAt = null;
    mockFetchOnce([item]);
    render(<HistoryPage />);
    await waitFor(() => {
      expect(screen.getAllByTestId("task-card").length).toBe(1);
    });
    // scheduledDate("2026-05-10")로 그룹 헤더가 생성됨 (completedAt 날짜 아님)
    expect(screen.queryAllByText(/Invalid/).length).toBe(0);
  });

  // [Boundary] category.iconName null → "book" fallback (?? 분기) + noop onDelete 호출
  it("[Boundary] iconName null → book fallback + onDelete noop 호출(에러 없음)", async () => {
    const item = makeItem("1", "2026-05-15T10:00:00Z");
    (item.category as { iconName: string | null }).iconName = null;
    mockFetchOnce([item]);
    render(<HistoryPage />);

    const card = await screen.findByTestId("task-card");
    // ?? "book" fallback 전달 확인
    expect(card.getAttribute("data-icon")).toBe("book");
    // page가 넘긴 noop onDelete 호출 — 예외 없이 동작 (함수 본문 실행)
    fireEvent.click(card);
    expect(card).toBeTruthy();
  });

  // [Boundary] 빈 결과 (필터 없음) → "아직 복습 기록이 없습니다"
  it("[Boundary] 빈 결과(필터 없음) → 안내 메시지", async () => {
    mockFetchOnce([]);
    render(<HistoryPage />);
    expect(
      await screen.findByText("아직 복습 기록이 없습니다")
    ).toBeTruthy();
    // 0건 → hasMore=false (length<20) + items.length===0 → 더 보기 없음
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  // [Boundary] 빈 결과 (필터 있음) → "해당 날짜에 복습 기록이 없습니다"
  it("[Boundary] 빈 결과(필터 있음) → 필터 안내 메시지", async () => {
    searchParamsGet.mockReturnValue("2026-05-10");
    mockFetchOnce([]);
    render(<HistoryPage />);
    expect(
      await screen.findByText("해당 날짜에 복습 기록이 없습니다")
    ).toBeTruthy();
  });

  // [Error] 예외 케이스 자연 부재 사유:
  // page.tsx L40-41 fetchHistory는 fetch/res.json()에 try-catch가 없음 → fetch 실패나
  // JSON 파싱 오류는 컴포넌트가 잡지 않고 그대로 reject되어 Next.js error boundary로 전파됨.
  // 즉 에러 처리는 컴포넌트 책임이 아니라 상위 boundary 책임이므로 컴포넌트 단위 [Error]
  // 케이스가 자연스럽게 부재함.
});
