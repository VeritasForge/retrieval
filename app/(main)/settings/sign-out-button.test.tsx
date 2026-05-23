// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@/test/render";

// next-auth/react signOut mock
const { signOutSpy } = vi.hoisted(() => ({ signOutSpy: vi.fn() }));
vi.mock("next-auth/react", () => ({
  signOut: signOutSpy,
}));

import { SignOutButton } from "./sign-out-button";

describe("SignOutButton", () => {
  beforeEach(() => {
    signOutSpy.mockClear();
  });

  // [Happy] 버튼 렌더 + 클릭 시 signOut({ callbackUrl: "/login" }) 호출
  it("[Happy] 로그아웃 클릭 → signOut(callbackUrl /login) 호출", () => {
    render(<SignOutButton />);
    const btn = screen.getByRole("button", { name: "로그아웃" });
    expect(btn).toBeTruthy();
    fireEvent.click(btn);
    expect(signOutSpy).toHaveBeenCalledWith({ callbackUrl: "/login" });
  });

  // [Boundary] 클릭 전엔 signOut 미호출 (onClick에서만 트리거)
  it("[Boundary] 클릭 전 signOut 미호출", () => {
    render(<SignOutButton />);
    expect(signOutSpy).not.toHaveBeenCalled();
  });

  // [Error] 예외 케이스 자연 부재 사유:
  // 외부 호출(signOut)만 위임하는 순수 출력 어댑터 — 자체 분기/try-catch/IO 없음.
  // (TDD 규칙: 단순 출력 어댑터는 [Error] 케이스 자연 부재 허용, 사유 명시)
});
