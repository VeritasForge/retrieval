import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getClientIp, ipToRateLimitKey } from "@/lib/get-client-ip";
import { reserveSignupResend } from "@/lib/rate-limit";
import { generateOtp, hashOtp } from "@/lib/otp";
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

const getOtpPepper = (): string => {
  const p = process.env.OTP_PEPPER;
  if (!p) throw new Error("OTP_PEPPER required");
  return p;
};

const pepperVer = (): number =>
  Number(process.env.OTP_PEPPER_VERSION ?? 1);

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
  const pVer = pepperVer();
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

  // ⑥ 성공 시만 쿠키 갱신 + 이메일 발송
  if (res.ok && res.email) {
    await setAttemptCookie(newAttemptId);
    await sendVerificationEmail(res.email, code);
  }

  // ⑦ 모든 경로 timing 균등화 + 200 generic
  await enforceMinLatency(startMs);
  return NextResponse.json({ ok: true });
}
