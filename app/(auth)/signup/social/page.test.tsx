// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@/test/render";

// next/navigation useRouter mock — router.push("/") 검증
const { pushSpy } = vi.hoisted(() => ({ pushSpy: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushSpy }),
}));

// next-auth/react signOut mock — "다른 방법으로 로그인" 호출 인자 검증
const { signOutSpy } = vi.hoisted(() => ({ signOutSpy: vi.fn() }));
vi.mock("next-auth/react", () => ({
  signOut: signOutSpy,
}));

import SocialSignupPage from "./page";

/** fetch mock 헬퍼 — status로 ok 제어. */
function mockFetch(status: number, body: unknown = { ok: true }) {
  global.fetch = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

/** 이름 입력 후 제출. */
function fillAndSubmit(name = "홍길동") {
  fireEvent.change(screen.getByLabelText(/이름/), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: /confirm|saving/i }));
}

describe("SocialSignupPage", () => {
  beforeEach(() => {
    pushSpy.mockClear();
    signOutSpy.mockClear();
  });

  // [Happy] 안내 문구 + 이름 입력 + 제출 버튼 + 다른 방법 버튼 렌더
  it("[Happy] 안내 문구, 이름 입력, 제출 버튼 렌더", () => {
    render(<SocialSignupPage />);
    expect(
      screen.getByText("카카오 계정 확인이 끝났습니다. 서비스에서 사용할 이름을 입력하세요.")
    ).toBeTruthy();
    expect(screen.getByLabelText(/이름/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /confirm/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "다른 방법으로 로그인" })).toBeTruthy();
  });

  // [Happy] 제출 → POST /api/auth/signup/social { name } + 성공 시 push("/")
  it("[Happy] 제출 성공 → API 호출(올바른 body) + / 로 이동", async () => {
    mockFetch(200, { ok: true });
    render(<SocialSignupPage />);
    fillAndSubmit("김카카오");

    await waitFor(() => expect(pushSpy).toHaveBeenCalledWith("/"));
    expect(global.fetch).toHaveBeenCalledWith("/api/auth/signup/social", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "김카카오" }),
    });
  });

  // [Error] 응답 ok:false(400) → 오류 문구 + 이동 안 함 + 버튼 재활성
  it("[Error] 응답 ok:false → 오류 문구 표시 + 이동 안 함", async () => {
    mockFetch(400, { ok: false });
    render(<SocialSignupPage />);
    fillAndSubmit();

    expect(await screen.findByText(/이름을 저장하지 못했습니다/)).toBeTruthy();
    expect(pushSpy).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /confirm/i }).hasAttribute("disabled")
    ).toBe(false);
  });

  // [Error] 네트워크 오류(fetch reject) → 오류 문구 + 버튼 재활성
  it("[Error] 네트워크 오류 → 오류 문구 표시 + 이동 안 함", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("offline"));
    render(<SocialSignupPage />);
    fillAndSubmit();

    expect(await screen.findByText(/네트워크 오류/)).toBeTruthy();
    expect(pushSpy).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /confirm/i }).hasAttribute("disabled")
    ).toBe(false);
  });

  // [Boundary] 제출 중 → 버튼 disabled + saving 라벨 (중복 제출 방지)
  it("[Boundary] 제출 중 버튼 disabled + saving 라벨", async () => {
    let resolveFetch: (v: Response) => void = () => {};
    global.fetch = vi.fn().mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      })
    );
    render(<SocialSignupPage />);
    fillAndSubmit();

    const btn = await screen.findByRole("button", { name: /saving/i });
    expect(btn.hasAttribute("disabled")).toBe(true);

    resolveFetch({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) } as Response);
    await waitFor(() => expect(pushSpy).toHaveBeenCalledWith("/"));
  });

  // [Happy] 다른 방법으로 로그인 → signOut({ callbackUrl: "/login" })
  it("[Happy] 다른 방법으로 로그인 → signOut(callbackUrl /login)", () => {
    render(<SocialSignupPage />);
    fireEvent.click(screen.getByRole("button", { name: "다른 방법으로 로그인" }));
    expect(signOutSpy).toHaveBeenCalledWith({ callbackUrl: "/login" });
  });
});
