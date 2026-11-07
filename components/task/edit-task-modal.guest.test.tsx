// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createContext, useContext, type ReactNode } from "react";
import { render, screen } from "@/test/render";

const { storeState, guestState } = vi.hoisted(() => ({
  storeState: { editTaskTarget: { taskId: "t1", categoryId: "c1", strategyId: "s1", studyDate: "2026-05-15", title: "x" }, closeEditTaskModal: vi.fn() },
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

import { EditTaskModal } from "./edit-task-modal";

const categories = [{ id: "c1", name: "알고리즘", iconName: "code", colorHex: "ff0000" }];
const strategies = [
  { id: "s1", name: "에빙하우스 (표준)", type: "fixed", intervals: [1, 3, 7] },
  { id: "s2", name: "SM-2", type: "sm2", intervals: null },
];

describe("EditTaskModal 게스트", () => {
  beforeEach(() => {
    guestState.isGuest = true;
  });

  it("과제 추가·수정 창: 게스트이면 SM-2 항목이 비활성이고 가입 안내 링크(/join)가 보인다", () => {
    render(<EditTaskModal categories={categories} strategies={strategies} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect((screen.getByRole("option", { name: "SM-2" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("option", { name: "에빙하우스 (표준)" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("link", { name: "가입하면 쓸 수 있어요" }).getAttribute("href")).toBe("/join");
  });

  it("과제 추가·수정 창: 로그인 사용자는 SM-2를 고를 수 있다", () => {
    guestState.isGuest = false;
    render(<EditTaskModal categories={categories} strategies={strategies} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect((screen.getByRole("option", { name: "SM-2" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("link", { name: "가입하면 쓸 수 있어요" })).toBeNull();
  });

  it("과제 추가·수정 창: 게스트라도 SM-2 전략이 없으면 안내 링크를 숨긴다", () => {
    render(<EditTaskModal categories={categories} strategies={[strategies[0]]} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
