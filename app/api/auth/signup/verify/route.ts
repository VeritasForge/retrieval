import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users, pendingSignups } from "@/db/schema";
import { verifySchema } from "@/lib/validators";
import { getClientIp, ipToRateLimitKey } from "@/lib/get-client-ip";
import {
  checkAndRecordSignupIpHourly,
  checkVerifyAttemptLockout,
  recordVerifyCodeMismatch,
} from "@/lib/rate-limit";
import { verifyOtp, getOtpPepper, getPepperVersion } from "@/lib/otp";
import { readAttemptCookie, createSessionForUser } from "@/lib/auth-session";
import { recordLastLoginMethod } from "@/lib/last-login-server";
import { errorLogFields } from "@/lib/log-fields";
import { seedDefaultsForUser } from "@/db/seed-defaults";
import {
  enforceMinLatency,
  assertSameOriginJsonRequest,
  SameOriginGuardError,
} from "@/lib/utils";

// 코드 불일치 누적 strike 한계 — 도달 시 pending DELETE.
// rate-limit.ts의 VERIFY_ATTEMPT_LIMIT(30일 sliding-window lockout 10회)과는 별개 개념.
const MAX_VERIFY_ATTEMPTS = 3;

// F-006: fail에 reason 라벨 + structured log
async function fail(startMs: number, reason: string): Promise<NextResponse> {
  console.warn("[signup/verify] fail", { reason, ts: new Date().toISOString() });
  await enforceMinLatency(startMs);
  return NextResponse.json({ ok: true, verified: false });
}

export async function POST(req: Request): Promise<NextResponse> {
  const startMs = Date.now();

  try {
    assertSameOriginJsonRequest(req);
  } catch (e) {
    if (e instanceof SameOriginGuardError) {
      // CSRF는 본문 파싱 전 origin 거절 — side-effect 0, timing 균등화 대상 아님
      return NextResponse.json({ ok: false }, { status: 403 });
    }
    throw e;
  }

  const body = await req.json().catch(() => null);
  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) {
    // 본문 파싱 이후 경로 — 완료조건 #12에 따라 timing 균등화
    await enforceMinLatency(startMs);
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const { emailKey, code } = parsed.data;

  const ip = getClientIp({ headers: req.headers });
  const ipKey = ip ? ipToRateLimitKey(ip) : "v4:unknown";

  // F-005: schema-valid 요청마다 IP key INSERT (count + INSERT 원자)
  const ipGate = await checkAndRecordSignupIpHourly(ipKey);
  if (!ipGate.ok) {
    console.warn("[signup/verify] ip_lockout", { ipKey, ts: new Date().toISOString() });
    return fail(startMs, "ip_lockout");
  }

  // count-only 게이트 — 30일 10회 초과 시 lockout.
  // ⚠️ 동시성 노트 (rl-verify F-C, 의도적 soft-limit): 이 체크는 point-in-time count이며
  //    실제 기록(recordVerifyCodeMismatch, code mismatch 시)은 별도 트랜잭션이라 둘 사이가
  //    비원자적이다. 동일 emailKey에 대한 N개 동시 verify가 모두 게이트를 통과해 한도(10)를
  //    burst 초과할 수 있다. 수용 근거: (1) verify는 attemptId HttpOnly 쿠키로 단일 브라우저
  //    세션에 바인딩돼 실사용 동시성이 매우 제한적, (2) OTP 키스페이스 10^6에서 burst 추가
  //    시도의 성공 확률 무시 가능, (3) 누적 count로 후속 게이트가 결국 lockout. 엄격 원자화는
  //    verifyOtp까지 advisory lock을 유지해 동일 계정 verify를 직렬화하는 비용 대비 이득이 낮다.
  const lockout = await checkVerifyAttemptLockout(emailKey);
  if (!lockout.ok) return fail(startMs, "verify_lockout");

  // HttpOnly 쿠키 기반 browser-bound nonce 확인
  const cookieAttempt = await readAttemptCookie();
  if (!cookieAttempt) return fail(startMs, "no_cookie");

  // F-004: pending SELECT를 emailKey 기준으로
  const [pending] = await db
    .select()
    .from(pendingSignups)
    .where(eq(pendingSignups.emailKey, emailKey))
    .limit(1);

  if (!pending || pending.expiresAt.getTime() < Date.now()) {
    // 만료된 pending은 삭제 (lazy cleanup)
    if (pending) {
      await db.delete(pendingSignups).where(eq(pendingSignups.emailKey, emailKey));
    }
    return fail(startMs, "expired");
  }

  // P1-E: attemptId 불일치 시 attempts 미증가 (DoS 방지)
  if (pending.attemptId !== cookieAttempt) {
    return fail(startMs, "attemptId_mismatch");
  }

  const pver = getPepperVersion();
  if (!verifyOtp(code, pending.otpHash, getOtpPepper(), pver)) {
    // 코드 불일치: 트랜잭션으로 rate-limit 기록 + attempts++ (또는 strike 한계 시 pending DELETE).
    // next를 트랜잭션 바깥에서 한 번만 계산 → tx 분기와 fail reason이 동일 값을 공유.
    const next = pending.attempts + 1;
    await db.transaction(async (tx) => {
      await recordVerifyCodeMismatch(emailKey, tx); // P1-3: tx-aware
      if (next >= MAX_VERIFY_ATTEMPTS) {
        await tx.delete(pendingSignups).where(eq(pendingSignups.emailKey, emailKey));
      } else {
        await tx
          .update(pendingSignups)
          .set({ attempts: next })
          .where(eq(pendingSignups.emailKey, emailKey));
      }
    });
    return fail(
      startMs,
      next >= MAX_VERIFY_ATTEMPTS ? "attempts_exceeded" : "code_mismatch",
    );
  }

  // 성공: users INSERT + seedDefaults + pending DELETE (원자 트랜잭션)
  let user: { id: string; email: string | null; name: string };
  try {
    user = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          email: pending.email,
          name: pending.name,
          passwordHash: pending.passwordHash,
          emailVerifiedAt: new Date(),
        })
        .returning();
      await seedDefaultsForUser(u.id, tx); // F-004(b) P0-2: tx-aware
      await tx.delete(pendingSignups).where(eq(pendingSignups.emailKey, emailKey));
      return { id: u.id, email: u.email, name: u.name };
    });
  } catch (err) {
    // err.message에는 쿼리 params(이메일·이름·비밀번호 해시)가 들어갈 수 있어 이름·코드만 남긴다.
    console.error("[signup/verify] success_tx_failed", errorLogFields(err));
    await enforceMinLatency(startMs);
    return NextResponse.json({ ok: true, verified: false });
  }

  // 세션 발급 — 실패 시 verified:true, loginRequired:true fallback
  try {
    await createSessionForUser(user);
  } catch {
    await enforceMinLatency(startMs);
    return NextResponse.json({ ok: true, verified: true, loginRequired: true });
  }
  // 세션 발급에 성공한 경우에만 기록 — loginRequired fallback은 아직 로그인 상태가 아니다.
  await recordLastLoginMethod("email");

  await enforceMinLatency(startMs);
  return NextResponse.json({ ok: true, verified: true });
}
