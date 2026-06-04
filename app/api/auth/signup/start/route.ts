import { NextResponse, after } from "next/server";
import { randomUUID } from "node:crypto";
import { hash as bcryptHash } from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { signupSchema } from "@/lib/validators";
import { getClientIp, ipToRateLimitKey } from "@/lib/get-client-ip";
import { preflightSignupStart, reserveSignupStart } from "@/lib/rate-limit";
import { generateOtp, hashOtp, getOtpPepper, getPepperVersion } from "@/lib/otp";
import { sendVerificationEmail } from "@/lib/email/send-verification";
import { notifyAlreadySigned } from "@/lib/email/notify-already-signed";
import { setAttemptCookie } from "@/lib/auth-session";
import {
  enforceMinLatency,
  assertSameOriginJsonRequest,
  SameOriginGuardError,
} from "@/lib/utils";

// OTP 만료 — pending_signups.expiresAt 기준. attempt 쿠키 수명(ATTEMPT_MAX_AGE)과는
// 의미가 다른 독립 개념이므로 묶지 않는다 (우연히 둘 다 10분일 뿐).
const OTP_EXPIRES_MS = 10 * 60 * 1000;

// bcrypt cost factor (OWASP 권장 최솟값). lib에 공유 상수가 없어 route 로컬로 둔다.
const BCRYPT_COST = 12;

async function fakeReturn(startMs: number): Promise<NextResponse> {
  // 항상 새 attemptId로 쿠키를 회전한다 — happy-path(정상 신규)도 항상 setAttemptCookie를
  // 호출하므로, fakeReturn도 무조건 Set-Cookie를 발행해야 Set-Cookie 유무/값 변화로
  // 이메일 가입 여부를 추론하는 enumeration oracle을 차단할 수 있다 (security P1).
  // 회전된 attemptId는 어떤 pending과도 매칭되지 않으므로 verify는 자연히 실패한다.
  await setAttemptCookie(randomUUID());
  await enforceMinLatency(startMs);
  return NextResponse.json({ ok: true });
}

export async function POST(req: Request): Promise<NextResponse> {
  const startMs = Date.now();

  try {
    assertSameOriginJsonRequest(req);
  } catch (e) {
    if (e instanceof SameOriginGuardError) {
      return NextResponse.json({ ok: false }, { status: 403 });
    }
    throw e;
  }

  const body = await req.json().catch(() => null);
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const { emailStorage, emailKey, password, name } = parsed.data;
  const ip = getClientIp({ headers: req.headers });
  const ipKey = ip ? ipToRateLimitKey(ip) : "v4:unknown";

  const pre = await preflightSignupStart(emailKey, ipKey);
  if (!pre.ok) return fakeReturn(startMs);

  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.email, emailStorage))
    .limit(1);
  if (existing) {
    // 이미 가입된 이메일 안내(+dedupe·발송)는 응답 후 처리한다 (after).
    // 응답 시간이 이메일 발송 지연(최대 5s)에 의존하면 신규 vs 기존 이메일 간
    // timing 차이로 가입 여부가 누설되므로, 발송을 임계경로에서 분리한다 (spec §2).
    after(() => notifyAlreadySigned(emailStorage, emailKey));
    return fakeReturn(startMs);
  }

  const passwordHash = await bcryptHash(password, BCRYPT_COST);
  const code = generateOtp();
  const pVer = getPepperVersion();
  const otpHash = hashOtp(code, getOtpPepper(), pVer);
  const attemptId = randomUUID();
  const expiresAt = new Date(Date.now() + OTP_EXPIRES_MS);

  const res = await reserveSignupStart({
    emailStorage,
    emailKey,
    ipKey,
    pendingPayload: {
      name,
      passwordHash,
      otpHash,
      pepperVersion: pVer,
      attemptId,
      expiresAt,
    },
  });
  if (!res.ok) return fakeReturn(startMs);

  // 인증 코드 발송은 응답 후 처리 (after) — 발송 지연이 응답 시간에 영향을 주지 않게 해
  // timing 균등화(enforceMinLatency)가 신규/기존 이메일 경로를 실제로 동일하게 만든다.
  after(() => sendVerificationEmail(emailStorage, code));
  await setAttemptCookie(attemptId);
  await enforceMinLatency(startMs);
  return NextResponse.json({ ok: true });
}
