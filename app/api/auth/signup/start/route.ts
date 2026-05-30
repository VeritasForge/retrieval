import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { hash as bcryptHash } from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { signupSchema } from "@/lib/validators";
import { getClientIp, ipToRateLimitKey } from "@/lib/get-client-ip";
import { preflightSignupStart, reserveSignupStart } from "@/lib/rate-limit";
import { generateOtp, hashOtp } from "@/lib/otp";
import { sendVerificationEmail } from "@/lib/email/send-verification";
import { notifyAlreadySigned } from "@/lib/email/notify-already-signed";
import {
  setAttemptCookie,
  readAttemptCookie,
} from "@/lib/auth-session";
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

const getOtpPepper = (): string => {
  const p = process.env.OTP_PEPPER;
  if (!p) throw new Error("OTP_PEPPER required");
  return p;
};

const pepperVer = (): number =>
  Number(process.env.OTP_PEPPER_VERSION ?? 1);

async function fakeReturn(startMs: number): Promise<NextResponse> {
  const existing = await readAttemptCookie();
  if (!existing) await setAttemptCookie(randomUUID()); // 기존 쿠키 보존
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
    await notifyAlreadySigned(emailStorage, emailKey);
    return fakeReturn(startMs);
  }

  const passwordHash = await bcryptHash(password, BCRYPT_COST);
  const code = generateOtp();
  const pVer = pepperVer();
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

  await sendVerificationEmail(emailStorage, code);
  await setAttemptCookie(attemptId);
  await enforceMinLatency(startMs);
  return NextResponse.json({ ok: true });
}
