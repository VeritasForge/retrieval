// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen, fireEvent } from "@/test/render";

const { peekSpy, dismissSpy, isGuestSpy } = vi.hoisted(() => ({
  peekSpy: vi.fn(),
  dismissSpy: vi.fn(),
  isGuestSpy: vi.fn(),
}));
vi.mock("@/lib/guest/store", () => ({ peekGuestData: peekSpy, markDismissed: dismissSpy }));
vi.mock("./guest-mode-provider", () => ({ useIsGuest: isGuestSpy }));

import { FirstSessionCard } from "./first-session-card";

const stored = (firstSessionCard: boolean) => ({ dismissed: { firstSessionCard, expiryModal: false } });

describe("FirstSessionCard", () => {
  beforeEach(() => {
    peekSpy.mockReset().mockReturnValue(stored(false));
    dismissSpy.mockReset();
    isGuestSpy.mockReset().mockReturnValue(true);
  });

  it("게스트이고 닫지 않았으면 문구에 개수를 넣어 보여 준다", () => {
    render(<FirstSessionCard completedTodayCount={3} />);
    expect(screen.getByText(/오늘 복습한 3개를 계속 이어가려면 가입하세요\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "기록 저장하기" }).getAttribute("href")).toBe("/join");
  });

  it("닫으면 사라지고 닫은 사실이 저장된다", () => {
    render(<FirstSessionCard completedTodayCount={1} />);
    fireEvent.click(screen.getByRole("button", { name: "안내 닫기" }));
    expect(screen.queryByText(/오늘 복습한 1개를 계속 이어가려면 가입하세요\./)).toBeNull();
    expect(dismissSpy).toHaveBeenCalledWith("firstSessionCard");
  });

  it("로그인 사용자에게는 보이지 않는다", () => {
    isGuestSpy.mockReturnValue(false);
    render(<FirstSessionCard completedTodayCount={2} />);
    expect(screen.queryByText(/오늘 복습한 2개를 계속 이어가려면 가입하세요\./)).toBeNull();
  });

  it("이미 닫은 기록이 있으면 보이지 않는다", () => {
    peekSpy.mockReturnValue(stored(true));
    render(<FirstSessionCard completedTodayCount={2} />);
    expect(screen.queryByText(/오늘 복습한 2개를 계속 이어가려면 가입하세요\./)).toBeNull();
  });

  it("저장된 기록이 없어도 닫은 적은 없으므로 보여 준다", () => {
    peekSpy.mockReturnValue(null);
    render(<FirstSessionCard completedTodayCount={2} />);
    expect(screen.getByText(/오늘 복습한 2개를 계속 이어가려면 가입하세요\./)).toBeTruthy();
  });

  it("서버 렌더에서는 저장소를 읽지 않고 숨긴다", () => {
    const html = renderToString(<FirstSessionCard completedTodayCount={2} />);
    expect(html).not.toContain("오늘 복습한 2개");
    expect(peekSpy).not.toHaveBeenCalled();
  });
});
