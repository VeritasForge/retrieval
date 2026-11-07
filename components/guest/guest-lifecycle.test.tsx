// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { act, render, screen, fireEvent, waitFor } from "@/test/render";

const { purgeSpy, peekSpy, expiryDaySpy, dismissSpy, toastSpy, mutateSpy, listeners } = vi.hoisted(
  () => ({
    purgeSpy: vi.fn(),
    peekSpy: vi.fn(),
    expiryDaySpy: vi.fn(),
    dismissSpy: vi.fn(),
    toastSpy: vi.fn(),
    mutateSpy: vi.fn(),
    listeners: new Set<() => void>(),
  }),
);
vi.mock("@/lib/guest/store", () => ({
  purgeIfExpired: purgeSpy,
  peekGuestData: peekSpy,
  guestExpiryDay: expiryDaySpy,
  markDismissed: dismissSpy,
  hasGuestRecords: (d: { tasks: unknown[] }) => d.tasks.length > 0,
  subscribeGuestStore: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));
vi.mock("sonner", () => ({ toast: toastSpy }));
vi.mock("swr", () => ({ __esModule: true, default: vi.fn(), mutate: mutateSpy }));

import { GuestLifecycle } from "./guest-lifecycle";

const data = (tasks: number, expiryModal = false) => ({
  tasks: Array.from({ length: tasks }, (_, i) => ({ id: String(i) })),
  dismissed: { firstSessionCard: false, expiryModal },
});

describe("GuestLifecycle", () => {
  beforeEach(() => {
    purgeSpy.mockReset().mockReturnValue("active");
    peekSpy.mockReset().mockReturnValue(data(4));
    expiryDaySpy.mockReset().mockReturnValue("tomorrow");
    dismissSpy.mockReset();
    toastSpy.mockReset();
    mutateSpy.mockReset();
    listeners.clear();
  });

  it("저장소가 바뀌었다고 알리면 다시 판단해 모달을 연다", async () => {
    expiryDaySpy.mockReturnValue(null);
    render(<GuestLifecycle />);
    expect(screen.queryByRole("dialog")).toBeNull();

    expiryDaySpy.mockReturnValue("tomorrow");
    act(() => listeners.forEach((l) => l()));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("만료되었으면 저장소를 비우고 한 줄로 알리고 SWR을 다시 불러온다", () => {
    purgeSpy.mockReturnValue("expired");
    expiryDaySpy.mockReturnValue(null);
    render(<GuestLifecycle />);
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(mutateSpy).toHaveBeenCalledTimes(1);
    const matcher = mutateSpy.mock.calls[0][0] as (key: unknown) => boolean;
    expect(matcher("/api/reviews")).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("만료일(KST)이 내일이면 모달을 한 번 보여 준다", async () => {
    render(<GuestLifecycle />);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText("내일이면 체험 기간이 끝나요")).toBeTruthy();
    expect(screen.getByText(/기록 4개/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "기록 저장하기" }).getAttribute("href")).toBe("/join");
    expect(toastSpy).not.toHaveBeenCalled();
  });

  it("만료일(KST)이 오늘이면 오늘 끝난다고 알린다", async () => {
    expiryDaySpy.mockReturnValue("today");
    render(<GuestLifecycle />);
    await screen.findByRole("dialog");
    expect(screen.getByText("오늘 체험 기간이 끝나요")).toBeTruthy();
    expect(screen.getByText(/기록 4개/)).toBeTruthy();
  });

  it("모달을 닫으면 다시 열지 않는다", async () => {
    render(<GuestLifecycle />);
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(dismissSpy).toHaveBeenCalledWith("expiryModal");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("Esc로 닫아도 닫은 사실이 저장된다", async () => {
    render(<GuestLifecycle />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(dismissSpy).toHaveBeenCalledWith("expiryModal"));
  });

  it("이미 닫은 기록이 있으면 모달이 없다", () => {
    peekSpy.mockReturnValue(data(4, true));
    render(<GuestLifecycle />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("만료일이 오늘·내일이 아니거나 과제가 0개이면 모달이 없다", () => {
    expiryDaySpy.mockReturnValue(null);
    const { unmount } = render(<GuestLifecycle />);
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();

    expiryDaySpy.mockReturnValue("tomorrow");
    peekSpy.mockReturnValue(data(0));
    render(<GuestLifecycle />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("저장된 기록이 없거나 시작 전이면 모달이 없다", () => {
    peekSpy.mockReturnValue(null);
    const { unmount } = render(<GuestLifecycle />);
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();

    peekSpy.mockReturnValue(data(3));
    expiryDaySpy.mockReturnValue(null);
    render(<GuestLifecycle />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("서버 렌더에서는 저장소를 읽지 않고 모달이 없다", () => {
    expect(renderToString(<GuestLifecycle />)).not.toContain("기록 4개");
    expect(peekSpy).not.toHaveBeenCalled();
  });
});
