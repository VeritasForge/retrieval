// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { TaskCard } from "./task-card";

// useUiStore mock — openEditTaskModal spy 노출 (selector 패턴 지원)
const openEditSpy = vi.fn();
vi.mock("@/stores/ui-store", () => ({
  useUiStore: (selector?: (s: { openEditTaskModal: typeof openEditSpy }) => unknown) => {
    const state = { openEditTaskModal: openEditSpy };
    return selector ? selector(state) : state;
  },
}));
vi.mock("@/components/review/title-with-mentions", () => ({
  TitleWithMentions: ({ title }: { title: string }) => <span data-testid="title">{title}</span>,
}));
// DifficultyRating mock — onSelect/onCancel만 노출
vi.mock("@/components/review/difficulty-rating", () => ({
  DifficultyRating: ({
    onSelect,
    onCancel,
  }: {
    onSelect: (r: number) => void;
    onCancel: () => void;
  }) => (
    <div data-testid="difficulty-rating">
      <button data-testid="rating-2" onClick={() => onSelect(2)}>
        rate
      </button>
      <button data-testid="rating-cancel" onClick={onCancel}>
        cancel
      </button>
    </div>
  ),
}));

const baseProps = {
  reviewId: "r1",
  taskId: "t1",
  categoryId: "c1",
  categoryName: "수학",
  categoryIcon: "book",
  categoryColor: "ff0000",
  strategyId: "s1",
  strategyName: "에빙하우스",
  strategyType: "fixed" as const,
  studyDate: "2026-05-15",
  title: "에빙하우스 https://wikipedia.org",
  onDelete: vi.fn(),
};

describe("TaskCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // ───────────────────────── [Happy] ─────────────────────────
  it("[Happy] today mode — 복습 완료 + 편집 + 삭제 버튼 노출", () => {
    render(<TaskCard mode="today" {...baseProps} onComplete={vi.fn()} />);
    expect(screen.getByRole("button", { name: /복습 완료/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /편집/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /삭제/ })).toBeTruthy();
  });

  it("[Happy] 편집 클릭 → openEditTaskModal(target 페이로드)", () => {
    render(<TaskCard mode="today" {...baseProps} onComplete={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /편집/ }));
    expect(openEditSpy).toHaveBeenCalledWith({
      taskId: "t1",
      categoryId: "c1",
      strategyId: "s1",
      studyDate: "2026-05-15",
      title: "에빙하우스 https://wikipedia.org",
    });
  });

  it("[Happy] 삭제 클릭 → onDelete(taskId)", () => {
    const onDelete = vi.fn();
    render(<TaskCard mode="today" {...baseProps} onDelete={onDelete} onComplete={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /삭제/ }));
    expect(onDelete).toHaveBeenCalledWith("t1");
  });

  it("[Happy] today + fixed 전략 → 복습 완료 클릭 시 onComplete(reviewId) 즉시 호출 (rating 없음)", () => {
    const onComplete = vi.fn();
    render(<TaskCard mode="today" {...baseProps} strategyType="fixed" onComplete={onComplete} />);
    fireEvent.click(screen.getByRole("button", { name: /복습 완료/ }));
    expect(onComplete).toHaveBeenCalledWith("r1");
    expect(screen.queryByTestId("difficulty-rating")).toBeNull();
  });

  it("[Happy] today + sm2 전략 → 복습 완료 클릭 시 DifficultyRating 노출 → 선택 시 onComplete(reviewId, rating)", () => {
    const onComplete = vi.fn();
    render(<TaskCard mode="today" {...baseProps} strategyType="sm2" onComplete={onComplete} />);
    fireEvent.click(screen.getByRole("button", { name: /복습 완료/ }));
    // sm2는 즉시 호출하지 않고 rating UI 표시
    expect(onComplete).not.toHaveBeenCalled();
    expect(screen.getByTestId("difficulty-rating")).toBeTruthy();

    fireEvent.click(screen.getByTestId("rating-2"));
    expect(onComplete).toHaveBeenCalledWith("r1", 2);
    // 선택 후 rating UI 닫힘
    expect(screen.queryByTestId("difficulty-rating")).toBeNull();
  });

  it("[Happy] sm2 rating 취소 → onCancel로 rating UI 닫힘 (onComplete 미호출)", () => {
    const onComplete = vi.fn();
    render(<TaskCard mode="today" {...baseProps} strategyType="sm2" onComplete={onComplete} />);
    fireEvent.click(screen.getByRole("button", { name: /복습 완료/ }));
    fireEvent.click(screen.getByTestId("rating-cancel"));
    expect(screen.queryByTestId("difficulty-rating")).toBeNull();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("[Happy] completed mode → '완료' 배지 표시 (복습 완료 버튼 없음)", () => {
    render(<TaskCard mode="completed" {...baseProps} />);
    expect(screen.getByText("완료")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /복습 완료/ })).toBeNull();
  });

  // overdue 모드 — 계속 버튼
  it("[Happy] overdue mode + onContinue → 계속 클릭 시 onContinue(reviewId), 1초간 disabled", () => {
    vi.useFakeTimers();
    const onContinue = vi.fn();
    render(
      <TaskCard
        mode="overdue"
        {...baseProps}
        daysLate={3}
        onContinue={onContinue}
      />
    );
    const btn = screen.getByRole("button", { name: /계속/ }) as HTMLButtonElement;
    fireEvent.click(btn);
    expect(onContinue).toHaveBeenCalledWith("r1");
    expect(btn.disabled).toBe(true);

    // 1초 경과 전 두 번째 클릭은 무시됨 (disabled 속성이 클릭 이벤트 자체를 차단)
    fireEvent.click(btn);
    expect(onContinue).toHaveBeenCalledTimes(1);

    // 1초 경과 후 다시 활성화 (setTimeout 콜백의 setState는 act로 flush)
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(btn.disabled).toBe(false);
  });

  it("[Happy] overdue mode + fixed + onReset → 다시 시작 클릭 + confirm 승인 시 onReset(reviewId)", () => {
    const onReset = vi.fn();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(
      <TaskCard
        mode="overdue"
        {...baseProps}
        strategyType="fixed"
        daysLate={5}
        onContinue={vi.fn()}
        onReset={onReset}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /다시 시작/ }));
    expect(confirmSpy).toHaveBeenCalled();
    expect(onReset).toHaveBeenCalledWith("r1");
  });

  it("[Boundary] overdue + 다시 시작 confirm 거부 → onReset 미호출", () => {
    const onReset = vi.fn();
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(
      <TaskCard
        mode="overdue"
        {...baseProps}
        strategyType="fixed"
        daysLate={5}
        onContinue={vi.fn()}
        onReset={onReset}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /다시 시작/ }));
    expect(onReset).not.toHaveBeenCalled();
  });

  it("[Happy] readonly mode — title은 TitleWithMentions에 위임", () => {
    render(<TaskCard mode="readonly" {...baseProps} />);
    expect(screen.getByTestId("title").textContent).toBe(baseProps.title);
  });

  // ──────────────────────── [Boundary] ────────────────────────
  it("[Boundary] readonly mode — 편집/삭제/완료/계속/다시 시작 모두 미렌더", () => {
    render(<TaskCard mode="readonly" {...baseProps} />);
    expect(screen.queryByRole("button", { name: /편집/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /삭제/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /복습 완료/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /계속/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /다시 시작/ })).toBeNull();
  });

  it("[Boundary] readonly + SM-2 + rating 있음 → rating 이모티콘 표시", () => {
    render(<TaskCard mode="readonly" {...baseProps} strategyType="sm2" rating={2} />);
    expect(screen.getByText(/괜찮음/)).toBeTruthy();
  });

  it("[Boundary] readonly + Fixed → rating 영역 미렌더", () => {
    render(<TaskCard mode="readonly" {...baseProps} strategyType="fixed" rating={null} />);
    expect(screen.queryByText(/괜찮음|쉬움|어려움|까먹음/)).toBeNull();
  });

  it("[Boundary] overdue mode + daysLate null → '일 지남' 미표시", () => {
    render(
      <TaskCard mode="overdue" {...baseProps} daysLate={undefined} onContinue={vi.fn()} />
    );
    expect(screen.queryByText(/일 지남/)).toBeNull();
  });

  it("[Boundary] overdue mode + sm2 → 다시 시작 버튼 미렌더 (fixed 전용)", () => {
    render(
      <TaskCard
        mode="overdue"
        {...baseProps}
        strategyType="sm2"
        daysLate={2}
        onContinue={vi.fn()}
        onReset={vi.fn()}
      />
    );
    expect(screen.queryByRole("button", { name: /다시 시작/ })).toBeNull();
  });

  it("[Boundary] overdue mode + onContinue 없음 → 계속 버튼 미렌더", () => {
    render(<TaskCard mode="overdue" {...baseProps} daysLate={1} />);
    expect(screen.queryByRole("button", { name: /계속/ })).toBeNull();
  });

  // ───────────────────────── 카테고리 색 알약 ─────────────────────────
  it("[Happy] 카테고리 이름이 카테고리 색 알약으로 표시된다 (배경 25%, 테두리는 글자색을 25% 섞은 색)", () => {
    render(<TaskCard mode="today" {...baseProps} onComplete={vi.fn()} />);
    const chip = screen.getByText("수학");
    expect(chip.style.backgroundColor).toBe("rgba(255, 0, 0, 0.25)");
    // 카드 배경과 비슷한 색을 골라도 알약 윤곽이 보이도록 테두리에 글자색을 섞는다.
    expect(chip.style.borderColor).toBe("color-mix(in srgb, rgb(255, 0, 0) 75%, currentcolor)");
    expect(chip.className).toContain("rounded-full");
    expect(chip.className).toContain("border");
  });

  it("[Edge] 어두운 색을 골라도 이름 글자색은 카테고리 색이 아니라 테마 기본색이다", () => {
    render(<TaskCard mode="today" {...baseProps} categoryColor="1E3A8A" onComplete={vi.fn()} />);
    const chip = screen.getByText("수학");
    expect(chip.style.color).toBe("");
    // 대문자 hex도 그대로 색이 입혀진다.
    expect(chip.style.backgroundColor).toBe("rgba(30, 58, 138, 0.25)");
    expect(chip.className).toContain("text-foreground");
  });

  it("[Edge] 긴 카테고리 이름은 알약 안에서 말줄임 처리된다", () => {
    render(
      <TaskCard mode="today" {...baseProps} categoryName={"가".repeat(60)} onComplete={vi.fn()} />,
    );
    expect(screen.getByText("가".repeat(60)).className).toContain("truncate");
  });

  it("[Edge] 복습 방식 표시는 좁은 화면에서 숨겨 카테고리 알약에 자리를 내준다", () => {
    render(<TaskCard mode="today" {...baseProps} onComplete={vi.fn()} />);
    const strategy = screen.getByText("에빙하우스");
    // className 문자열 검사는 "overflow-hidden"에도 걸리므로 클래스 단위로 확인한다.
    expect(strategy.classList.contains("sr-only")).toBe(true);
    expect(strategy.classList.contains("sm:not-sr-only")).toBe(true);
    // 화면에서만 숨기고 화면 낭독기에는 남긴다 (display:none 금지).
    expect(strategy.classList.contains("hidden")).toBe(false);
  });

  it("[Edge] 다시 시작 버튼은 좁은 화면에서 글자를 화면에서만 숨기고 버튼 이름은 유지한다", () => {
    render(<TaskCard mode="overdue" {...baseProps} daysLate={1} onContinue={vi.fn()} onReset={vi.fn()} />);
    const button = screen.getByRole("button", { name: /다시 시작/ });
    const label = screen.getByText("다시 시작");
    expect(button.contains(label)).toBe(true);
    expect(label.classList.contains("sr-only")).toBe(true);
    expect(label.classList.contains("sm:not-sr-only")).toBe(true);
  });

  // ───────────────────────── [Error] ─────────────────────────
  it("[Error] today + onComplete prop 없음 → 복습 완료 클릭해도 에러 없이 no-op", () => {
    // onComplete가 없으면 handleComplete의 early return (if (!onComplete) return)
    render(<TaskCard mode="today" {...baseProps} />);
    const btn = screen.getByRole("button", { name: /복습 완료/ });
    expect(() => fireEvent.click(btn)).not.toThrow();
    expect(screen.queryByTestId("difficulty-rating")).toBeNull();
  });

  it("[Error] overdue + onContinue 없는데 계속 핸들러 도달 불가 — onReset 없으면 다시 시작 버튼도 미렌더", () => {
    render(<TaskCard mode="overdue" {...baseProps} daysLate={1} />);
    expect(screen.queryByRole("button", { name: /계속/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /다시 시작/ })).toBeNull();
  });
});
