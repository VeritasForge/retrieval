// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

const { authSpy } = vi.hoisted(() => ({ authSpy: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: authSpy }));
vi.mock("./theme-selector", () => ({ ThemeSelector: () => <div data-testid="theme-selector" /> }));
vi.mock("./sign-out-button", () => ({ SignOutButton: () => <div data-testid="sign-out-button" /> }));

// next/link로 그린 앵커에는 표식을 붙여, 로그인·가입이 클라이언트 이동(Link)이 아닌 일반 <a>(전체 페이지 이동)인지 구분한다.
vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-client-nav="" {...rest}>
      {children}
    </a>
  ),
}));

import SettingsPage from "./page";

describe("SettingsPage 게스트", () => {
  it("설정 화면: 세션이 없으면 프로필과 로그아웃 대신 체험 안내와 로그인·가입 링크를 보여 주고 테마 선택은 유지한다", async () => {
    authSpy.mockResolvedValue(null);
    render(await SettingsPage());
    expect(screen.getByText("체험 중이에요")).toBeTruthy();
    expect(screen.getByRole("link", { name: "로그인" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: "가입" }).getAttribute("href")).toBe("/signup");
    expect(screen.getByTestId("theme-selector")).toBeTruthy();
    expect(screen.queryByText("프로필")).toBeNull();
    expect(screen.queryByTestId("sign-out-button")).toBeNull();
  });

  it("체험 안내의 로그인·가입 링크는 Link가 아닌 일반 <a>라서 전체 페이지 이동으로 클라이언트 캐시와 게스트 모드 상태를 비운다", async () => {
    authSpy.mockResolvedValue(null);
    render(await SettingsPage());
    for (const [name, href] of [["로그인", "/login"], ["가입", "/signup"]] as const) {
      const link = screen.getByRole("link", { name });
      expect(link.tagName).toBe("A");
      expect(link.getAttribute("href")).toBe(href);
      expect(link.hasAttribute("data-client-nav")).toBe(false);
    }
  });
});
