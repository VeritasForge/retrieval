// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createContext, useContext, type ReactNode } from "react";
import { render, screen, fireEvent } from "@/test/render";

const { storeState, guestState } = vi.hoisted(() => ({
  storeState: {
    addTaskModalOpen: true,
    closeAddTaskModal: vi.fn(),
    lastCategoryId: null as string | null,
    lastStrategyId: null as string | null,
    rememberTaskChoice: vi.fn(),
  },
  guestState: { isGuest: true },
}));
vi.mock("@/stores/ui-store", () => ({ useUiStore: () => storeState }));
vi.mock("@/components/guest/guest-mode-provider", () => ({
  useIsGuest: () => guestState.isGuest,
}));

// base-ui Select는 jsdom에서 열 수 없으므로 disabled 전달만 확인하는 가벼운 mock을 쓴다.
vi.mock("@/components/ui/select", () => {
  const Ctx = createContext("");
  return {
    Select: ({ value, children }: { value: string; children: ReactNode }) => (
      <Ctx.Provider value={value}>{children}</Ctx.Provider>
    ),
    SelectTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    SelectValue: ({ children }: { children?: ReactNode | ((v: string | null) => ReactNode) }) => {
      const value = useContext(Ctx);
      return <span>{typeof children === "function" ? children(value || null) : children}</span>;
    },
    SelectContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    SelectItem: ({ children, disabled }: { children: ReactNode; disabled?: boolean }) => (
      <button type="button" role="option" aria-selected={false} disabled={disabled}>
        {children}
      </button>
    ),
  };
});

import { AddTaskModal } from "./add-task-modal";

const categories = [{ id: "c1", name: "알고리즘", iconName: "code", colorHex: "ff0000" }];
const strategies = [
  { id: "s1", name: "에빙하우스 (표준)", type: "fixed", intervals: [1, 3, 7] },
  { id: "s2", name: "SM-2", type: "sm2", intervals: null },
];

describe("AddTaskModal 게스트", () => {
  beforeEach(() => {
    guestState.isGuest = true;
    storeState.lastCategoryId = null;
    storeState.lastStrategyId = null;
    storeState.rememberTaskChoice.mockClear();
  });

  it("과제 추가·수정 창: 게스트이면 SM-2 항목이 비활성이고 가입 안내 링크(/join)가 보인다", () => {
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={vi.fn()} />);
    expect((screen.getByRole("option", { name: "SM-2" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("option", { name: "에빙하우스 (표준)" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("link", { name: "가입하면 쓸 수 있어요" }).getAttribute("href")).toBe("/join");
  });

  it("과제 추가·수정 창: 로그인 사용자는 SM-2를 고를 수 있다", () => {
    guestState.isGuest = false;
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={vi.fn()} />);
    expect((screen.getByRole("option", { name: "SM-2" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("link", { name: "가입하면 쓸 수 있어요" })).toBeNull();
  });

  it("과제 추가·수정 창: 게스트라도 SM-2 전략이 없으면 안내 링크를 숨긴다", () => {
    render(<AddTaskModal categories={categories} strategies={[strategies[0]]} onAdd={vi.fn()} />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("게스트이면 기억한 전략이 SM-2여도 기본 전략으로 제출된다", () => {
    storeState.lastStrategyId = "s2";
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ strategyId: "s1" }));
  });

  it("로그인 사용자는 기억한 SM-2 전략이 그대로 제출된다", () => {
    guestState.isGuest = false;
    storeState.lastStrategyId = "s2";
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ strategyId: "s2" }));
  });
});
