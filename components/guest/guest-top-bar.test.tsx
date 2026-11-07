// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen } from "@/test/render";

const { availableSpy } = vi.hoisted(() => ({ availableSpy: vi.fn() }));
vi.mock("@/lib/guest/store", () => ({
  isGuestStorageAvailable: availableSpy,
  subscribeGuestStore: () => () => {},
}));

import { GuestTopBar } from "./guest-top-bar";

describe("GuestTopBar", () => {
  beforeEach(() => availableSpy.mockReset().mockReturnValue(true));

  it("GuestTopBar는 로그인 버튼(/login)과 가입 버튼(/signup)을 보여 준다", () => {
    render(<GuestTopBar />);
    expect(screen.getByRole("link", { name: "로그인" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: "가입" }).getAttribute("href")).toBe("/signup");
    expect(screen.queryByText("이 기기에 저장되지 않아요")).toBeNull();
  });

  it("저장소를 쓸 수 없으면 이 기기에 저장되지 않아요 문구를 보여 준다", () => {
    availableSpy.mockReturnValue(false);
    render(<GuestTopBar />);
    expect(screen.getByText("이 기기에 저장되지 않아요")).toBeTruthy();
  });

  it("서버 렌더에서는 저장소를 읽지 않고 문구를 숨긴다", () => {
    availableSpy.mockReturnValue(false);
    const html = renderToString(<GuestTopBar />);
    expect(html).not.toContain("이 기기에 저장되지 않아요");
    expect(availableSpy).not.toHaveBeenCalled();
  });
});
