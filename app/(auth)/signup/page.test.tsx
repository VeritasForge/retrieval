// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@/test/render";

// next/navigation useRouter mock
const { pushSpy } = vi.hoisted(() => ({ pushSpy: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushSpy }),
}));

// next-auth/react signIn mock — 회원가입 성공 후 자동 로그인
const { signInSpy } = vi.hoisted(() => ({ signInSpy: vi.fn() }));
vi.mock("next-auth/react", () => ({
  signIn: signInSpy,
}));

// next/link mock
vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import SignupPage from "./page";

/** 이름/이메일/비밀번호 입력 후 제출. */
function fillAndSubmit(
  name = "홍길동",
  email = "a@b.com",
  password = "pw12345678"
) {
  fireEvent.change(screen.getByLabelText(/이름/), { target: { value: name } });
  fireEvent.change(screen.getByLabelText(/이메일/), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/비밀번호/), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: /initialize|creating/i }));
}

/** fetch mock 헬퍼 — ok/status/json 본문 제어. */
function mockFetch(ok: boolean, body: unknown) {
  global.fetch = vi.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 409,
    json: () => Promise.resolve(body),
  } as Response);
}

describe("SignupPage", () => {
  beforeEach(() => {
    pushSpy.mockClear();
    signInSpy.mockReset();
    signInSpy.mockResolvedValue(undefined);
  });

  // [Happy] 정상 렌더 — 폼 필드 + 로그인 링크
  it("[Happy] 회원가입 폼 + 로그인 링크 렌더", () => {
    render(<SignupPage />);
    expect(screen.getByLabelText(/이름/)).toBeTruthy();
    expect(screen.getByLabelText(/이메일/)).toBeTruthy();
    expect(screen.getByLabelText(/비밀번호/)).toBeTruthy();
    const link = screen.getByRole("link", { name: "로그인" });
    expect(link.getAttribute("href")).toBe("/login");
  });

  // [Happy] 제출 성공 → /api/auth/signup POST + signIn + router.push("/")
  it("[Happy] 제출 성공 → signup API 호출 + 자동 로그인 + / 이동", async () => {
    mockFetch(true, { id: "u1" });
    render(<SignupPage />);
    fillAndSubmit("김철수", "kim@x.com", "abcd1234");

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "kim@x.com",
          password: "abcd1234",
          name: "김철수",
        }),
      });
    });
    await waitFor(() => {
      expect(signInSpy).toHaveBeenCalledWith("credentials", {
        email: "kim@x.com",
        password: "abcd1234",
        redirect: false,
      });
      expect(pushSpy).toHaveBeenCalledWith("/");
    });
  });

  // [Error] API가 ok=false + error 본문 → 해당 에러 메시지 표시 + signIn/push 미호출
  it("[Error] signup 실패(서버 error 본문) → 서버 메시지 표시 + 이동 안 함", async () => {
    mockFetch(false, { error: "이미 사용 중인 이메일입니다" });
    render(<SignupPage />);
    fillAndSubmit();

    expect(
      await screen.findByText(/이미 사용 중인 이메일입니다/)
    ).toBeTruthy();
    expect(signInSpy).not.toHaveBeenCalled();
    expect(pushSpy).not.toHaveBeenCalled();
    // loading 해제 검증 (page.tsx L36 setLoading(false)) — 에러 후 버튼이 다시 활성화.
    // 라벨이 "creating…"→"initialize"로 복귀하고 disabled가 풀려 재시도 가능.
    const btn = screen.getByRole("button", { name: /initialize/i });
    expect(btn.hasAttribute("disabled")).toBe(false);
  });

  // [Boundary] API가 ok=false + error 본문 없음 → 기본 메시지 fallback
  it("[Boundary] signup 실패(error 본문 없음) → 기본 메시지 fallback", async () => {
    mockFetch(false, {});
    render(<SignupPage />);
    fillAndSubmit();

    expect(await screen.findByText(/회원가입에 실패했습니다/)).toBeTruthy();
    expect(pushSpy).not.toHaveBeenCalled();
  });

  // [Boundary] 제출 직후 loading=true → 버튼 disabled + "creating…" 라벨
  it("[Boundary] 제출 직후 loading 상태 → 버튼 disabled + creating 라벨", async () => {
    let resolveFetch: (v: { ok: boolean; json: () => Promise<unknown> }) => void =
      () => {};
    global.fetch = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      })
    );
    render(<SignupPage />);
    fillAndSubmit();

    const btn = await screen.findByRole("button", { name: /creating/i });
    expect(btn.hasAttribute("disabled")).toBe(true);

    // 정리: ok=true로 resolve → signIn + push
    resolveFetch({ ok: true, json: () => Promise.resolve({}) });
    await waitFor(() => expect(pushSpy).toHaveBeenCalledWith("/"));
  });
});
