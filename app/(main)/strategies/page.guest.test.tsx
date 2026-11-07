// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, fireEvent } from "@/test/render";

const { useSWRSpy, guestState } = vi.hoisted(() => ({
  useSWRSpy: vi.fn(),
  guestState: { isGuest: true },
}));
vi.mock("swr", () => ({ __esModule: true, default: useSWRSpy }));
vi.mock("@/components/guest/guest-mode-provider", () => ({
  useIsGuest: () => guestState.isGuest,
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}));

import StrategiesPage from "./page";

const strategies = [
  { id: "s1", name: "에빙하우스", type: "fixed", intervals: [1, 3, 7], isDefault: true },
  { id: "guest-locked-sm2", name: "SM-2 (적응형)", type: "sm2", intervals: null, isDefault: true },
];

describe("StrategiesPage 게스트", () => {
  beforeEach(() => {
    guestState.isGuest = true;
    useSWRSpy.mockReset().mockReturnValue({ data: strategies, error: undefined, mutate: vi.fn() });
  });

  it("전략 화면: 게스트가 추가 또는 수정 버튼을 누르면 /join으로 이동하고 편집 창은 열리지 않는다", () => {
    render(<StrategiesPage />);
    const add = screen.getByRole("link", { name: /추가/ });
    const edit = screen.getByRole("link", { name: "수정" });
    expect(add.getAttribute("href")).toBe("/join");
    expect(edit.getAttribute("href")).toBe("/join");
    fireEvent.click(add);
    fireEvent.click(edit);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("전략 화면: 잠긴 SM-2는 비활성으로 보이고 가입 링크를 보여 준다", () => {
    render(<StrategiesPage />);
    expect(screen.getByText("SM-2 (적응형)").closest("[aria-disabled]")?.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("link", { name: "가입하면 쓸 수 있어요" }).getAttribute("href")).toBe("/join");
  });

  it("전략 화면: 로그인 사용자는 기존대로 편집 창이 열린다", () => {
    guestState.isGuest = false;
    render(<StrategiesPage />);
    expect(screen.queryByRole("link", { name: "수정" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /추가/ }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
