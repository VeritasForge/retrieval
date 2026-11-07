// @vitest-environment jsdom
// 닫힘 애니메이션 동안에는 open=false여도 내용이 화면에 남는다. jsdom의 Base UI 다이얼로그는
// 애니메이션 없이 곧바로 사라지므로, open과 무관하게 내용을 그리는 다이얼로그로 바꿔 그 순간을 재현한다.
import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent } from "@/test/render";

const { peekSpy, dismissSpy, listeners } = vi.hoisted(() => ({
  peekSpy: vi.fn(),
  dismissSpy: vi.fn(),
  listeners: new Set<() => void>(),
}));
vi.mock("@/lib/guest/store", () => ({
  purgeIfExpired: () => "active",
  peekGuestData: peekSpy,
  guestExpiryDay: () => "tomorrow",
  markDismissed: dismissSpy,
  hasGuestRecords: (d: { tasks: unknown[] }) => d.tasks.length > 0,
  subscribeGuestStore: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("swr", () => ({ __esModule: true, default: vi.fn(), mutate: vi.fn() }));
vi.mock("@/components/ui/dialog", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (
      <div data-open={String(open)}>{children}</div>
    ),
    DialogContent: Pass,
    DialogHeader: Pass,
    DialogFooter: Pass,
    DialogTitle: Pass,
    DialogDescription: Pass,
  };
});

import { GuestLifecycle } from "./guest-lifecycle";

const data = (tasks: number, expiryModal = false) => ({
  tasks: Array.from({ length: tasks }, (_, i) => ({ id: String(i) })),
  dismissed: { firstSessionCard: false, expiryModal },
});

describe("GuestLifecycle 닫히는 동안", () => {
  it("닫은 뒤(닫힘 애니메이션 중)에도 열릴 때의 날짜와 개수를 그대로 보여 준다", () => {
    peekSpy.mockReturnValue(data(4));
    // 실제 store처럼: 닫으면 dismissed가 저장되고 구독자에게 알린다.
    dismissSpy.mockImplementation(() => {
      peekSpy.mockReturnValue(data(4, true));
      listeners.forEach((l) => l());
    });
    const { container } = render(<GuestLifecycle />);
    expect(container.querySelector("[data-open]")?.getAttribute("data-open")).toBe("true");
    expect(screen.getByText(/기록 4개/)).toBeTruthy();

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    });

    expect(container.querySelector("[data-open]")?.getAttribute("data-open")).toBe("false");
    expect(screen.getByText(/기록 4개/)).toBeTruthy();
    expect(screen.queryByText(/기록 0개/)).toBeNull();
    expect(screen.getByText("내일이면 체험 기간이 끝나요")).toBeTruthy();
  });
});
