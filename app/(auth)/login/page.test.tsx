// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@/test/render";

// next/navigation useRouter mock — router.push("/") 검증
const { pushSpy } = vi.hoisted(() => ({ pushSpy: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushSpy }),
}));

// next-auth/react signIn mock — credentials 호출 인자/반환값 제어
const { signInSpy } = vi.hoisted(() => ({ signInSpy: vi.fn() }));
vi.mock("next-auth/react", () => ({
  signIn: signInSpy,
}));

// next/link mock — jsdom에서 anchor로 단순 렌더
vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import LoginPage from "./page";

/** 폼에 이메일/비밀번호 입력 후 제출. */
function fillAndSubmit(email = "a@b.com", password = "pw12345678") {
  fireEvent.change(screen.getByLabelText(/이메일/), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/비밀번호/), { target: { value: password } });
  // form submit (Button type=submit)
  fireEvent.click(screen.getByRole("button", { name: /enter|connecting/i }));
}

describe("LoginPage", () => {
  beforeEach(() => {
    pushSpy.mockClear();
    signInSpy.mockReset();
  });

  // [Happy] 정상 렌더 — 폼 필드 + 회원가입 링크
  it("[Happy] 로그인 폼 + 회원가입 링크 렌더", () => {
    render(<LoginPage />);
    expect(screen.getByLabelText(/이메일/)).toBeTruthy();
    expect(screen.getByLabelText(/비밀번호/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /enter/i })).toBeTruthy();
    const link = screen.getByRole("link", { name: "회원가입" });
    expect(link.getAttribute("href")).toBe("/signup");
  });

  // [Happy] 입력 후 제출 → signIn(credentials, …) 호출 + 성공 시 router.push("/")
  it("[Happy] 제출 → signIn 호출 후 성공 시 / 로 이동", async () => {
    signInSpy.mockResolvedValue({ error: undefined });
    render(<LoginPage />);
    fillAndSubmit("user@x.com", "secret123");

    await waitFor(() => {
      expect(signInSpy).toHaveBeenCalledWith("credentials", {
        email: "user@x.com",
        password: "secret123",
        redirect: false,
      });
    });
    await waitFor(() => {
      expect(pushSpy).toHaveBeenCalledWith("/");
    });
  });

  // [Boundary] 제출 중 loading=true → 버튼 비활성 + "connecting…" 라벨
  it("[Boundary] 제출 직후 loading 상태 → 버튼 disabled + connecting 라벨", async () => {
    // signIn이 즉시 resolve되지 않도록 보류 — loading 상태를 관찰
    let resolveSignIn: (v: { error?: string }) => void = () => {};
    signInSpy.mockReturnValue(
      new Promise<{ error?: string }>((resolve) => {
        resolveSignIn = resolve;
      })
    );
    render(<LoginPage />);
    fillAndSubmit();

    const btn = await screen.findByRole("button", { name: /connecting/i });
    expect(btn.hasAttribute("disabled")).toBe(true);

    // 정리: resolve로 promise 해제 → push 호출
    resolveSignIn({ error: undefined });
    await waitFor(() => expect(pushSpy).toHaveBeenCalledWith("/"));
  });

  // [Error] signIn이 error 반환 → 에러 메시지 표시 + push 미호출 + loading 해제
  it("[Error] signIn 실패 → 에러 메시지 표시 + 이동 안 함", async () => {
    signInSpy.mockResolvedValue({ error: "CredentialsSignin" });
    render(<LoginPage />);
    fillAndSubmit("bad@x.com", "wrong");

    expect(
      await screen.findByText(/이메일 또는 비밀번호가 올바르지 않습니다/)
    ).toBeTruthy();
    expect(pushSpy).not.toHaveBeenCalled();
    // loading 해제 → 버튼 다시 enter 라벨 + 활성
    const btn = screen.getByRole("button", { name: /enter/i });
    expect(btn.hasAttribute("disabled")).toBe(false);
  });

  // [Boundary] signIn이 result 없이(undefined) resolve → result?.error falsy → push("/")
  it("[Boundary] signIn이 undefined 반환 → 에러 없이 / 로 이동", async () => {
    signInSpy.mockResolvedValue(undefined);
    render(<LoginPage />);
    fillAndSubmit();
    await waitFor(() => expect(pushSpy).toHaveBeenCalledWith("/"));
  });
});

describe("LoginPage — 소셜 로그인", () => {
  beforeEach(() => {
    pushSpy.mockClear();
    signInSpy.mockReset();
  });
  afterEach(() => {
    document.cookie = "last-login-method=; max-age=0; path=/";
    window.history.replaceState(null, "", "/");
  });

  // [Happy] 카카오 버튼 + 또는 구분선이 이메일 폼 위에 렌더되고, 클릭 시 signIn("kakao")
  it("[Happy] 카카오 로그인 버튼 렌더 + 클릭 → signIn(kakao)", () => {
    render(<LoginPage />);
    expect(screen.getByText("또는")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "카카오 로그인" }));
    expect(signInSpy).toHaveBeenCalledWith("kakao", { redirectTo: "/" });
  });

  // [Boundary] 쿠키 없음 → 배지/실패 문구 없음
  it("[Boundary] 쿠키·error 없음 → 최근 사용 배지, 실패 문구 없음", () => {
    render(<LoginPage />);
    expect(screen.queryByText("최근 사용")).toBeNull();
    expect(screen.queryByText(/카카오 로그인에 실패했습니다/)).toBeNull();
  });

  // [Happy] 쿠키 email → 이메일 폼 쪽에 최근 사용 배지
  it("[Happy] 쿠키 email → 이메일 폼 안에 최근 사용 배지", () => {
    document.cookie = "last-login-method=email; path=/";
    render(<LoginPage />);
    const badge = screen.getByText("최근 사용");
    expect(badge.closest("form")).not.toBeNull();
    // 배지는 버튼 밖에 있어 버튼 이름(enter)을 오염시키지 않는다
    expect(screen.getByRole("button", { name: "▸ enter" })).toBeTruthy();
  });

  // [Happy] 쿠키 kakao → 카카오 버튼 쪽에 배지 (이메일 폼 밖)
  it("[Happy] 쿠키 kakao → 배지가 이메일 폼 밖(카카오 버튼 쪽)에 표시", () => {
    document.cookie = "last-login-method=kakao; path=/";
    render(<LoginPage />);
    const badge = screen.getByText("최근 사용");
    expect(badge.closest("form")).toBeNull();
  });

  // [Error] ?error=OAuthCallbackError → 카카오 로그인 실패 문구
  it("[Error] ?error= 있으면 카카오 로그인 실패 문구 표시", () => {
    window.history.replaceState(null, "", "/login?error=OAuthCallbackError");
    render(<LoginPage />);
    expect(
      screen.getByText("! 카카오 로그인에 실패했습니다. 다시 시도해 주세요.")
    ).toBeTruthy();
  });
});
