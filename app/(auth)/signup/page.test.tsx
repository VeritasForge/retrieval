// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@/test/render";

// next/navigation useRouter mock
const { pushSpy } = vi.hoisted(() => ({ pushSpy: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushSpy }),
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

/** fetch mock 헬퍼 — status/ok 제어. */
function mockFetch(status: number, body: unknown = { ok: true }) {
  global.fetch = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

describe("SignupPage", () => {
  beforeEach(() => {
    pushSpy.mockClear();
    sessionStorage.clear();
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

  // [Happy] 폼 작성+제출 → /signup/start fetch 호출(올바른 body) + 200 → sessionStorage signupEmail 설정 + router.push("/signup/verify")
  it("[Happy] 제출 성공 → /signup/start 호출 + sessionStorage email 저장 + /signup/verify 이동", async () => {
    mockFetch(200, { ok: true });
    render(<SignupPage />);
    fillAndSubmit("김철수", "kim@x.com", "abcd1234");

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith("/api/auth/signup/start", {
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
      expect(sessionStorage.getItem("signupEmail")).toBe("kim@x.com");
      expect(pushSpy).toHaveBeenCalledWith("/signup/verify");
    });

    // 비밀번호가 sessionStorage에 저장 안 됨 검증
    expect(sessionStorage.getItem("signupPassword")).toBeNull();
  });

  // [Boundary] 400 → "입력값을 확인해주세요" 표시, push 안 함
  it("[Boundary] 400 응답 → '입력값을 확인해주세요' 표시 + push 미호출", async () => {
    mockFetch(400);
    render(<SignupPage />);
    fillAndSubmit();

    expect(await screen.findByText(/입력값을 확인해주세요/)).toBeTruthy();
    expect(pushSpy).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("signupEmail")).toBeNull();
  });

  // [Boundary] 403 → 해당 메시지 표시, push 안 함
  it("[Boundary] 403 응답 → 거부 메시지 표시 + push 미호출", async () => {
    mockFetch(403);
    render(<SignupPage />);
    fillAndSubmit();

    expect(
      await screen.findByText(/요청이 거부되었습니다\. 새로고침 후 다시 시도하세요/)
    ).toBeTruthy();
    expect(pushSpy).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("signupEmail")).toBeNull();
  });

  // [Error] 500/!res.ok → "잠시 후 다시 시도해주세요" + loading 해제 + push 미호출
  it("[Error] 500 응답 → '잠시 후 다시 시도해주세요' 표시 + loading 해제 + push 미호출", async () => {
    mockFetch(500, {});
    render(<SignupPage />);
    fillAndSubmit();

    expect(await screen.findByText(/잠시 후 다시 시도해주세요/)).toBeTruthy();
    expect(pushSpy).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("signupEmail")).toBeNull();

    // loading 해제 검증 — 버튼이 initialize 라벨로 복귀 + 활성화
    const btn = screen.getByRole("button", { name: /initialize/i });
    expect(btn.hasAttribute("disabled")).toBe(false);
  });

  // [Boundary] loading 중 버튼 disabled
  it("[Boundary] 제출 직후 loading 상태 → 버튼 disabled + creating 라벨", async () => {
    let resolveFetch!: (v: { ok: boolean; status: number; json: () => Promise<unknown> }) => void;
    global.fetch = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      })
    );
    render(<SignupPage />);
    fillAndSubmit();

    const btn = await screen.findByRole("button", { name: /creating/i });
    expect(btn.hasAttribute("disabled")).toBe(true);

    // 정리: 200으로 resolve → push 호출
    resolveFetch({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) });
    await waitFor(() => expect(pushSpy).toHaveBeenCalledWith("/signup/verify"));
  });

  // [Error] fetch reject(네트워크) → 에러 메시지 + loading 해제
  it("[Error] 네트워크 오류(fetch reject) → 에러 메시지 표시 + loading 해제", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("Network Error"));
    render(<SignupPage />);
    fillAndSubmit();

    expect(await screen.findByText(/네트워크 오류/)).toBeTruthy();
    expect(pushSpy).not.toHaveBeenCalled();

    // loading 해제 검증 — 버튼이 initialize 라벨로 복귀 + 활성화
    const btn = screen.getByRole("button", { name: /initialize/i });
    expect(btn.hasAttribute("disabled")).toBe(false);
  });

  // [Error] 비밀번호가 sessionStorage에 저장 안 됨 — 네트워크 에러 시에도
  it("[Error] 네트워크 에러 후에도 비밀번호가 sessionStorage에 없음", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("Network Error"));
    render(<SignupPage />);
    fillAndSubmit("테스트", "test@x.com", "secret1234");

    await screen.findByText(/네트워크 오류/);
    expect(sessionStorage.getItem("signupPassword")).toBeNull();
    expect(sessionStorage.getItem("signupEmail")).toBeNull();
  });
});

describe("SignupPage — 소셜 가입", () => {
  // [Happy] 카카오 버튼 + 또는 구분선 렌더
  it("[Happy] 카카오 로그인 버튼 + 또는 구분선 렌더", () => {
    render(<SignupPage />);
    expect(screen.getByRole("button", { name: "카카오 로그인" })).toBeTruthy();
    expect(screen.getByText("또는")).toBeTruthy();
  });

  // [Boundary] 가입 화면에서는 최근 로그인 쿠키가 있어도 배지를 표시하지 않는다
  it("[Boundary] 쿠키 kakao여도 최근 사용 배지 미표시", () => {
    document.cookie = "last-login-method=kakao; path=/";
    try {
      render(<SignupPage />);
      expect(screen.queryByText("최근 사용")).toBeNull();
    } finally {
      document.cookie = "last-login-method=; max-age=0; path=/";
    }
  });
});
