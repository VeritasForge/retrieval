// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen } from "@/test/render";

const { availableSpy } = vi.hoisted(() => ({ availableSpy: vi.fn() }));
vi.mock("@/lib/guest/store", () => ({
  isGuestStorageAvailable: availableSpy,
  subscribeGuestStore: () => () => {},
}));

// next/link로 그린 앵커에는 표식을 붙여, 로그인·가입이 클라이언트 이동(Link)이 아닌 일반 <a>(전체 페이지 이동)인지 구분한다.
vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-client-nav="" {...rest}>
      {children}
    </a>
  ),
}));

import { GuestTopBar } from "./guest-top-bar";

describe("GuestTopBar", () => {
  beforeEach(() => availableSpy.mockReset().mockReturnValue(true));

  it("로그인·가입 링크는 Link가 아닌 일반 <a>라서 전체 페이지 이동으로 클라이언트 캐시와 게스트 모드 상태를 비운다", () => {
    render(<GuestTopBar />);
    for (const [name, href] of [["로그인", "/login"], ["가입", "/signup"]] as const) {
      const link = screen.getByRole("link", { name });
      expect(link.tagName).toBe("A");
      expect(link.getAttribute("href")).toBe(href);
      expect(link.hasAttribute("data-client-nav")).toBe(false);
    }
  });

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
