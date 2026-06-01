/**
 * 회원가입 rate-limit 로직 (spec §4-2 / §6)
 *
 * count(조회)와 record(INSERT)를 분리:
 *  - preflightSignupStart: count-only (INSERT 0건)
 *  - reserveSignupStart:   단일 트랜잭션 + 정렬 advisory lock + pending upsert + INSERT
 *
 * 다중 advisory lock은 정렬 후 획득 → deadlock 방지
 */

import { sql, eq } from "drizzle-orm";
import { db, type Db, type Tx } from "@/db";
import { signupRateLimits, pendingSignups } from "@/db/schema";
import { ATTEMPT_MAX_AGE } from "@/lib/auth-session";

// ──────────────────────────────────────────────
// 타입
// ──────────────────────────────────────────────

export type Executor = Db | Tx;

// reserveSignupStart가 받는 pending 페이로드 (pending_signups 컬럼과 1:1)
export interface PendingPayload {
  name: string;
  passwordHash: string;
  otpHash: string;
  pepperVersion: number;
  attemptId: string;
  expiresAt: Date;
}

// ──────────────────────────────────────────────
// 상수
// ──────────────────────────────────────────────

const EMAIL_DAILY_LIMIT = 10;
const VERIFY_ATTEMPT_LIMIT = 10;
const COOLDOWN_MS = 60_000; // 60초
const VERIFY_WINDOW_MS = 30 * 24 * 3600 * 1000; // 30일

function getIpHourlyLimit() {
  return Number(process.env.RATE_LIMIT_IP_HOURLY ?? 20);
}

// ──────────────────────────────────────────────
// 내부 유틸
// ──────────────────────────────────────────────

/**
 * 정렬된 순서로 advisory lock을 획득한 뒤 fn(tx)를 실행한다.
 * keys를 lexicographic 정렬 → 다중 lock 획득 순서 고정 → deadlock 방지.
 */
async function withSortedAdvisoryLocks<T>(
  keys: string[],
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const sorted = [...keys].sort();
  return await db.transaction(async (tx) => {
    for (const k of sorted) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${k}))`);
    }
    return await fn(tx);
  });
}

/**
 * key / cutoff 기준으로 signup_rate_limits 행 수를 카운트한다 (읽기 전용).
 */
async function countSince(tx: Executor, key: string, cutoff: Date): Promise<number> {
  const r = await tx.execute(
    sql`SELECT count(*)::int AS c FROM ${signupRateLimits}
        WHERE ${signupRateLimits.key} = ${key}
          AND ${signupRateLimits.sentAt} > ${cutoff}`,
  );
  /* v8 ignore next -- rows는 execute() 정상 경로에서 항상 존재; null fallback은 방어 코드 */
  return Number((r as unknown as { rows?: Array<{ c: number | string }> }).rows?.[0]?.c ?? 0);
}

/**
 * 1% 확률로 만료된 rate_limit / pending_signups 행을 삭제한다 (lazy GC).
 */
async function maybeLazyGc(tx: Executor) {
  if (Math.random() < 0.01) {
    await tx.execute(
      sql`DELETE FROM ${signupRateLimits} WHERE ${signupRateLimits.sentAt} < now() - interval '31 days'`,
    );
    await tx.execute(
      sql`DELETE FROM ${pendingSignups} WHERE ${pendingSignups.expiresAt} < now()`,
    );
  }
}

// ──────────────────────────────────────────────
// 공개 API
// ──────────────────────────────────────────────

/**
 * 회원가입 시작 전 rate-limit 사전 검사 (count-only, INSERT 0건).
 *
 * 검사 순서 (fail-fast):
 *  1. verify-lockout — 30일 10회 초과
 *  2. ip-hourly       — 1시간 IP 한도
 *  3. email-daily     — 24시간 이메일 한도
 *  4. cooldown        — 60초 재발송 쿨다운
 */
export async function preflightSignupStart(
  emailKey: string,
  ipKey: string,
): Promise<{ ok: boolean; reason?: string }> {
  // advisory lock 키 세트 (preflight은 emailStorage 없으므로 pending 키 제외)
  const lockKeys = [`email:${emailKey}`, `verify-attempt:${emailKey}`, ipKey];

  return await withSortedAdvisoryLocks(lockKeys, async (tx) => {
    const now = Date.now();

    // 1. verify-attempt lockout
    const verifyCutoff = new Date(now - VERIFY_WINDOW_MS);
    const verifyCount = await countSince(tx, `verify-attempt:${emailKey}`, verifyCutoff);
    if (verifyCount >= VERIFY_ATTEMPT_LIMIT) return { ok: false, reason: "verify-lockout" };

    // 2. IP 시간당 한도
    const ipCutoff = new Date(now - 3600_000);
    const ipCount = await countSince(tx, ipKey, ipCutoff);
    if (ipCount >= getIpHourlyLimit()) return { ok: false, reason: "ip-hourly" };

    // 3. email 일일 한도
    const emailCutoff = new Date(now - 24 * 3600_000);
    const emailCount = await countSince(tx, `email:${emailKey}`, emailCutoff);
    if (emailCount >= EMAIL_DAILY_LIMIT) return { ok: false, reason: "email-daily" };

    // 4. cooldown (pending_signups.lastSentAt 기반)
    const [pending] = await tx
      .select({ lastSentAt: pendingSignups.lastSentAt })
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, emailKey))
      .limit(1);
    if (pending && now - pending.lastSentAt.getTime() < COOLDOWN_MS) {
      return { ok: false, reason: "cooldown" };
    }

    return { ok: true };
  });
}

/**
 * 회원가입 예약: 단일 트랜잭션 + 정렬 advisory lock + pending upsert + rate_limit INSERT.
 *
 * preflight 통과 후 race로 상태가 변경될 수 있으므로 verify-attempt를 재확인한다.
 */
export async function reserveSignupStart(opts: {
  emailStorage: string;
  emailKey: string;
  ipKey: string;
  pendingPayload: PendingPayload;
}): Promise<{ ok: boolean; reason?: string }> {
  const { emailStorage, emailKey, ipKey, pendingPayload } = opts;

  // lock 키 세트: preflight 키 + pending 키 (emailStorage 기반).
  // 정렬은 withSortedAdvisoryLocks 내부에서 수행하므로 여기선 sort 불필요.
  const lockKeys = [
    `email:${emailKey}`,
    `verify-attempt:${emailKey}`,
    ipKey,
    `pending:${emailStorage}`,
  ];

  return await withSortedAdvisoryLocks(lockKeys, async (tx) => {
    const now = Date.now();

    // verify-attempt 재확인 (preflight 이후 race 대응)
    const verifyCutoff = new Date(now - VERIFY_WINDOW_MS);
    const verifyCount = await countSince(tx, `verify-attempt:${emailKey}`, verifyCutoff);
    if (verifyCount >= VERIFY_ATTEMPT_LIMIT) return { ok: false, reason: "verify-lockout" };

    // email-daily 재확인
    const emailCutoff = new Date(now - 24 * 3600_000);
    const emailCount = await countSince(tx, `email:${emailKey}`, emailCutoff);
    if (emailCount >= EMAIL_DAILY_LIMIT) return { ok: false, reason: "email-daily" };

    // IP 시간당 재확인
    const ipCutoff = new Date(now - 3600_000);
    const ipCount = await countSince(tx, ipKey, ipCutoff);
    if (ipCount >= getIpHourlyLimit()) return { ok: false, reason: "ip-hourly" };

    // pending_signups upsert (emailKey unique 기준)
    await tx
      .insert(pendingSignups)
      .values({
        email: emailStorage,
        emailKey,
        ...pendingPayload,
        attempts: 0,
        lastSentAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pendingSignups.emailKey,
        set: {
          email: emailStorage,
          name: pendingPayload.name,
          passwordHash: pendingPayload.passwordHash,
          otpHash: pendingPayload.otpHash,
          pepperVersion: pendingPayload.pepperVersion,
          attemptId: pendingPayload.attemptId,
          expiresAt: pendingPayload.expiresAt,
          attempts: 0,
          lastSentAt: new Date(),
        },
      });

    // rate_limit INSERT: email key 1건 + IP key 1건
    await tx.insert(signupRateLimits).values({ key: `email:${emailKey}` });
    await tx.insert(signupRateLimits).values({ key: ipKey });

    // lazy GC (1% 확률)
    await maybeLazyGc(tx);

    return { ok: true };
  });
}

/**
 * verify 코드 검증 전 lockout 확인 (count-only).
 * 30일 sliding window 내 verify-attempt가 10회 이상이면 {ok: false}.
 */
export async function checkVerifyAttemptLockout(
  emailKey: string,
): Promise<{ ok: boolean }> {
  return await withSortedAdvisoryLocks([`verify-attempt:${emailKey}`], async (tx) => {
    const cutoff = new Date(Date.now() - VERIFY_WINDOW_MS);
    const count = await countSince(tx, `verify-attempt:${emailKey}`, cutoff);
    return { ok: count < VERIFY_ATTEMPT_LIMIT };
  });
}

/**
 * 코드 불일치 시 verify-attempt 1건 INSERT.
 * executor 인자로 외부 트랜잭션을 주입할 수 있다 (원자성 보장).
 * valid attempt + code mismatch 판정 후에만 호출할 것.
 */
export async function recordVerifyCodeMismatch(
  emailKey: string,
  executor: Executor = db,
): Promise<void> {
  await executor.insert(signupRateLimits).values({ key: `verify-attempt:${emailKey}` });
}

/**
 * /verify 엔드포인트의 schema-valid 요청마다 IP key 1건 INSERT.
 * count 후 한도 미초과 시에만 INSERT (count + INSERT 원자).
 */
export async function checkAndRecordSignupIpHourly(
  ipKey: string,
): Promise<{ ok: boolean }> {
  return await withSortedAdvisoryLocks([ipKey], async (tx) => {
    const cutoff = new Date(Date.now() - 3600_000);
    const count = await countSince(tx, ipKey, cutoff);
    if (count >= getIpHourlyLimit()) return { ok: false };
    await tx.insert(signupRateLimits).values({ key: ipKey });
    return { ok: true };
  });
}

/**
 * pending_signups.lastSentAt 기반 60초 cooldown 확인 (count-only, SELECT만).
 */
export async function checkCooldown(emailKey: string): Promise<{ ok: boolean }> {
  const [pending] = await db
    .select({ lastSentAt: pendingSignups.lastSentAt })
    .from(pendingSignups)
    .where(eq(pendingSignups.emailKey, emailKey))
    .limit(1);

  if (!pending) return { ok: true };
  return { ok: Date.now() - pending.lastSentAt.getTime() >= COOLDOWN_MS };
}

/**
 * 회원가입 OTP 재발송 예약: attemptId 쿠키로 pending 조회 → race-safe advisory lock →
 * 쿨다운·한도 확인 → otpHash·attemptId 갱신 + email 카운터 INSERT.
 *
 * 반환:
 *  - { ok: true, email } : 재발송 가능 + email은 발송 대상 주소
 *  - { ok: false }       : pending 없음·만료·쿨다운·한도 초과
 */
export async function reserveSignupResend(opts: {
  attemptId: string;
  ipKey: string;
  newOtpHash: string;
  newAttemptId: string;
  pepperVersion: number;
}): Promise<{ ok: boolean; email?: string }> {
  const { attemptId, ipKey, newOtpHash, newAttemptId, pepperVersion } = opts;

  // 1단계: lock 바깥에서 attemptId → emailKey 조회 (lock key 결정용)
  const [found] = await db
    .select({ emailKey: pendingSignups.emailKey, email: pendingSignups.email })
    .from(pendingSignups)
    .where(eq(pendingSignups.attemptId, attemptId as `${string}-${string}-${string}-${string}-${string}`))
    .limit(1);

  if (!found) return { ok: false };

  // pending row의 storage-form 이메일 — reserveSignupStart의 `pending:${emailStorage}`와
  // 동일 lock 키를 잡아 deadlock·lock-miss 방지 (값은 같지만 표현을 명시적으로 통일).
  const { emailKey } = found;
  const emailStorage = found.email;
  const lockKeys = [`email:${emailKey}`, ipKey, `pending:${emailStorage}`];

  return await withSortedAdvisoryLocks(lockKeys, async (tx) => {
    const now = Date.now();

    // lock 안에서 pending 재검증 (attemptId + emailKey 일치 재확인)
    const [pending] = await tx
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, emailKey))
      .limit(1);

    /* v8 ignore next -- 도달불가 방어: lock 진입 전 found 검증(attemptId 일치)을 통과했으므로 lock 안에서 pending이 사라지거나 attemptId가 바뀌는 경우는 race condition으로 재현 불가 */
    if (!pending || pending.attemptId !== attemptId) return { ok: false };

    // 만료 확인
    if (pending.expiresAt.getTime() < now) {
      await tx.delete(pendingSignups).where(eq(pendingSignups.emailKey, emailKey));
      return { ok: false };
    }

    // 재발송 쿨다운 60초
    if (now - pending.lastSentAt.getTime() < COOLDOWN_MS) return { ok: false };

    // email 일 한도
    const emailCutoff = new Date(now - 24 * 3600_000);
    const emailCount = await countSince(tx, `email:${emailKey}`, emailCutoff);
    if (emailCount >= EMAIL_DAILY_LIMIT) return { ok: false };

    // IP 시간당 한도
    const ipCutoff = new Date(now - 3600_000);
    const ipCount = await countSince(tx, ipKey, ipCutoff);
    if (ipCount >= getIpHourlyLimit()) return { ok: false };

    // pending UPDATE: otpHash·attemptId rotate·lastSentAt 갱신·expiresAt 연장·attempts 리셋
    // expiresAt은 attempt 쿠키 수명(ATTEMPT_MAX_AGE, 초)과 단일 출처로 묶어 drift 방지.
    const newExpiresAt = new Date(now + ATTEMPT_MAX_AGE * 1000);
    await tx
      .update(pendingSignups)
      .set({
        otpHash: newOtpHash,
        pepperVersion,
        attemptId: newAttemptId as `${string}-${string}-${string}-${string}-${string}`,
        lastSentAt: new Date(),
        expiresAt: newExpiresAt,
        attempts: 0,
      })
      .where(eq(pendingSignups.emailKey, emailKey));

    // email 카운터 INSERT (재발송도 1건으로 카운트)
    await tx.insert(signupRateLimits).values({ key: `email:${emailKey}` });

    return { ok: true, email: pending.email };
  });
}

/**
 * notify-already-signed dedupe: 24시간 내 이미 발송한 경우 {ok: false}.
 * 처음 발송 시 notify-already-signed:emailKey 1건 INSERT + {ok: true}.
 */
export async function checkDailyLimitForNotify(
  emailKey: string,
): Promise<{ ok: boolean }> {
  return withSortedAdvisoryLocks([`notify-already-signed:${emailKey}`], async (tx) => {
    const cutoff = new Date(Date.now() - 24 * 3600 * 1000);
    const c = await countSince(tx, `notify-already-signed:${emailKey}`, cutoff);
    if (c >= 1) return { ok: false };
    await tx.insert(signupRateLimits).values({ key: `notify-already-signed:${emailKey}` });
    return { ok: true };
  });
}
