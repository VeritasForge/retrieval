// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@/test/render";

// @/lib/auth auth() mock — RSC가 await auth()로 세션을 읽음.
// (page는 session.user.name / .email만 소비 → DB 불필요, auth만 mock)
const { authSpy } = vi.hoisted(() => ({ authSpy: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  auth: authSpy,
}));

// 자식 client 컴포넌트 mock (각자 별도 테스트됨) — 렌더 위임만 검증
vi.mock("./theme-selector", () => ({
  ThemeSelector: () => <div data-testid="theme-selector" />,
}));
vi.mock("./sign-out-button", () => ({
  SignOutButton: () => <div data-testid="sign-out-button" />,
}));

import SettingsPage from "./page";

describe("SettingsPage (RSC async)", () => {
  beforeEach(() => {
    authSpy.mockReset();
  });

  // [Happy] 세션 있음 → 이름/이메일 표시 + 자식 컴포넌트 렌더
  it("[Happy] 세션 사용자 → 이름/이메일 + 자식 컴포넌트 렌더", async () => {
    authSpy.mockResolvedValue({
      user: { name: "홍길동", email: "hong@x.com" },
    });
    // async 서버 컴포넌트 → 호출해 UI element를 받은 뒤 render
    const ui = await SettingsPage();
    render(ui);

    expect(screen.getByText("설정")).toBeTruthy();
    expect(screen.getByText("홍길동")).toBeTruthy();
    expect(screen.getByText("hong@x.com")).toBeTruthy();
    expect(screen.getByTestId("theme-selector")).toBeTruthy();
    expect(screen.getByTestId("sign-out-button")).toBeTruthy();
  });

  // [Boundary] session=null → 게스트 체험 중: 프로필·로그아웃 대신 체험 안내 + 로그인·가입 링크, 테마는 유지
  it("[Boundary] session null → 체험 안내 + 로그인·가입 링크 (프로필/로그아웃 없음, 테마 유지)", async () => {
    authSpy.mockResolvedValue(null);
    const ui = await SettingsPage();
    render(ui);
    expect(screen.getByText("체험 중이에요")).toBeTruthy();
    expect(screen.getByRole("link", { name: "로그인" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: "가입" }).getAttribute("href")).toBe("/signup");
    expect(screen.queryByText("프로필")).toBeNull();
    expect(screen.queryByTestId("sign-out-button")).toBeNull();
    expect(screen.getByTestId("theme-selector")).toBeTruthy();
  });

  // [Boundary] session 있으나 user.name/email 누락 → "-" fallback
  it("[Boundary] user.name/email undefined → '-' fallback", async () => {
    authSpy.mockResolvedValue({ user: {} });
    const ui = await SettingsPage();
    render(ui);
    expect(screen.getAllByText("-").length).toBe(2);
  });

  // [Boundary] name만 있고 email 없음 → 이름 표시 + email만 "-"
  it("[Boundary] name만 존재 → 이름 표시 + email '-'", async () => {
    authSpy.mockResolvedValue({ user: { name: "철수", email: null } });
    const ui = await SettingsPage();
    render(ui);
    expect(screen.getByText("철수")).toBeTruthy();
    expect(screen.getAllByText("-").length).toBe(1);
  });

  // [Error] 예외 케이스 자연 부재 사유:
  // page는 auth() 결과를 표시만 함 — try-catch/throw/외부 IO 분기 없음.
  // auth()가 reject하면 Next.js error boundary로 전파(컴포넌트 책임 아님).
});
