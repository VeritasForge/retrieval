import { NextResponse, after } from "next/server";
import { randomUUID } from "node:crypto";
import { getClientIp, ipToRateLimitKey } from "@/lib/get-client-ip";
import { reserveSignupResend } from "@/lib/rate-limit";
import { generateOtp, hashOtp, getOtpPepper, getPepperVersion } from "@/lib/otp";
import { sendVerificationEmail } from "@/lib/email/send-verification";
import {
  setAttemptCookie,
  readAttemptCookie,
} from "@/lib/auth-session";
import {
  enforceMinLatency,
  assertSameOriginJsonRequest,
  SameOriginGuardError,
} from "@/lib/utils";

export async function POST(req: Request): Promise<NextResponse> {
  const startMs = Date.now();

  // ① CSRF 방어 — body 파싱 전, side-effect 0
  try {
    assertSameOriginJsonRequest(req);
  } catch (e) {
    if (e instanceof SameOriginGuardError) {
      return NextResponse.json({ ok: false }, { status: 403 });
    }
    throw e;
  }

  // ② attemptId 쿠키 확인 — body 파싱 불필요
  const cookieAttempt = await readAttemptCookie();
  if (!cookieAttempt) {
    await enforceMinLatency(startMs);
    return NextResponse.json({ ok: true });
  }

  // ③ IP 키 산출
  const ip = getClientIp({ headers: req.headers });
  const ipKey = ip ? ipToRateLimitKey(ip) : "v4:unknown";

  // ④ 새 OTP 생성 (reserveSignupResend 호출 전 준비)
  const pVer = getPepperVersion();
  const code = generateOtp();
  const newOtpHash = hashOtp(code, getOtpPepper(), pVer);
  const newAttemptId = randomUUID();

  // ⑤ DB: race-safe 예약
  const res = await reserveSignupResend({
    attemptId: cookieAttempt,
    ipKey,
    newOtpHash,
    newAttemptId,
    pepperVersion: pVer,
  });

  // ⑥ 성공 시만 쿠키 갱신 + 이메일 발송(응답 후, timing 균등화)
  if (res.ok && res.email) {
    const emailTo = res.email;
    await setAttemptCookie(newAttemptId);
    // 발송은 임계경로에서 분리 — 응답 시간이 발송 지연에 의존하지 않게 한다 (spec §2).
    after(() => sendVerificationEmail(emailTo, code));
  }

  // ⑦ 모든 경로 timing 균등화 + 200 generic
  await enforceMinLatency(startMs);
  return NextResponse.json({ ok: true });
}
