// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

const { authSpy } = vi.hoisted(() => ({ authSpy: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: authSpy }));
vi.mock("./theme-selector", () => ({ ThemeSelector: () => <div data-testid="theme-selector" /> }));
vi.mock("./sign-out-button", () => ({ SignOutButton: () => <div data-testid="sign-out-button" /> }));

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
});
