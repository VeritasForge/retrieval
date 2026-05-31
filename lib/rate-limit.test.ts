// @vitest-environment node
/**
 * lib/rate-limit.ts 테스트
 *
 * TDD RED phase — 모든 공개 함수의 Happy / Boundary / Error 커버리지
 *
 * pglite 동시성 제약: pg_advisory_xact_lock + hashtext는 pglite에서 지원되지만
 * 진짜 동시(병렬) 트랜잭션은 단일스레드 pglite에서 의미 없음.
 * → race 케이스는 "순차 30회 호출로 INSERT 한도 초과 0건" 방식으로 대체.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import { signupRateLimits, pendingSignups } from "@/db/schema";

// db: rate-limit이 import하는 `@/db`를 PGLite 인스턴스로 교체 (기존 테스트 패턴 동일)
const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

import {
  preflightSignupStart,
  reserveSignupStart,
  checkVerifyAttemptLockout,
  recordVerifyCodeMismatch,
  checkAndRecordSignupIpHourly,
  checkCooldown,
  checkDailyLimitForNotify,
  reserveSignupResend,
} from "./rate-limit";

const db = () => dbHolder.db as TestDb;

// ──────────────────────────────────────────────
// 헬퍼
// ──────────────────────────────────────────────

/** signupRateLimits 에 key 행 n개 삽입 (시간 오프셋으로 고정) */
async function seedRateLimit(key: string, count: number, baseOffset = 0) {
  for (let i = 0; i < count; i++) {
    const sentAt = new Date(Date.now() - baseOffset - i * 1000);
    await db()
      .insert(signupRateLimits)
      .values({ key, sentAt });
  }
}

/** pending_signups 에 더미 행 삽입 */
async function seedPending(
  emailStorage: string,
  emailKey: string,
  lastSentAt?: Date,
) {
  await db()
    .insert(pendingSignups)
    .values({
      email: emailStorage,
      emailKey,
      name: "Test",
      passwordHash: "hash",
      otpHash: "otp",
      pepperVersion: 1,
      attemptId: "00000000-0000-0000-0000-000000000001",
      expiresAt: new Date(Date.now() + 600_000),
      attempts: 0,
      lastSentAt: lastSentAt ?? new Date(),
    });
}

const EMAIL_DAILY = 10; // spec §4-2 email-daily 기본 한도
const EMAIL_VERIFY_LOCKOUT = 10; // verify-attempt sliding window
const IP_HOURLY = 20; // 기본 IP 시간당 한도

// ──────────────────────────────────────────────
// beforeEach: 격리된 DB 인스턴스
// ──────────────────────────────────────────────
beforeEach(async () => {
  const made = await makeTestDb();
  dbHolder.db = made.db;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ══════════════════════════════════════════════
// preflightSignupStart
// ══════════════════════════════════════════════
describe("preflightSignupStart", () => {
  const EMAIL_KEY = "user@example.com";
  const IP_KEY = "v4:1.2.3.4";

  // [Happy] 아무 한도 미달 → {ok: true}
  it("[Happy] 모든 한도 미달 → {ok: true}", async () => {
    const result = await preflightSignupStart(EMAIL_KEY, IP_KEY);
    expect(result).toEqual({ ok: true });
  });

  // [Happy] preflight은 INSERT를 하지 않는다
  it("[Happy] preflight 호출 후 signup_rate_limits INSERT 0건", async () => {
    await preflightSignupStart(EMAIL_KEY, IP_KEY);
    const rows = await db().select().from(signupRateLimits);
    expect(rows).toHaveLength(0);
  });

  // [Boundary] verify-attempt 10회 도달 → {ok: false, reason: 'verify-lockout'}
  it("[Boundary] verify-attempt 10회 → verify-lockout", async () => {
    await seedRateLimit(`verify-attempt:${EMAIL_KEY}`, EMAIL_VERIFY_LOCKOUT);
    const result = await preflightSignupStart(EMAIL_KEY, IP_KEY);
    expect(result).toEqual({ ok: false, reason: "verify-lockout" });
  });

  // [Boundary] IP 시간당 20회 도달 → {ok: false, reason: 'ip-hourly'}
  it("[Boundary] IP 시간당 20회 도달 → ip-hourly", async () => {
    await seedRateLimit(IP_KEY, IP_HOURLY);
    const result = await preflightSignupStart(EMAIL_KEY, IP_KEY);
    expect(result).toEqual({ ok: false, reason: "ip-hourly" });
  });

  // [Boundary] email-daily 10회 → {ok: false, reason: 'email-daily'}
  it("[Boundary] email-daily 10회 도달 → email-daily", async () => {
    await seedRateLimit(`email:${EMAIL_KEY}`, EMAIL_DAILY);
    const result = await preflightSignupStart(EMAIL_KEY, IP_KEY);
    expect(result).toEqual({ ok: false, reason: "email-daily" });
  });

  // [Boundary] cooldown: pending에 60초 이내 lastSentAt → cooldown
  it("[Boundary] cooldown 60초 미만 → cooldown", async () => {
    await seedPending("user@example.com", EMAIL_KEY, new Date(Date.now() - 59_000));
    const result = await preflightSignupStart(EMAIL_KEY, IP_KEY);
    expect(result).toEqual({ ok: false, reason: "cooldown" });
  });

  // [Boundary] cooldown: 정확히 60초 → ok (경계값 밖)
  it("[Boundary] cooldown 정확히 60초 → {ok: true}", async () => {
    await seedPending("user@example.com", EMAIL_KEY, new Date(Date.now() - 60_000));
    const result = await preflightSignupStart(EMAIL_KEY, IP_KEY);
    expect(result.ok).toBe(true);
  });

  // [Boundary] RATE_LIMIT_IP_HOURLY 환경변수로 커스텀 한도 적용
  it("[Boundary] RATE_LIMIT_IP_HOURLY=5 → 5회 도달 시 ip-hourly", async () => {
    vi.stubEnv("RATE_LIMIT_IP_HOURLY", "5");
    await seedRateLimit(IP_KEY, 5);
    const result = await preflightSignupStart(EMAIL_KEY, IP_KEY);
    expect(result).toEqual({ ok: false, reason: "ip-hourly" });
  });

  // [Error] DB 조회 실패 → throw (fail-close)
  it("[Error] DB 에러 → throw", async () => {
    dbHolder.db = {
      execute: () => Promise.reject(new Error("db down")),
      transaction: () => Promise.reject(new Error("db down")),
      select: () => ({ from: () => Promise.reject(new Error("db down")) }),
    };
    await expect(preflightSignupStart(EMAIL_KEY, IP_KEY)).rejects.toThrow("db down");
  });
});

// ══════════════════════════════════════════════
// reserveSignupStart
// ══════════════════════════════════════════════
describe("reserveSignupStart", () => {
  const EMAIL_STORAGE = "user@example.com";
  const EMAIL_KEY = "user@example.com";
  const IP_KEY = "v4:1.2.3.4";

  const PENDING_PAYLOAD = {
    name: "Test",
    passwordHash: "hash",
    otpHash: "otp",
    pepperVersion: 1 as const,
    attemptId: "00000000-0000-0000-0000-000000000001" as `${string}-${string}-${string}-${string}-${string}`,
    expiresAt: new Date(Date.now() + 600_000),
  };

  // [Happy] 정상 → {ok: true} + pending upsert 1건 + email key 1건 + IP key 1건
  it("[Happy] 정상 예약 → {ok: true} + pending 1건 + rate_limit 2건", async () => {
    const result = await reserveSignupStart({
      emailStorage: EMAIL_STORAGE,
      emailKey: EMAIL_KEY,
      ipKey: IP_KEY,
      pendingPayload: PENDING_PAYLOAD,
    });
    expect(result).toEqual({ ok: true });

    const pending = await db().select().from(pendingSignups);
    expect(pending).toHaveLength(1);
    expect(pending[0].email).toBe(EMAIL_STORAGE);
    expect(pending[0].emailKey).toBe(EMAIL_KEY);

    const rateLimits = await db().select().from(signupRateLimits);
    const emailEntry = rateLimits.filter((r) => r.key === `email:${EMAIL_KEY}`);
    const ipEntry = rateLimits.filter((r) => r.key === IP_KEY);
    expect(emailEntry).toHaveLength(1);
    expect(ipEntry).toHaveLength(1);
  });

  // [Happy] 같은 emailKey로 재호출 → pending upsert (lastSentAt 갱신), rate_limit 추가
  it("[Happy] 같은 emailKey 재시도 → pending upsert (덮어쓰기)", async () => {
    await reserveSignupStart({
      emailStorage: EMAIL_STORAGE,
      emailKey: EMAIL_KEY,
      ipKey: IP_KEY,
      pendingPayload: PENDING_PAYLOAD,
    });
    const newPayload = { ...PENDING_PAYLOAD, otpHash: "new-otp" };
    await reserveSignupStart({
      emailStorage: EMAIL_STORAGE,
      emailKey: EMAIL_KEY,
      ipKey: IP_KEY,
      pendingPayload: newPayload,
    });

    const pending = await db().select().from(pendingSignups);
    expect(pending).toHaveLength(1); // upsert → 여전히 1건
    expect(pending[0].otpHash).toBe("new-otp");
  });

  // [Boundary] IP 한도 도달 → reserveSignupStart 내부 ip-hourly 차단
  it("[Boundary] reserve 내부 IP 시간당 한도 도달 → ip-hourly", async () => {
    await seedRateLimit(IP_KEY, IP_HOURLY);
    const result = await reserveSignupStart({
      emailStorage: EMAIL_STORAGE,
      emailKey: EMAIL_KEY,
      ipKey: IP_KEY,
      pendingPayload: PENDING_PAYLOAD,
    });
    expect(result).toEqual({ ok: false, reason: "ip-hourly" });
    const pending = await db().select().from(pendingSignups);
    expect(pending).toHaveLength(0);
  });

  // [Boundary] verify-attempt race: reserve 직전 lockout → {ok: false, reason: 'verify-lockout'}
  it("[Boundary] reserve 내부 verify-attempt 재확인 → lockout race 차단", async () => {
    // preflight 통과 후 race로 verify-attempt가 10에 달한 상황을 시뮬레이션
    await seedRateLimit(`verify-attempt:${EMAIL_KEY}`, EMAIL_VERIFY_LOCKOUT);
    const result = await reserveSignupStart({
      emailStorage: EMAIL_STORAGE,
      emailKey: EMAIL_KEY,
      ipKey: IP_KEY,
      pendingPayload: PENDING_PAYLOAD,
    });
    expect(result).toEqual({ ok: false, reason: "verify-lockout" });
    // INSERT가 일어나지 않아야 함
    const pending = await db().select().from(pendingSignups);
    expect(pending).toHaveLength(0);
  });

  // [Boundary] 순차 30회 호출로 email-daily 한도 초과 0건 검증 (race 대체 테스트)
  // pglite는 단일스레드라 진짜 병렬 race 불가 → 순차 호출로 한도 초과 없음을 검증
  it("[Boundary] 순차 30회 호출 → email-daily 한도(10) 초과 INSERT 없음", async () => {
    const results = [];
    for (let i = 0; i < 30; i++) {
      const r = await reserveSignupStart({
        emailStorage: EMAIL_STORAGE,
        emailKey: EMAIL_KEY,
        ipKey: IP_KEY,
        pendingPayload: PENDING_PAYLOAD,
      });
      results.push(r);
    }
    const emailRows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, `email:${EMAIL_KEY}`));
    // email-daily 10 초과 없음
    expect(emailRows.length).toBeLessThanOrEqual(EMAIL_DAILY);
    // ok:false인 결과가 있어야 함 (한도 초과 차단)
    const blocked = results.filter((r) => !r.ok);
    expect(blocked.length).toBeGreaterThan(0);
  });

  // [Boundary] maybeLazyGc GC 분기 — Math.random을 0으로 스텁해 1% 조건 강제 진입
  // lazy GC가 만료 행을 실제로 DELETE하는지 + 정상 완료 확인
  it("[Boundary] lazy GC 분기 진입 → 만료 행 삭제 후 정상 완료", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0); // 0 < 0.01 → GC 강제 진입

    // 만료된 rate_limit 행 삽입 (31일 이상)
    const expired = new Date(Date.now() - 32 * 24 * 3600 * 1000);
    await db().insert(signupRateLimits).values({ key: "old-key", sentAt: expired });

    const result = await reserveSignupStart({
      emailStorage: EMAIL_STORAGE,
      emailKey: EMAIL_KEY,
      ipKey: IP_KEY,
      pendingPayload: PENDING_PAYLOAD,
    });
    expect(result).toEqual({ ok: true });

    // GC가 만료 행을 삭제했는지 확인 (31일 이상 old-key 없어야 함)
    const oldRows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, "old-key"));
    expect(oldRows).toHaveLength(0);
  });

  // [Error] DB 에러 → throw (fail-close, 트랜잭션 롤백)
  it("[Error] DB 에러 → throw", async () => {
    dbHolder.db = {
      execute: () => Promise.reject(new Error("db down")),
      transaction: () => Promise.reject(new Error("db down")),
    };
    await expect(
      reserveSignupStart({
        emailStorage: EMAIL_STORAGE,
        emailKey: EMAIL_KEY,
        ipKey: IP_KEY,
        pendingPayload: PENDING_PAYLOAD,
      }),
    ).rejects.toThrow("db down");
  });
});

// ══════════════════════════════════════════════
// checkVerifyAttemptLockout
// ══════════════════════════════════════════════
describe("checkVerifyAttemptLockout", () => {
  const EMAIL_KEY = "user@example.com";

  // [Happy] 시도 없음 → {ok: true}
  it("[Happy] verify-attempt 없음 → {ok: true}", async () => {
    const result = await checkVerifyAttemptLockout(EMAIL_KEY);
    expect(result).toEqual({ ok: true });
  });

  // [Happy] 9회 → {ok: true} (한도 미달)
  it("[Happy] verify-attempt 9회 → {ok: true}", async () => {
    await seedRateLimit(`verify-attempt:${EMAIL_KEY}`, 9);
    const result = await checkVerifyAttemptLockout(EMAIL_KEY);
    expect(result).toEqual({ ok: true });
  });

  // [Boundary] 정확히 10회 → {ok: false}
  it("[Boundary] verify-attempt 정확히 10회 → {ok: false}", async () => {
    await seedRateLimit(`verify-attempt:${EMAIL_KEY}`, EMAIL_VERIFY_LOCKOUT);
    const result = await checkVerifyAttemptLockout(EMAIL_KEY);
    expect(result).toEqual({ ok: false });
  });

  // [Boundary] 30일 초과된 old 시도 → count 제외 (sliding window)
  it("[Boundary] 30일 이상 지난 verify-attempt → count에서 제외", async () => {
    // 31일 전 데이터 삽입
    const oldDate = new Date(Date.now() - 31 * 24 * 3600 * 1000 - 1000);
    await db()
      .insert(signupRateLimits)
      .values({ key: `verify-attempt:${EMAIL_KEY}`, sentAt: oldDate });
    const result = await checkVerifyAttemptLockout(EMAIL_KEY);
    expect(result).toEqual({ ok: true });
  });

  // [Error] DB 에러 → throw
  it("[Error] DB 에러 → throw", async () => {
    dbHolder.db = {
      execute: () => Promise.reject(new Error("db down")),
      transaction: () => Promise.reject(new Error("db down")),
    };
    await expect(checkVerifyAttemptLockout(EMAIL_KEY)).rejects.toThrow("db down");
  });
});

// ══════════════════════════════════════════════
// recordVerifyCodeMismatch
// ══════════════════════════════════════════════
describe("recordVerifyCodeMismatch", () => {
  const EMAIL_KEY = "user@example.com";

  // [Happy] 기본 executor(db) → verify-attempt:emailKey 1건 INSERT
  it("[Happy] 기본 호출 → verify-attempt INSERT 1건", async () => {
    await recordVerifyCodeMismatch(EMAIL_KEY);
    const rows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, `verify-attempt:${EMAIL_KEY}`));
    expect(rows).toHaveLength(1);
  });

  // [Happy] 여러 번 호출 → 누적 INSERT
  it("[Happy] 3회 호출 → 3건 누적", async () => {
    await recordVerifyCodeMismatch(EMAIL_KEY);
    await recordVerifyCodeMismatch(EMAIL_KEY);
    await recordVerifyCodeMismatch(EMAIL_KEY);
    const rows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, `verify-attempt:${EMAIL_KEY}`));
    expect(rows).toHaveLength(3);
  });

  // [Boundary] executor=tx → 트랜잭션 롤백 시 INSERT도 롤백
  it("[Boundary] executor=tx + 롤백 → INSERT 취소됨", async () => {
    await expect(
      db().transaction(async (tx) => {
        await recordVerifyCodeMismatch(
          EMAIL_KEY,
          tx as unknown as Parameters<typeof recordVerifyCodeMismatch>[1],
        );
        throw new Error("forced rollback");
      }),
    ).rejects.toThrow("forced rollback");

    const rows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, `verify-attempt:${EMAIL_KEY}`));
    expect(rows).toHaveLength(0);
  });

  // [Error] DB 에러 → throw
  it("[Error] DB 에러 → throw", async () => {
    const boom = new Error("insert failed");
    const fakeExecutor = {
      insert: () => ({ values: () => Promise.reject(boom) }),
    };
    await expect(
      recordVerifyCodeMismatch(EMAIL_KEY, fakeExecutor as unknown as Parameters<typeof recordVerifyCodeMismatch>[1]),
    ).rejects.toThrow("insert failed");
  });
});

// ══════════════════════════════════════════════
// checkAndRecordSignupIpHourly
// ══════════════════════════════════════════════
describe("checkAndRecordSignupIpHourly", () => {
  const IP_KEY = "v4:1.2.3.4";

  // [Happy] 한도 미달 → {ok: true} + IP key 1건 INSERT
  it("[Happy] 한도 미달 → {ok: true} + INSERT 1건", async () => {
    const result = await checkAndRecordSignupIpHourly(IP_KEY);
    expect(result).toEqual({ ok: true });
    const rows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, IP_KEY));
    expect(rows).toHaveLength(1);
  });

  // [Boundary] 정확히 IP_HOURLY(20) 도달 → {ok: false}, INSERT 없음
  it("[Boundary] IP 20회 도달 → {ok: false}", async () => {
    await seedRateLimit(IP_KEY, IP_HOURLY);
    const result = await checkAndRecordSignupIpHourly(IP_KEY);
    expect(result).toEqual({ ok: false });
    // 한도 초과 시 INSERT 없음 (20건 유지)
    const rows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, IP_KEY));
    expect(rows).toHaveLength(IP_HOURLY);
  });

  // [Boundary] 1시간 이전 데이터 → 시간창 밖 → count 제외
  it("[Boundary] 1시간 이전 데이터 → 시간창 밖 → {ok: true}", async () => {
    const oldDate = new Date(Date.now() - 3600_000 - 1000);
    for (let i = 0; i < IP_HOURLY; i++) {
      await db()
        .insert(signupRateLimits)
        .values({ key: IP_KEY, sentAt: oldDate });
    }
    const result = await checkAndRecordSignupIpHourly(IP_KEY);
    expect(result).toEqual({ ok: true });
  });

  // [Boundary] RATE_LIMIT_IP_HOURLY 환경변수로 커스텀 한도 적용 (M-07)
  // env var 한도가 record 경로(checkAndRecordSignupIpHourly)에도 적용되는지 검증
  it("[Boundary] RATE_LIMIT_IP_HOURLY=5 → 5회 도달 시 {ok: false}", async () => {
    vi.stubEnv("RATE_LIMIT_IP_HOURLY", "5");
    await seedRateLimit(IP_KEY, 5);
    const result = await checkAndRecordSignupIpHourly(IP_KEY);
    expect(result).toEqual({ ok: false });
    // 한도 초과 → INSERT 없음 (5건 유지)
    const rows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, IP_KEY));
    expect(rows).toHaveLength(5);
  });

  // [Error] DB 에러 → throw
  it("[Error] DB 에러 → throw", async () => {
    dbHolder.db = {
      execute: () => Promise.reject(new Error("db down")),
      transaction: () => Promise.reject(new Error("db down")),
    };
    await expect(checkAndRecordSignupIpHourly(IP_KEY)).rejects.toThrow("db down");
  });
});

// ══════════════════════════════════════════════
// checkCooldown
// ══════════════════════════════════════════════
describe("checkCooldown", () => {
  const EMAIL_KEY = "user@example.com";

  // [Happy] pending 없음 → cooldown 없음 → {ok: true}
  it("[Happy] pending 없음 → {ok: true}", async () => {
    const result = await checkCooldown(EMAIL_KEY);
    expect(result).toEqual({ ok: true });
  });

  // [Happy] pending 있고 lastSentAt > 60초 → {ok: true}
  it("[Happy] lastSentAt 61초 전 → {ok: true}", async () => {
    await seedPending("user@example.com", EMAIL_KEY, new Date(Date.now() - 61_000));
    const result = await checkCooldown(EMAIL_KEY);
    expect(result).toEqual({ ok: true });
  });

  // [Boundary] lastSentAt 정확히 59초 전 → {ok: false}
  it("[Boundary] lastSentAt 59초 전 → {ok: false}", async () => {
    await seedPending("user@example.com", EMAIL_KEY, new Date(Date.now() - 59_000));
    const result = await checkCooldown(EMAIL_KEY);
    expect(result).toEqual({ ok: false });
  });

  // [Boundary] lastSentAt 정확히 60초 전 → {ok: true} (경계)
  it("[Boundary] lastSentAt 정확히 60초 전 → {ok: true}", async () => {
    await seedPending("user@example.com", EMAIL_KEY, new Date(Date.now() - 60_000));
    const result = await checkCooldown(EMAIL_KEY);
    expect(result.ok).toBe(true);
  });

  // [Error] DB 에러 → throw
  it("[Error] DB 에러 → throw", async () => {
    dbHolder.db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.reject(new Error("db down")),
          }),
        }),
      }),
    };
    await expect(checkCooldown(EMAIL_KEY)).rejects.toThrow("db down");
  });
});

// ══════════════════════════════════════════════
// reserveSignupResend
// ══════════════════════════════════════════════
describe("reserveSignupResend", () => {
  const EMAIL_STORAGE = "resend@example.com";
  const EMAIL_KEY = "resend@example.com";
  const IP_KEY = "v4:2.3.4.5";
  const ATTEMPT_ID = "aaaabbbb-0000-1111-2222-ffffffffffff";
  const NEW_ATTEMPT_ID = "ccccdddd-0000-1111-2222-ffffffffffff";
  const NEW_OTP_HASH = "new-otp-hash-hex";
  const FUTURE_EXPIRES = new Date(Date.now() + 600_000);
  const PAST_EXPIRES = new Date(Date.now() - 1_000);

  /** pending_signups 헬퍼 */
  async function insertPendingResend(opts: {
    email?: string;
    emailKey?: string;
    attemptId?: string;
    lastSentAt?: Date;
    expiresAt?: Date;
    attempts?: number;
  } = {}) {
    await db()
      .insert(pendingSignups)
      .values({
        email: opts.email ?? EMAIL_STORAGE,
        emailKey: opts.emailKey ?? EMAIL_KEY,
        name: "ResendTest",
        passwordHash: "hash",
        otpHash: "old-otp-hash",
        pepperVersion: 1,
        attemptId: opts.attemptId ?? ATTEMPT_ID,
        expiresAt: opts.expiresAt ?? FUTURE_EXPIRES,
        attempts: opts.attempts ?? 0,
        lastSentAt: opts.lastSentAt ?? new Date(Date.now() - 61_000), // 기본 61초 전 → 쿨다운 통과
      });
  }

  // ── [Happy] ─────────────────────────────────────────────────────────────────

  it("[Happy] 유효한 attemptId + pending 존재 + 쿨다운 통과 → {ok:true, email} + pending 갱신 + email 카운터 INSERT", async () => {
    await insertPendingResend();

    const result = await reserveSignupResend({
      attemptId: ATTEMPT_ID,
      ipKey: IP_KEY,
      newOtpHash: NEW_OTP_HASH,
      newAttemptId: NEW_ATTEMPT_ID,
      pepperVersion: 1,
    });

    expect(result).toEqual({ ok: true, email: EMAIL_STORAGE });

    // pending이 갱신됐는지 확인
    const [updated] = await db()
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, EMAIL_KEY));
    expect(updated.otpHash).toBe(NEW_OTP_HASH);
    expect(updated.attemptId).toBe(NEW_ATTEMPT_ID);
    expect(updated.attempts).toBe(0); // attempts 리셋

    // email 카운터 INSERT 1건
    const emailRows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, `email:${EMAIL_KEY}`));
    expect(emailRows).toHaveLength(1);
  });

  it("[Happy] attempts 리셋 — 재발송 전 attempts>0 이어도 재발송 후 0", async () => {
    await insertPendingResend({ attempts: 2 });

    const result = await reserveSignupResend({
      attemptId: ATTEMPT_ID,
      ipKey: IP_KEY,
      newOtpHash: NEW_OTP_HASH,
      newAttemptId: NEW_ATTEMPT_ID,
      pepperVersion: 1,
    });

    expect(result.ok).toBe(true);

    const [updated] = await db()
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, EMAIL_KEY));
    expect(updated.attempts).toBe(0);
  });

  // ── [Boundary] ─────────────────────────────────────────────────────────────

  it("[Boundary] attemptId 쿠키에 해당하는 pending 없음(fake) → {ok: false}", async () => {
    const result = await reserveSignupResend({
      attemptId: "ffffffff-ffff-ffff-ffff-ffffffffffff",
      ipKey: IP_KEY,
      newOtpHash: NEW_OTP_HASH,
      newAttemptId: NEW_ATTEMPT_ID,
      pepperVersion: 1,
    });
    expect(result).toEqual({ ok: false });
  });

  it("[Boundary] 쿨다운 미경과(30초 전 발송) → {ok: false} + pending 미변경", async () => {
    await insertPendingResend({ lastSentAt: new Date(Date.now() - 30_000) });

    const result = await reserveSignupResend({
      attemptId: ATTEMPT_ID,
      ipKey: IP_KEY,
      newOtpHash: NEW_OTP_HASH,
      newAttemptId: NEW_ATTEMPT_ID,
      pepperVersion: 1,
    });

    expect(result).toEqual({ ok: false });

    // pending의 otpHash·attemptId 미변경
    const [unchanged] = await db()
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, EMAIL_KEY));
    expect(unchanged.otpHash).toBe("old-otp-hash");
    expect(unchanged.attemptId).toBe(ATTEMPT_ID);
  });

  it("[Boundary] 만료된 pending → pending DELETE + {ok: false}", async () => {
    await insertPendingResend({ expiresAt: PAST_EXPIRES });

    const result = await reserveSignupResend({
      attemptId: ATTEMPT_ID,
      ipKey: IP_KEY,
      newOtpHash: NEW_OTP_HASH,
      newAttemptId: NEW_ATTEMPT_ID,
      pepperVersion: 1,
    });

    expect(result).toEqual({ ok: false });

    // pending 삭제됨
    const remaining = await db()
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, EMAIL_KEY));
    expect(remaining).toHaveLength(0);
  });

  it("[Boundary] email 일 한도 10통 도달 → {ok: false} + email 카운터 미추가", async () => {
    await insertPendingResend();
    await seedRateLimit(`email:${EMAIL_KEY}`, EMAIL_DAILY); // 10건

    const result = await reserveSignupResend({
      attemptId: ATTEMPT_ID,
      ipKey: IP_KEY,
      newOtpHash: NEW_OTP_HASH,
      newAttemptId: NEW_ATTEMPT_ID,
      pepperVersion: 1,
    });

    expect(result).toEqual({ ok: false });

    // 기존 10건 유지 (추가 INSERT 없음)
    const emailRows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, `email:${EMAIL_KEY}`));
    expect(emailRows).toHaveLength(EMAIL_DAILY);
  });

  it("[Boundary] IP 시간당 한도 도달 → {ok: false}", async () => {
    await insertPendingResend();
    await seedRateLimit(IP_KEY, IP_HOURLY);

    const result = await reserveSignupResend({
      attemptId: ATTEMPT_ID,
      ipKey: IP_KEY,
      newOtpHash: NEW_OTP_HASH,
      newAttemptId: NEW_ATTEMPT_ID,
      pepperVersion: 1,
    });

    expect(result).toEqual({ ok: false });
  });

  it("[Boundary] 오래된 attemptId(이미 다른 재발송으로 rotate됨) → {ok: false}", async () => {
    // DB에는 새 attemptId로 갱신되어 있고, 클라이언트는 이전 attemptId를 제출하는 상황
    const OLD_ATTEMPT_ID = "11111111-0000-0000-0000-000000000001";
    const CURRENT_ATTEMPT_ID = "22222222-0000-0000-0000-000000000002";
    await insertPendingResend({ attemptId: CURRENT_ATTEMPT_ID }); // DB에는 새 ID

    const result = await reserveSignupResend({
      attemptId: OLD_ATTEMPT_ID, // 클라이언트는 구 ID 제출
      ipKey: IP_KEY,
      newOtpHash: NEW_OTP_HASH,
      newAttemptId: NEW_ATTEMPT_ID,
      pepperVersion: 1,
    });

    // 1단계 SELECT에서 OLD_ATTEMPT_ID로 조회 → 없음 → {ok: false}
    expect(result).toEqual({ ok: false });
  });

  // ── [Error] ─────────────────────────────────────────────────────────────────

  it("[Error] DB 에러 → throw (fail-close)", async () => {
    dbHolder.db = {
      execute: () => Promise.reject(new Error("db down")),
      transaction: () => Promise.reject(new Error("db down")),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.reject(new Error("db down")),
          }),
        }),
      }),
    };
    await expect(
      reserveSignupResend({
        attemptId: ATTEMPT_ID,
        ipKey: IP_KEY,
        newOtpHash: NEW_OTP_HASH,
        newAttemptId: NEW_ATTEMPT_ID,
        pepperVersion: 1,
      }),
    ).rejects.toThrow("db down");
  });
});

// ══════════════════════════════════════════════
// checkDailyLimitForNotify
// ══════════════════════════════════════════════
describe("checkDailyLimitForNotify", () => {
  const EMAIL_KEY = "user@example.com";

  // [Happy] 처음 호출 → {ok: true} + notify-already-signed:emailKey 1건 INSERT
  it("[Happy] 처음 호출 → {ok: true} + INSERT 1건", async () => {
    const result = await checkDailyLimitForNotify(EMAIL_KEY);
    expect(result).toEqual({ ok: true });
    const rows = await db()
      .select()
      .from(signupRateLimits)
      .where(eq(signupRateLimits.key, `notify-already-signed:${EMAIL_KEY}`));
    expect(rows).toHaveLength(1);
  });

  // [Boundary] 24시간 내 1회 이미 있음 → {ok: false}
  it("[Boundary] 24시간 내 이미 notify → {ok: false}", async () => {
    await seedRateLimit(`notify-already-signed:${EMAIL_KEY}`, 1);
    const result = await checkDailyLimitForNotify(EMAIL_KEY);
    expect(result).toEqual({ ok: false });
  });

  // [Boundary] 24시간 초과된 notify → count 제외 → {ok: true}
  it("[Boundary] 25시간 전 notify → 제외 → {ok: true}", async () => {
    const oldDate = new Date(Date.now() - 25 * 3600 * 1000);
    await db()
      .insert(signupRateLimits)
      .values({ key: `notify-already-signed:${EMAIL_KEY}`, sentAt: oldDate });
    const result = await checkDailyLimitForNotify(EMAIL_KEY);
    expect(result).toEqual({ ok: true });
  });

  // [Error] DB 에러 → throw
  it("[Error] DB 에러 → throw", async () => {
    dbHolder.db = {
      execute: () => Promise.reject(new Error("db down")),
      transaction: () => Promise.reject(new Error("db down")),
    };
    await expect(checkDailyLimitForNotify(EMAIL_KEY)).rejects.toThrow("db down");
  });
});
