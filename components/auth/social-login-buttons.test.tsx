// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@/test/render";

const { signInSpy } = vi.hoisted(() => ({ signInSpy: vi.fn() }));
vi.mock("next-auth/react", () => ({
  signIn: signInSpy,
}));

import { SocialLoginButtons, OrDivider } from "./social-login-buttons";

describe("SocialLoginButtons", () => {
  beforeEach(() => {
    signInSpy.mockReset();
  });

  // [Happy] 카카오 버튼 클릭 → signIn("kakao", { redirectTo: "/" })
  it("[Happy] 카카오 로그인 클릭 → signIn(kakao, redirectTo /)", () => {
    render(<SocialLoginButtons />);
    fireEvent.click(screen.getByRole("button", { name: "카카오 로그인" }));
    expect(signInSpy).toHaveBeenCalledWith("kakao", { redirectTo: "/" });
  });

  // [Happy] 카카오 디자인 가이드 규격 — 배경 #FEE500, 레이블 85% 검정, 반경 12px, 심볼 #000000
  it("[Happy] 카카오 버튼이 디자인 가이드 규격을 따른다", () => {
    render(<SocialLoginButtons />);
    const btn = screen.getByRole("button", { name: "카카오 로그인" });
    expect(btn.className).toContain("bg-[#FEE500]");
    expect(btn.className).toContain("text-[rgba(0,0,0,0.85)]");
    expect(btn.className).toContain("rounded-[12px]");
    const symbol = btn.querySelector("svg");
    expect(symbol).not.toBeNull();
    expect(symbol?.getAttribute("aria-hidden")).toBe("true");
    expect(symbol?.querySelector("path")?.getAttribute("fill")).toBe("#000000");
  });

  // [Happy] lastMethod=kakao → 최근 사용 배지 표시
  it("[Happy] lastMethod kakao → 최근 사용 배지 표시", () => {
    render(<SocialLoginButtons lastMethod="kakao" />);
    expect(screen.getByText("최근 사용")).toBeTruthy();
  });

  // [Boundary] 배지는 버튼 이름에 섞이지 않는다 (버튼 이름은 항상 "카카오 로그인")
  it("[Boundary] 배지가 있어도 버튼 이름은 카카오 로그인", () => {
    render(<SocialLoginButtons lastMethod="kakao" />);
    expect(screen.getByRole("button", { name: "카카오 로그인" })).toBeTruthy();
  });

  // [Boundary] lastMethod=email → 카카오 버튼에는 배지 없음
  it("[Boundary] lastMethod email → 배지 없음", () => {
    render(<SocialLoginButtons lastMethod="email" />);
    expect(screen.queryByText("최근 사용")).toBeNull();
  });

  // [Boundary] lastMethod 생략/null → 배지 없음
  it("[Boundary] lastMethod 없음/null → 배지 없음", () => {
    const { rerender } = render(<SocialLoginButtons />);
    expect(screen.queryByText("최근 사용")).toBeNull();
    rerender(<SocialLoginButtons lastMethod={null} />);
    expect(screen.queryByText("최근 사용")).toBeNull();
  });
});

describe("OrDivider", () => {
  // [Happy] 구분선에 "또는" 문구
  it("[Happy] 또는 문구 렌더", () => {
    render(<OrDivider />);
    expect(screen.getByText("또는")).toBeTruthy();
  });
});
