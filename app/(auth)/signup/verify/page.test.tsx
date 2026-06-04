// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@/test/render";

// ─── next/navigation mock ────────────────────────────────────────────────────
// router 객체는 안정적 참조로 고정 — 실제 next/navigation useRouter도 안정적
// 참조를 반환한다. 매 렌더 새 객체를 주면 useEffect deps가 매번 바뀌어
// 타이머가 리셋되는 등 실제 동작과 어긋난 테스트가 된다.
const { pushSpy, replaceSpy, routerMock } = vi.hoisted(() => {
  const pushSpy = vi.fn();
  const replaceSpy = vi.fn();
  return { pushSpy, replaceSpy, routerMock: { push: pushSpy, replace: replaceSpy } };
});
vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
}));

import VerifyPage from "./page";

// ─── 헬퍼 ────────────────────────────────────────────────────────────────────
function mockFetch(status: number, body: unknown = {}) {
  global.fetch = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

/** hidden OTP input에 값을 입력한다. */
function enterOtp(code: string) {
  const input = document.querySelector<HTMLInputElement>("input[autocomplete='one-time-code']");
  if (!input) throw new Error("OTP input not found");
  fireEvent.change(input, { target: { value: code } });
}

/** aria-live announce 전용 영역(sr-only + aria-live)을 찾는다. */
function getAnnounceEl() {
  return document.querySelector<HTMLElement>("p[aria-live]");
}

/** 시각 표시 영역(aria-hidden)을 찾는다. */
function getVisualTimerEl() {
  return document.querySelector<HTMLElement>("p[aria-hidden='true']");
}

// ─── 공통 setup ──────────────────────────────────────────────────────────────
beforeEach(() => {
  pushSpy.mockClear();
  replaceSpy.mockClear();
  sessionStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

// ─── 테스트 ──────────────────────────────────────────────────────────────────
describe("VerifyPage", () => {
  // ── [Boundary] sessionStorage email 부재 → /signup redirect ───────────────
  it("[Boundary] sessionStorage email 부재 → router.replace('/signup')", async () => {
    // email 없이 렌더
    render(<VerifyPage />);

    await waitFor(() => {
      expect(replaceSpy).toHaveBeenCalledWith("/signup");
    });
  });

  // ── [Happy] 6자리 입력 → 자동 /verify → verified:true → push("/") ──────────
  it("[Happy] 6자리 입력 → /verify 호출 → verified:true → push('/')", async () => {
    sessionStorage.setItem("signupEmail", "test@example.com");
    mockFetch(200, { ok: true, verified: true });

    render(<VerifyPage />);

    // 마운트 후 email 표시 대기
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    enterOtp("123456");

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/auth/signup/verify",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ email: "test@example.com", code: "123456" }),
        })
      );
    });

    await waitFor(() => {
      expect(pushSpy).toHaveBeenCalledWith("/");
    });
  });

  // ── [Boundary] loginRequired → /login redirect ────────────────────────────
  it("[Boundary] verified:true + loginRequired → /login으로 redirect", async () => {
    sessionStorage.setItem("signupEmail", "lr@example.com");
    mockFetch(200, { ok: true, verified: true, loginRequired: true });

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    enterOtp("654321");

    await waitFor(() => {
      expect(screen.getByText(/이메일 인증이 완료되었습니다\. 다시 로그인해주세요/)).toBeTruthy();
    });

    // setTimeout(1500ms) 대기 — real timers 사용
    await new Promise((r) => setTimeout(r, 1600));
    await waitFor(() => {
      expect(pushSpy).toHaveBeenCalledWith("/login");
    });
  });

  // ── [Boundary] verified:false 1회 메시지 ──────────────────────────────────
  it("[Boundary] verified:false 1회 → '코드가 일치하지 않습니다' (클라 카운트)", async () => {
    sessionStorage.setItem("signupEmail", "fail@example.com");
    mockFetch(200, { ok: true, verified: false });

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    enterOtp("000000");

    await waitFor(() => {
      expect(screen.getByText(/코드가 일치하지 않습니다/)).toBeTruthy();
    });

    // 서버 body로 분기 안 함 — "남은 시도" 메시지 없음
    expect(screen.queryByText(/남은 시도가 적습니다/)).toBeNull();
  });

  // ── [Boundary] verified:false 2회 메시지 ──────────────────────────────────
  it("[Boundary] verified:false 2회 → '남은 시도가 적습니다' 메시지", async () => {
    sessionStorage.setItem("signupEmail", "fail2@example.com");
    mockFetch(200, { ok: true, verified: false });

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    // 1회
    enterOtp("000000");
    await waitFor(() => expect(screen.getByText(/코드가 일치하지 않습니다/)).toBeTruthy());

    // 2회
    enterOtp("111111");
    await waitFor(() => {
      expect(screen.getByText(/남은 시도가 적습니다/)).toBeTruthy();
    });
  });

  // ── [Boundary] verified:false 3회 메시지 ──────────────────────────────────
  it("[Boundary] verified:false 3회 → '3회 잘못 입력' 메시지", async () => {
    sessionStorage.setItem("signupEmail", "fail3@example.com");
    mockFetch(200, { ok: true, verified: false });

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    enterOtp("000000");
    await waitFor(() => expect(screen.getByText(/코드가 일치하지 않습니다/)).toBeTruthy());

    enterOtp("111111");
    await waitFor(() => expect(screen.getByText(/남은 시도가 적습니다/)).toBeTruthy());

    enterOtp("222222");
    await waitFor(() => {
      expect(screen.getByText(/3회 잘못 입력하셨습니다/)).toBeTruthy();
    });
  });

  // ── [Boundary] 6칸 완성 시 입력/재전송 disabled ───────────────────────────
  it("[Boundary] 6자리 입력 후 loading 중 OTP input + 재전송 버튼 disabled", async () => {
    sessionStorage.setItem("signupEmail", "dis@example.com");

    let resolveFetch!: (v: unknown) => void;
    global.fetch = vi.fn().mockReturnValue(
      new Promise((r) => {
        resolveFetch = r;
      })
    );

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    enterOtp("123456");

    // loading 중: OTP hidden input disabled
    await waitFor(() => {
      const otpInput = document.querySelector<HTMLInputElement>(
        "input[autocomplete='one-time-code']"
      );
      expect(otpInput?.disabled).toBe(true);
    });

    // 재전송 버튼 disabled
    const resendBtn = screen.getByRole("button", { name: /새 코드 받기/i });
    expect(resendBtn.hasAttribute("disabled")).toBe(true);

    // 정리: 200으로 resolve
    resolveFetch({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ ok: true, verified: true }),
    });
    await waitFor(() => expect(pushSpy).toHaveBeenCalledWith("/"));
  });

  // ── [Boundary] 재전송 클릭 → /resend 호출 + 60s 카운트다운 + 버튼 disabled ─
  it("[Boundary] 재전송 클릭 → /resend 호출 + 카운트다운 + 버튼 disabled", async () => {
    sessionStorage.setItem("signupEmail", "resend@example.com");
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    } as Response);

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    const resendBtn = screen.getByRole("button", { name: /새 코드 받기/i });

    await act(async () => {
      fireEvent.click(resendBtn);
    });

    // /resend 호출 — Content-Type: application/json 헤더 필수.
    // (resend route의 assertSameOriginJsonRequest가 이 헤더를 강제하므로, 누락 시
    //  CSRF 가드가 403을 반환해 재전송이 조용히 실패한다. 이 assertion으로 계약을 고정.)
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/auth/signup/resend",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({ "Content-Type": "application/json" }),
        })
      );
    });

    // 버튼 disabled + 카운트다운 텍스트
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /재전송 대기/i }).hasAttribute("disabled")
      ).toBe(true);
    });
  });

  // ── [Boundary] 이메일 수정 → sessionStorage clear + /signup ─────────────
  it("[Boundary] 이메일 수정 → sessionStorage.removeItem + push('/signup')", async () => {
    sessionStorage.setItem("signupEmail", "edit@example.com");

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    const editBtn = screen.getByRole("button", { name: /이메일 수정하기/i });
    fireEvent.click(editBtn);

    expect(sessionStorage.getItem("signupEmail")).toBeNull();
    expect(pushSpy).toHaveBeenCalledWith("/signup");
  });

  // ── [Error] /verify 네트워크 실패 → 에러 처리 (입력 재활성화) ────────────
  it("[Error] /verify 네트워크 실패 → 에러 메시지 + 입력 재활성화", async () => {
    sessionStorage.setItem("signupEmail", "neterr@example.com");
    global.fetch = vi.fn().mockRejectedValue(new Error("Network Error"));

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    enterOtp("999999");

    await waitFor(() => {
      expect(screen.getByText(/네트워크 오류/i)).toBeTruthy();
    });

    // 입력 재활성화
    const otpInput = document.querySelector<HTMLInputElement>(
      "input[autocomplete='one-time-code']"
    );
    expect(otpInput?.disabled).toBe(false);

    // push 미호출
    expect(pushSpy).not.toHaveBeenCalled();
  });

  // ── [Error] 만료 타이머 → 만료 메시지 (fake timers 사용) ──────────────────
  it("[Error] 10분 후 타이머 만료 → '코드가 만료되었습니다' 표시", async () => {
    sessionStorage.setItem("signupEmail", "exp@example.com");

    vi.useFakeTimers();
    try {
      render(<VerifyPage />);

      // useEffect/state 업데이트를 flush
      await act(async () => {
        // 비동기 상태 업데이트 대기
      });

      // 10분 경과 — 토막 진행(10초 x 60회). 매 act 경계에서 타이머가
      // 리셋되지 않아야 만료에 도달한다(타이머 리셋 회귀 가드).
      for (let i = 0; i < 60; i++) {
        await act(async () => {
          vi.advanceTimersByTime(10_000);
        });
      }

      expect(screen.getByText(/코드가 만료되었습니다/)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  // ── [Boundary] I-1: 2분 이상 구간 — 시각 표시 매초 갱신 / announce 10초 단위 ─
  it("[Boundary] 2분 이상 구간: 시각 표시는 매초, aria-live announce는 10초 단위", async () => {
    sessionStorage.setItem("signupEmail", "tmr@example.com");

    vi.useFakeTimers();
    try {
      render(<VerifyPage />);
      await act(async () => {});

      // 초기 600초 = 10:00, 2분 이상 → aria-live="polite"
      const announce = getAnnounceEl();
      const visual = getVisualTimerEl();
      expect(announce?.getAttribute("aria-live")).toBe("polite");
      expect(visual?.textContent).toContain("10:00");
      expect(announce?.textContent).toContain("10:00 남음");

      // 5초 경과: 시각은 09:55로 갱신, announce는 여전히 10:00 (10초 단위 미도달)
      await act(async () => { vi.advanceTimersByTime(5_000); });
      expect(getVisualTimerEl()?.textContent).toContain("09:55");
      expect(getAnnounceEl()?.textContent).toContain("10:00 남음");

      // 추가 5초(총 10초) 경과: announce가 09:50으로 갱신
      await act(async () => { vi.advanceTimersByTime(5_000); });
      expect(getVisualTimerEl()?.textContent).toContain("09:50");
      expect(getAnnounceEl()?.textContent).toContain("09:50 남음");
    } finally {
      vi.useRealTimers();
    }
  });

  // ── [Boundary] I-1: 2분 미만 구간 — aria-live="off" + 매초 "N초 남음" ──────
  it("[Boundary] 2분 미만 구간: aria-live='off' + 매초 'N초 남음' 갱신", async () => {
    sessionStorage.setItem("signupEmail", "tmr2@example.com");

    vi.useFakeTimers();
    try {
      render(<VerifyPage />);
      await act(async () => {});

      // 480초 경과 → 남은 120초(2:00). 2분 경계: timerSeconds=120은 아직 polite
      // 481초 경과 → 119초(2분 미만) → off + "119초 남음"
      await act(async () => { vi.advanceTimersByTime(481_000); });
      const announce = getAnnounceEl();
      expect(announce?.getAttribute("aria-live")).toBe("off");
      expect(announce?.textContent).toContain("119초 남음");
      expect(getVisualTimerEl()?.textContent).toContain("119초 남음");

      // 1초 더 경과: 118초 남음 (매초 갱신)
      await act(async () => { vi.advanceTimersByTime(1_000); });
      expect(getAnnounceEl()?.textContent).toContain("118초 남음");
    } finally {
      vi.useRealTimers();
    }
  });

  // ── [Boundary] M-3: 같은 digits 6자리 완성 시 /verify 중복 호출 방지 ────────
  it("[Boundary] 6자리 완성 시 /verify는 1회만 호출 (중복 submit 가드)", async () => {
    sessionStorage.setItem("signupEmail", "dup@example.com");

    let resolveFetch!: (v: unknown) => void;
    const fetchSpy = vi.fn().mockReturnValue(
      new Promise((r) => {
        resolveFetch = r;
      })
    );
    global.fetch = fetchSpy;

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    // 6자리 입력 — useEffect가 자동 submit 트리거
    enterOtp("123456");

    // 동일 digits로 onChange가 한 번 더 발생해도(예: paste 재발화) 중복 호출 안 됨
    enterOtp("123456");

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    // 정리
    resolveFetch({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ ok: true, verified: true }),
    });
    await waitFor(() => expect(pushSpy).toHaveBeenCalledWith("/"));
  });

  // ── [Happy] M-1: verified:true → push('/') 직전 loading 해제 (정합성) ──────
  it("[Happy] verified:true → push('/') + loading 해제(버튼 enabled 복귀)", async () => {
    sessionStorage.setItem("signupEmail", "ok@example.com");
    mockFetch(200, { ok: true, verified: true });

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    enterOtp("123456");

    await waitFor(() => expect(pushSpy).toHaveBeenCalledWith("/"));

    // loading 해제 — "확인 중…" 스피너 사라짐
    expect(screen.queryByText(/확인 중/)).toBeNull();
  });

  // ── [Boundary] 서버 body로 메시지 분기 안 함 (클라 카운트만) ──────────────
  it("[Boundary] 서버가 verified:false만 반환 → 클라 카운트로만 메시지 결정", async () => {
    sessionStorage.setItem("signupEmail", "count@example.com");

    // 서버가 verified:false + 임의 message body 반환
    mockFetch(200, { ok: true, verified: false, message: "서버에서 온 메시지" });

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    enterOtp("123456");

    await waitFor(() => {
      // 클라 카운트 1회 메시지만 표시
      expect(screen.getByText(/코드가 일치하지 않습니다/)).toBeTruthy();
      // 서버 body 메시지는 렌더링 안 함
      expect(screen.queryByText(/서버에서 온 메시지/)).toBeNull();
    });
  });

  // ── [Boundary] 이메일 마스킹 표시 확인 ──────────────────────────────────
  it("[Boundary] email 있으면 마스킹하여 표시 ('ab***@domain')", async () => {
    sessionStorage.setItem("signupEmail", "abcdef@test.com");

    render(<VerifyPage />);

    await waitFor(() => {
      expect(screen.getByText(/ab\*\*\*@test\.com/)).toBeTruthy();
    });
  });

  // ── [Boundary] /verify HTTP 오류(non-200) → 에러 메시지 + 재활성화 ──────
  it("[Boundary] /verify 500 응답 → 네트워크 에러 처리 + 입력 재활성화", async () => {
    sessionStorage.setItem("signupEmail", "http500@example.com");
    mockFetch(500, {});

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    enterOtp("777777");

    await waitFor(() => {
      expect(screen.getByText(/네트워크 오류/i)).toBeTruthy();
    });

    const otpInput = document.querySelector<HTMLInputElement>(
      "input[autocomplete='one-time-code']"
    );
    expect(otpInput?.disabled).toBe(false);
  });

  // ── [Boundary] 재전송 setInterval 콜백 — 카운트다운 tick + 종료 ──────────
  // 라인 213-219: setResendCooldown 콜백(prev <= 1 분기)을 커버.
  // vi.useFakeTimers()는 render 전에 설정하고, 초기 자동-제출 useEffect가 없는
  // '이메일 없음' 상태를 피하기 위해 sessionStorage를 먼저 설정한다.
  it("[Boundary] 재전송 쿨다운 setInterval tick — prev<=1 시 clearInterval+0 반환", async () => {
    sessionStorage.setItem("signupEmail", "tick@example.com");
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    } as Response);

    vi.useFakeTimers({ shouldAdvanceTime: true });

    render(<VerifyPage />);

    // shouldAdvanceTime: true이므로 실제 시간은 흐름 — waitFor가 동작
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    const resendBtn = screen.getByRole("button", { name: /새 코드 받기/i });
    await act(async () => {
      fireEvent.click(resendBtn);
    });

    // 쿨다운(60초) + 1 tick — prev<=1 분기(0 반환 + clearInterval) 커버
    await act(async () => {
      vi.advanceTimersByTime(61 * 1000);
    });

    // 쿨다운이 0이 되면 버튼이 다시 활성화됨
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /새 코드 받기/i }).hasAttribute("disabled")).toBe(false);
    });
  });

  // ── [Boundary] maskEmail: @ 없는 이메일 → as-is 반환 ─────────────────────
  // 라인 16: if (!domain) return email — @ 없는 이메일 방어 코드 커버
  it("[Boundary] maskEmail: @가 없는 이메일이면 원본 반환", async () => {
    sessionStorage.setItem("signupEmail", "nodomainemail");
    mockFetch(200, {});

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    // maskEmail("nodomainemail") → split('@') = ["nodomainemail", undefined] → !domain → return as-is
    // 렌더된 이메일 표시 영역에 원본 값이 그대로 나타남
    expect(screen.getByText("nodomainemail")).toBeTruthy();
  });

  // ── [Boundary] loading 중 재전송 클릭 → 즉시 return ─────────────────────
  // 라인 202: if (resendCooldown > 0 || loading) return — loading=true 분기 커버
  it("[Boundary] loading 중 재전송 클릭 → handleResend 조기 반환 (resend 미발송)", async () => {
    sessionStorage.setItem("signupEmail", "loading@example.com");
    // fetch를 느리게 — 6자리 입력 후 loading=true 상태가 유지되는 동안 재전송 클릭
    let resolveVerify!: (v: Response) => void;
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("verify")) {
        return new Promise<Response>((res) => { resolveVerify = res; });
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) } as Response);
    });

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    // 6자리 입력 → loading=true 진입
    enterOtp("123456");
    // loading=true 상태가 됨

    // 재전송 버튼을 클릭 — loading=true이므로 handleResend가 조기 return
    const resendBtn = document.querySelector<HTMLButtonElement>("button[disabled]");
    if (resendBtn) {
      fireEvent.click(resendBtn);
    }

    // fetch는 verify 1회만 호출됨 (resend 미호출)
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0]).toContain("verify");

    // cleanup: pending promise 해소
    resolveVerify({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, verified: false }) } as Response);
  });

  // ── [Boundary] submittingRef.current=true 시 중복 submit 방지 ─────────────
  // 라인 144: if (submittingRef.current) return — 이미 제출 중 분기 커버
  it("[Boundary] 이미 제출 중인 상태에서 OTP 재변경 → 중복 submit 없음 (submittingRef guard)", async () => {
    sessionStorage.setItem("signupEmail", "submit-guard@example.com");
    let callCount = 0;
    global.fetch = vi.fn().mockImplementation(() => {
      callCount++;
      // 느린 응답 — submitting 중 상태 유지
      return new Promise<Response>((res) =>
        setTimeout(() => res({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, verified: false }) } as Response), 200)
      );
    });

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    // 6자리 입력 — 첫 번째 submit (submittingRef.current = false → run() 진입)
    enterOtp("111111");

    // 즉시 동일 6자리 재입력 시도 — submittingRef.current = true → 두 번째 submit 방지
    // digits 변경은 setDigits를 통해 useEffect를 다시 트리거하나, submittingRef guard에 걸림
    const otpInput = document.querySelector<HTMLInputElement>("input[autocomplete='one-time-code']");
    if (otpInput) {
      fireEvent.change(otpInput, { target: { value: "111111" } });
    }

    // 충분한 시간 대기
    await new Promise((r) => setTimeout(r, 300));

    // fetch는 1회만 호출됨 (중복 제출 없음)
    expect(callCount).toBe(1);
  });

  // ── [Boundary] OTP overlay 클릭 → hidden input focus ─────────────────────
  // 라인 239: handleOverlayClick → hiddenInputRef.current?.focus()
  it("[Boundary] OTP 셀 overlay(aria-hidden div) 클릭 → hidden input에 focus 이동", async () => {
    sessionStorage.setItem("signupEmail", "overlay@example.com");
    mockFetch(200, {});

    render(<VerifyPage />);
    await waitFor(() => expect(screen.getByText(/코드 발송/i)).toBeTruthy());

    const otpInput = document.querySelector<HTMLInputElement>(
      "input[autocomplete='one-time-code']"
    );
    expect(otpInput).toBeTruthy();

    // aria-hidden div (시각 6칸 오버레이) — page.tsx에서 aria-hidden="true" + onClick={handleOverlayClick}
    const overlayDiv = document.querySelector<HTMLElement>('div[aria-hidden="true"]');
    expect(overlayDiv).toBeTruthy();

    const focusSpy = vi.spyOn(otpInput!, "focus");
    fireEvent.click(overlayDiv!);
    expect(focusSpy).toHaveBeenCalled();
    focusSpy.mockRestore();
  });
});
