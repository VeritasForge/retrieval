"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// ─── 상수 ────────────────────────────────────────────────────────────────────
const OTP_LENGTH = 6;
const TIMER_INITIAL_SECONDS = 10 * 60; // 10분
const RESEND_COOLDOWN_SECONDS = 60;

// ─── 이메일 마스킹 헬퍼 ──────────────────────────────────────────────────────
function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return email;
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

// ─── 타이머 포맷 헬퍼 ────────────────────────────────────────────────────────
function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// ─── 에러 메시지 헬퍼 (클라이언트 카운트 기반) ──────────────────────────────
function getVerifyErrorMessage(failCount: number): string {
  if (failCount === 1) return "코드가 일치하지 않습니다";
  if (failCount === 2) return "코드가 일치하지 않습니다. 남은 시도가 적습니다";
  return "3회 잘못 입력하셨습니다. 새 코드를 요청하세요. 코드를 다시 확인해주세요";
}

// ─── 컴포넌트 ─────────────────────────────────────────────────────────────────
export default function SignupVerifyPage() {
  const router = useRouter();

  // 마운트 여부 (SSR skeleton → hydration 후 email 읽기)
  const [mounted, setMounted] = useState(false);
  const [email, setEmail] = useState<string | null>(null);

  // OTP 입력
  const [digits, setDigits] = useState("");
  const hiddenInputRef = useRef<HTMLInputElement>(null);
  // 자동 submit 중복 방지 가드 — React 배치 지연으로 같은 digits에 /verify가
  // 2번 호출되어 strike(failCount)가 이중 증가하는 것을 막는다 (M-3).
  const submittingRef = useRef(false);

  // 상태 머신
  const [loading, setLoading] = useState(false);
  const [failCount, setFailCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [expired, setExpired] = useState(false);
  const [networkError, setNetworkError] = useState(false);
  const [loginRequired, setLoginRequired] = useState(false);

  // 타이머
  // - timerSeconds: 시각 표시(MM:SS / N초 남음)용. 매초 갱신.
  // - announceText: 스크린리더 aria-live 발화용. 2분 이상 구간은 10초 단위로만 갱신
  //   (매초 발화 방지, spec §7-2). 2분 미만 구간은 aria-live="off"라 발화 안 함.
  const [timerSeconds, setTimerSeconds] = useState(TIMER_INITIAL_SECONDS);
  const [announceText, setAnnounceText] = useState("");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // 재전송 쿨다운
  const [resendCooldown, setResendCooldown] = useState(0);
  const resendRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── 타이머 시작 ──────────────────────────────────────────────────────────
  // 남은 초는 ref로 추적하고, 매 tick마다 명시적으로 state를 갱신한다.
  // (setState updater 안에서 다른 setState를 호출하지 않도록 부작용 분리)
  const secondsLeftRef = useRef(TIMER_INITIAL_SECONDS);
  const startTimer = useCallback((seconds: number) => {
    if (timerRef.current) clearInterval(timerRef.current);
    secondsLeftRef.current = seconds;
    setTimerSeconds(seconds);
    setAnnounceText(`${formatTimer(seconds)} 남음`);
    timerRef.current = setInterval(() => {
      const next = secondsLeftRef.current - 1;
      secondsLeftRef.current = next;

      if (next <= 0) {
        clearInterval(timerRef.current!);
        timerRef.current = null;
        setTimerSeconds(0);
        setExpired(true);
        setAnnounceText("");
        return;
      }

      // 시각 표시는 매초 갱신
      setTimerSeconds(next);

      // aria-live 발화 텍스트 갱신 (시각 표시와 분리)
      // - 2분 이상: 10초 단위로만 갱신해 polite 영역 매초 발화 방지
      // - 2분 미만: 매초 갱신하되 영역이 aria-live="off"라 실제 발화 안 함
      if (next >= 2 * 60) {
        if (next % 10 === 0) setAnnounceText(`${formatTimer(next)} 남음`);
      } else {
        setAnnounceText(`${next}초 남음`);
      }
    }, 1000);
  }, []);

  // ── hydration 후 sessionStorage 읽기 (mount-only) ─────────────────────────
  // SSR hydration 패턴: client 환경 감지 후 sessionStorage를 1회만 읽고
  // 타이머를 시작한다. 의도적 mount-only effect — router/startTimer가
  // 재평가돼도 타이머가 리셋되지 않도록 deps를 비우고 ref로 최신 router를 참조.
  const routerRef = useRef(router);
  routerRef.current = router;
  useEffect(() => {
    setMounted(true);
    const stored = sessionStorage.getItem("signupEmail");
    if (!stored) {
      routerRef.current.replace("/signup");
      return;
    }
    setEmail(stored);
    startTimer(TIMER_INITIAL_SECONDS);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (resendRef.current) clearInterval(resendRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── OTP 변경 핸들러 ──────────────────────────────────────────────────────
  const handleOtpChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH);
      setDigits(raw);
      setErrorMsg("");
      setNetworkError(false);
    },
    []
  );

  // ── 자동 /verify 호출 (6자리 완성 시) ────────────────────────────────────
  useEffect(() => {
    if (digits.length !== OTP_LENGTH || loading || !email || expired) return;
    // 중복 submit 가드 (M-3): 이미 실행 중이면 즉시 return
    /* v8 ignore next -- 방어 코드: loading=true이면 이미 위 조건에서 걸리고, ref race는 테스트 재현 불가 */
    if (submittingRef.current) return;

    const run = async () => {
      submittingRef.current = true;
      setLoading(true);
      setErrorMsg("");
      setNetworkError(false);
      try {
        const res = await fetch("/api/auth/signup/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, code: digits }),
        });

        if (!res.ok) {
          setDigits("");
          setLoading(false);
          setNetworkError(true);
          return;
        }

        const data = (await res.json()) as {
          ok: boolean;
          verified: boolean;
          loginRequired?: boolean;
        };

        if (data.verified) {
          setLoading(false); // router.push 전 상태 정합성 (loginRequired 분기와 일관)
          if (data.loginRequired) {
            setLoginRequired(true);
            setTimeout(() => router.push("/login"), 1500);
          } else {
            router.push("/");
          }
          return;
        }

        // verified:false → 클라이언트 카운트 기반 메시지
        const nextFail = failCount + 1;
        setFailCount(nextFail);
        setErrorMsg(getVerifyErrorMessage(nextFail));
        setDigits("");
        setLoading(false);
      } catch {
        setDigits("");
        setLoading(false);
        setNetworkError(true);
      } finally {
        submittingRef.current = false;
      }
    };

    run();
  }, [digits, loading, email, expired, failCount, router]);

  // ── 재전송 ──────────────────────────────────────────────────────────────
  const handleResend = useCallback(async () => {
    /* v8 ignore next -- loading 분기: loading=true이면 버튼이 disabled → 이 경로 도달 불가 (방어 코드) */
    if (resendCooldown > 0 || loading) return;

    // 낙관적 UI: 즉시 cooldown 시작
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    setDigits("");
    setFailCount(0);
    setErrorMsg("");
    setExpired(false);
    startTimer(TIMER_INITIAL_SECONDS);

    resendRef.current = setInterval(() => {
      setResendCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(resendRef.current!);
          resendRef.current = null;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    try {
      // resend route는 assertSameOriginJsonRequest로 Content-Type: application/json을
      // 강제한다(body는 읽지 않고 attemptId 쿠키만 사용). 헤더 누락 시 CSRF 가드가
      // 403을 반환해 재전송이 조용히 실패하므로 start/verify fetch와 동일하게 헤더를 명시한다.
      await fetch("/api/auth/signup/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      // 응답은 항상 generic 200 → 무시
    } catch {
      // 낙관적 처리: 실패해도 카운트다운 유지
    }
  }, [resendCooldown, loading, startTimer]);

  // ── 이메일 수정 ──────────────────────────────────────────────────────────
  const handleEditEmail = useCallback(() => {
    sessionStorage.removeItem("signupEmail");
    router.push("/signup");
  }, [router]);

  // ── OTP overlay 클릭 시 hidden input 포커스 ──────────────────────────────
  const handleOverlayClick = useCallback(() => {
    hiddenInputRef.current?.focus();
  }, []);

  // ── 2분 경계 aria-live 전환 ───────────────────────────────────────────────
  const isUnder2Min = timerSeconds < 2 * 60;
  const timerAriaLive = isUnder2Min ? ("off" as const) : ("polite" as const);
  // 2분 이상: 10초 단위(aria-live=polite), 2분 미만: 1초 단위(aria-live=off)
  // 위 로직은 타이머 표시 방식 결정에 사용
  const showTimerText = isUnder2Min
    ? `${timerSeconds}초 남음`
    : formatTimer(timerSeconds);

  // ── 전체 disabled 여부 ────────────────────────────────────────────────────
  const allDisabled = loading || !email || !mounted;

  // ── SSR skeleton ─────────────────────────────────────────────────────────
  if (!mounted) {
    return (
      <div className="retro-hero-bg flex min-h-[100dvh] items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm space-y-6">
          <div className="text-center">
            <p className="text-xs tracking-[0.4em] text-muted-foreground uppercase">
              ▸ system : verify
            </p>
            <h1 className="neon-text glitch-hover mt-3 text-3xl font-bold uppercase tracking-[0.18em]">
              Retrieval
            </h1>
          </div>
          <Card className="crt-scanlines neon-glow-pink w-full ring-secondary/40">
            <CardHeader className="border-b border-secondary/30 pb-3">
              <CardTitle className="neon-text-pink text-center text-base uppercase tracking-[0.3em]">
                ▍ verify
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="space-y-4">
                <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                <div className="flex gap-2">
                  {Array.from({ length: OTP_LENGTH }).map((_, i) => (
                    <div
                      key={i}
                      className="h-12 flex-1 animate-pulse rounded bg-muted"
                    />
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="retro-hero-bg flex min-h-[100dvh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        {/* 헤더 */}
        <div className="text-center">
          <p className="text-xs tracking-[0.4em] text-muted-foreground uppercase">
            ▸ system : verify
          </p>
          <h1 className="neon-text glitch-hover mt-3 text-3xl font-bold uppercase tracking-[0.18em]">
            Retrieval
          </h1>
          <p className="mt-2 text-xs tracking-widest text-muted-foreground">
            email :: authentication protocol
          </p>
        </div>

        {/* 카드 */}
        <Card className="crt-scanlines neon-glow-pink w-full ring-secondary/40">
          <CardHeader className="border-b border-secondary/30 pb-3">
            <CardTitle className="neon-text-pink text-center text-base uppercase tracking-[0.3em]">
              ▍ verify
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="space-y-5">
              {/* 안내 메시지 */}
              {email && (
                <p className="text-center text-xs tracking-wider text-muted-foreground">
                  <span className="text-primary font-medium">{maskEmail(email)}</span>
                  <span className="ml-1">로 코드 발송</span>
                </p>
              )}

              {/* OTP 입력 그룹 — 단일 hidden input + 시각 6칸 오버레이 */}
              <div role="group" aria-labelledby="otp-label">
                <label id="otp-label" className="sr-only">
                  인증 코드 6자리
                </label>
                {/* hidden input: 실제 입력 수신 */}
                <input
                  ref={hiddenInputRef}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={OTP_LENGTH}
                  aria-describedby="otp-help"
                  className="sr-only"
                  value={digits}
                  onChange={handleOtpChange}
                  disabled={allDisabled || expired}
                />
                {/* 시각 6칸 오버레이 — aria-hidden (터치 클릭 시 hidden input 포커스) */}
                <div
                  aria-hidden="true"
                  onClick={handleOverlayClick}
                  className="flex cursor-text gap-2"
                  style={{ minHeight: "44px" }}
                >
                  {Array.from({ length: OTP_LENGTH }).map((_, i) => (
                    <span
                      key={i}
                      className={[
                        "otp-cell",
                        "flex h-12 flex-1 items-center justify-center",
                        "rounded border text-lg font-mono font-bold tracking-widest",
                        "transition-colors",
                        digits[i]
                          ? "border-primary/60 bg-primary/10 text-primary neon-text"
                          : "border-primary/20 bg-card/50 text-muted-foreground",
                        allDisabled || expired ? "opacity-50" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      {digits[i] ?? ""}
                    </span>
                  ))}
                </div>
                <p id="otp-help" className="sr-only">
                  메일로 받은 6자리 숫자를 입력하세요
                </p>
              </div>

              {/* 로딩 스피너 */}
              {loading && (
                <p className="text-center text-xs uppercase tracking-wider text-muted-foreground animate-pulse">
                  ▸▸ 확인 중…
                </p>
              )}

              {/* loginRequired 완료 메시지 */}
              {loginRequired && (
                <p className="text-center text-xs tracking-wider text-primary" role="status">
                  이메일 인증이 완료되었습니다. 다시 로그인해주세요
                </p>
              )}

              {/* 에러/만료/네트워크 에러 메시지 */}
              {!loginRequired && expired && !loading && (
                <p className="neon-text-pink text-xs uppercase tracking-wider" role="alert">
                  ! 코드가 만료되었습니다. 새 코드를 요청하세요
                </p>
              )}
              {!loginRequired && !expired && networkError && !loading && (
                <p className="neon-text-pink text-xs uppercase tracking-wider" role="alert">
                  ! 네트워크 오류. 다시 시도해주세요
                </p>
              )}
              {!loginRequired && !expired && !networkError && errorMsg && !loading && (
                <div className="space-y-1">
                  <p className="neon-text-pink text-xs uppercase tracking-wider" role="alert">
                    ! {errorMsg}
                  </p>
                  {failCount === 1 && (
                    <p className="text-xs text-muted-foreground">
                      다른 기기/창에서 시작했나요?{" "}
                      <button
                        type="button"
                        onClick={handleResend}
                        disabled={resendCooldown > 0 || loading}
                        className="text-primary underline underline-offset-4 hover:text-secondary-foreground disabled:opacity-50"
                      >
                        새 코드 받기
                      </button>
                    </p>
                  )}
                  {failCount === 2 && (
                    <p className="text-xs text-muted-foreground">
                      코드를 다시 확인하시거나{" "}
                      <button
                        type="button"
                        onClick={handleResend}
                        disabled={resendCooldown > 0 || loading}
                        className="text-primary font-semibold underline underline-offset-4 hover:text-secondary-foreground disabled:opacity-50"
                      >
                        새 코드 받기
                      </button>
                      를 눌러주세요
                    </p>
                  )}
                </div>
              )}

              {/* 타이머 */}
              {!expired && (
                <>
                  {/* 시각 표시 — 매초 갱신, 스크린리더에서는 숨김 */}
                  <p
                    aria-hidden="true"
                    className="text-center text-xs tracking-wider text-muted-foreground"
                  >
                    {showTimerText}
                  </p>
                  {/* aria-live 발화 전용 — 2분 이상: polite(10초 단위), 2분 미만: off */}
                  <p aria-live={timerAriaLive} className="sr-only">
                    {announceText}
                  </p>
                </>
              )}

              {/* 재전송 버튼 */}
              <Button
                type="button"
                variant="outline"
                className="w-full uppercase tracking-[0.15em] text-xs"
                onClick={handleResend}
                disabled={resendCooldown > 0 || loading}
              >
                {resendCooldown > 0
                  ? `▸ 재전송 대기 (${resendCooldown}초)`
                  : "▸ 새 코드 받기"}
              </Button>

              {/* 이메일 수정 */}
              <button
                type="button"
                onClick={handleEditEmail}
                className="w-full text-center text-xs uppercase tracking-widest text-muted-foreground underline underline-offset-4 hover:text-primary"
              >
                이메일 수정하기
              </button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
