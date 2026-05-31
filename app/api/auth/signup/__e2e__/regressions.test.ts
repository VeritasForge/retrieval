// @vitest-environment node
/**
 * e2e 회귀 묶음 — start→verify 흐름을 가로지르는 핵심 보안 시나리오
 *
 * 시나리오 목록
 *  1. [Security] Pending takeover 회귀: 공격자 pending + 피해자 쿠키 없음/불일치 → users INSERT 0
 *  2. [Boundary] 이메일 정규화 회귀: Gmail-class dot/+ 변종이 동일 emailKey로 start→verify 흐름 성공
 *  3. [Error]    CSRF guard 회귀: cross-origin Origin → 403 + side-effect 0
 *  4. [Boundary] 세션 발급 실패 fallback 회귀: createSessionForUser throw → loginRequired + users INSERT 성공
 *  5. [Boundary] 기존 라우트 prod 차단 회귀: NODE_ENV=production → POST /api/auth/signup → 410, users 0
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// ── next/headers cookies mock ───────────────────────────────────────────────
// start와 verify가 **공유**하는 쿠키 홀더 — 같은 브라우저 세션을 모사한다.
type CookieEntry = { value: string; options?: Record<string, unknown> };

const cookieHolder = vi.hoisted(() => ({
  store: new Map<string, CookieEntry>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get(name: string) {
      const entry = cookieHolder.store.get(name);
      return entry ? { name, value: entry.value } : undefined;
    },
    set(name: string, value: string, options?: Record<string, unknown>) {
      cookieHolder.store.set(name, { value, options });
    },
  }),
}));

// ── next-auth/jwt mock ──────────────────────────────────────────────────────
vi.mock("next-auth/jwt", () => ({
  encode: vi.fn(async () => "mock-session-token"),
}));

// ── bcryptjs mock ───────────────────────────────────────────────────────────
vi.mock("bcryptjs", () => ({
  hash: vi.fn(async (pw: string) => `hashed:${pw}`),
}));

// ── OTP mock ────────────────────────────────────────────────────────────────
// generateOtp는 고정 코드를 반환 → 테스트가 코드를 알 수 있음.
// hashOtp / verifyOtp는 실제 구현을 사용 → 보안 경계 실제 검증.
const FIXED_OTP_CODE = "987654";

vi.mock("@/lib/otp", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/otp")>();
  return {
    ...original,
    generateOtp: vi.fn(() => FIXED_OTP_CODE),
    // hashOtp / verifyOtp는 실제 구현 유지
  };
});

// ── 이메일 발송 mock ─────────────────────────────────────────────────────────
vi.mock("@/lib/email/send-verification", () => ({
  sendVerificationEmail: vi.fn(async () => true),
}));

vi.mock("@/lib/email/notify-already-signed", () => ({
  notifyAlreadySigned: vi.fn(async () => {}),
}));

// ── db mock (PGLite 공유) ────────────────────────────────────────────────────
// rate-limit mock(reserveSignupStart)이 dbHolder를 참조하므로 그 위에서 선언한다.
const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

// ── rate-limit mock (모두 ok) ────────────────────────────────────────────────
// reserveSignupStart는 실제 운영에서 advisory lock + rate-limit 카운트 + pending upsert를
// 원자적으로 수행한다. e2e에서는 lock/카운트만 우회하고 **pending INSERT는 실제 pglite에
// 수행**한다 → start route가 산출한 emailStorage/emailKey/otpHash를 진짜 DB에 기록.
// 이렇게 해야 시나리오 2(정규화)가 "start의 signupSchema transform → emailKey 산출"을
// 실제로 검증한다.
vi.mock("@/lib/rate-limit", () => ({
  preflightSignupStart: vi.fn(async () => ({ ok: true })),
  reserveSignupStart: vi.fn(
    async (args: {
      emailStorage: string;
      emailKey: string;
      ipKey: string;
      pendingPayload: {
        name: string;
        passwordHash: string;
        otpHash: string;
        pepperVersion: number;
        attemptId: string;
        expiresAt: Date;
      };
    }) => {
      // pendingSignups 스키마는 동적 import — vi.mock 팩토리에서 비-hoisted 모듈
      // 바인딩을 직접 참조하면 hoisting 에러가 나므로 lazy import로 회피.
      const { pendingSignups: pending } = await import("@/db/schema");
      const dbInstance = dbHolder.db as {
        insert: (t: typeof pending) => {
          values: (v: Record<string, unknown>) => Promise<unknown>;
        };
      };
      await dbInstance.insert(pending).values({
        email: args.emailStorage,
        emailKey: args.emailKey,
        name: args.pendingPayload.name,
        passwordHash: args.pendingPayload.passwordHash,
        otpHash: args.pendingPayload.otpHash,
        pepperVersion: args.pendingPayload.pepperVersion,
        attemptId: args.pendingPayload.attemptId,
        expiresAt: args.pendingPayload.expiresAt,
        attempts: 0,
        lastSentAt: new Date(),
      });
      return { ok: true };
    },
  ),
  checkAndRecordSignupIpHourly: vi.fn(async () => ({ ok: true })),
  checkVerifyAttemptLockout: vi.fn(async () => ({ ok: true })),
  recordVerifyCodeMismatch: vi.fn(async () => {}),
}));

// ── enforceMinLatency / assertSameOriginJsonRequest mock ─────────────────────
const guardHolder = vi.hoisted(() => ({
  csrfOverride: null as null | (() => void),
}));

vi.mock("@/lib/utils", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/utils")>();
  return {
    ...original,
    enforceMinLatency: vi.fn(async () => {}),
    assertSameOriginJsonRequest: vi.fn((req: { headers: Headers }) => {
      if (guardHolder.csrfOverride) return guardHolder.csrfOverride();
      return original.assertSameOriginJsonRequest(req);
    }),
  };
});

// ── seed-defaults mock ───────────────────────────────────────────────────────
vi.mock("@/db/seed-defaults", () => ({
  seedDefaultsForUser: vi.fn(async () => {}),
}));

// ── 임포트 ────────────────────────────────────────────────────────────────────
import { makeTestDb, type TestDb } from "@/test/db";
import { users, pendingSignups } from "@/db/schema";
import { eq } from "drizzle-orm";
import { attemptCookieName } from "@/lib/auth-session";
import { normalizeForKeyUse, normalizeForStorageUse } from "@/lib/utils";

// start / verify / legacy route
import { POST as startPOST } from "@/app/api/auth/signup/start/route";
import { POST as verifyPOST } from "@/app/api/auth/signup/verify/route";
import { POST as legacyPOST } from "@/app/api/auth/signup/route";

// ── 상수 ──────────────────────────────────────────────────────────────────────
const BASE_ORIGIN = "http://localhost:3000";
const START_URL = `${BASE_ORIGIN}/api/auth/signup/start`;
const VERIFY_URL = `${BASE_ORIGIN}/api/auth/signup/verify`;
const LEGACY_URL = `${BASE_ORIGIN}/api/auth/signup`;

// ── 헬퍼 ─────────────────────────────────────────────────────────────────────

const db = () => dbHolder.db as TestDb;

/** Same-Origin JSON POST 요청 빌더 */
function makeJsonReq(
  url: string,
  body: unknown,
  opts: { origin?: string } = {},
): Request {
  const headers = new Headers();
  headers.set("content-type", "application/json");
  headers.set("origin", opts.origin ?? BASE_ORIGIN);
  return new Request(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

// ── 테스트 ────────────────────────────────────────────────────────────────────

describe("signup e2e 회귀 묶음", () => {
  beforeEach(async () => {
    // 공유 상태 초기화
    cookieHolder.store.clear();
    guardHolder.csrfOverride = null;
    vi.clearAllMocks();

    // 환경 변수
    process.env.OTP_PEPPER = "test-pepper-e2e";
    process.env.OTP_PEPPER_VERSION = "1";
    process.env.AUTH_SECRET = "test-auth-secret-32bytes-padding!!";
    process.env.APP_HOSTS = "localhost:3000";

    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // ────────────────────────────────────────────────────────────────────────────
  // 시나리오 1: [Security] Pending takeover 회귀
  //   공격자가 start로 pending 생성 → 공격자 attemptId 쿠키.
  //   피해자가 쿠키 없이(또는 다른 attemptId로) verify → users INSERT 0.
  // ────────────────────────────────────────────────────────────────────────────

  it("[Security] takeover: 공격자 startPOST로 pending 생성 → 피해자 쿠키 없이 verify → users INSERT 0", async () => {
    const victimEmail = "victim@example.com";

    // 공격자가 실제 start route를 호출해 pending + attempt 쿠키를 생성한다
    // (reserveSignupStart mock이 실제 pglite에 pending INSERT 수행).
    const startRes = await startPOST(
      makeJsonReq(START_URL, {
        email: victimEmail,
        password: "password123",
        name: "공격자가친피해자명의",
      }),
    );
    expect(startRes.status).toBe(200);
    expect(await startRes.json()).toEqual({ ok: true });

    // start가 실제로 attempt 쿠키를 cookieHolder(=공격자 브라우저)에 설정했는지 확인
    expect(cookieHolder.store.has(attemptCookieName())).toBe(true);
    // pending도 실제 DB에 생성됨
    const pendingRows = await db()
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, normalizeForKeyUse(victimEmail)));
    expect(pendingRows).toHaveLength(1);

    // 피해자 브라우저에는 attempt 쿠키가 없다 → 공격자 쿠키 제거로 모사
    cookieHolder.store.clear();

    // 피해자: 쿠키 없이 verify 요청 (공격자 attemptId를 모름)
    const res = await verifyPOST(
      makeJsonReq(VERIFY_URL, { email: victimEmail, code: FIXED_OTP_CODE }),
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // users INSERT 없음 — 핵심 보안 보장
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);
  });

  it("[Security] takeover: 공격자 startPOST로 pending 생성 → 피해자 다른 attemptId 쿠키 verify → users INSERT 0", async () => {
    const victimEmail = "victim2@example.com";
    const victimFakeAttemptId = "99999999-8888-7777-6666-aaaaaaaaaaaa";

    // 공격자가 실제 start route 호출 → pending + 공격자 쿠키 생성
    const startRes = await startPOST(
      makeJsonReq(START_URL, {
        email: victimEmail,
        password: "password123",
        name: "공격자",
      }),
    );
    expect(startRes.status).toBe(200);

    const attackerAttemptId = cookieHolder.store.get(attemptCookieName())?.value;
    expect(attackerAttemptId).toBeTruthy();

    // 피해자: 자신의(공격자와 다른) attemptId 쿠키로 verify 시도
    expect(victimFakeAttemptId).not.toBe(attackerAttemptId);
    cookieHolder.store.set(attemptCookieName(), { value: victimFakeAttemptId });

    const res = await verifyPOST(
      makeJsonReq(VERIFY_URL, { email: victimEmail, code: FIXED_OTP_CODE }),
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: false });

    // users INSERT 없음
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);
  });

  // ────────────────────────────────────────────────────────────────────────────
  // 시나리오 2: [Boundary] 이메일 정규화 회귀
  //   "User+a@Gmail.com"으로 start → "user@gmail.com"으로 verify.
  //   둘이 동일 emailKey(normalizeForKeyUse, Gmail-class dot/+ strip)로
  //   같은 pending을 가리켜 정상 동작하는지.
  // ────────────────────────────────────────────────────────────────────────────

  it("[Boundary] 이메일 정규화: startPOST(User+a@Gmail.com) → verifyPOST(user@gmail.com) → 동일 emailKey, 가입 성공", async () => {
    const startEmail = "User+a@Gmail.com";
    const verifyEmail = "user@gmail.com"; // + 태그 없는 변종
    const startEmailStorage = normalizeForStorageUse(startEmail); // "user+a@gmail.com"
    const expectedEmailKey = normalizeForKeyUse(startEmail);      // "user@gmail.com"

    // 전제 확인: 두 입력이 동일 emailKey로 수렴 + storage form은 다름
    expect(normalizeForKeyUse(startEmail)).toBe(normalizeForKeyUse(verifyEmail));
    expect(startEmailStorage).not.toBe(verifyEmail.toLowerCase());

    // start route를 실제로 호출 — signupSchema transform이 emailStorage/emailKey를
    // 산출하고, reserveSignupStart mock이 그 값을 pending에 INSERT한다.
    const startRes = await startPOST(
      makeJsonReq(START_URL, {
        email: startEmail,
        password: "password123",
        name: "지메일유저",
      }),
    );
    expect(startRes.status).toBe(200);
    expect(await startRes.json()).toEqual({ ok: true });

    // start가 산출·저장한 pending의 emailKey/emailStorage 검증 (정규화 회귀 핵심)
    const [pendingRow] = await db()
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, expectedEmailKey));
    expect(pendingRow).toBeTruthy();
    expect(pendingRow.emailKey).toBe(expectedEmailKey); // "user@gmail.com"
    expect(pendingRow.email).toBe(startEmailStorage);   // "user+a@gmail.com"

    // start가 attempt 쿠키를 실제로 설정 (verify가 이 쿠키를 읽는다)
    expect(cookieHolder.store.has(attemptCookieName())).toBe(true);

    // verify는 정규화된 변종(user@gmail.com)으로 요청 → 같은 emailKey로 매칭돼야 함
    const res = await verifyPOST(
      makeJsonReq(VERIFY_URL, { email: verifyEmail, code: FIXED_OTP_CODE }),
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: true });

    // users에 storage form(start 이메일 기준)으로 INSERT됨
    const usersInDb = await db()
      .select()
      .from(users)
      .where(eq(users.email, startEmailStorage));
    expect(usersInDb).toHaveLength(1);
    expect(usersInDb[0].emailVerifiedAt).toBeTruthy();

    // pending은 삭제됨
    const remaining = await db()
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, expectedEmailKey));
    expect(remaining).toHaveLength(0);
  });

  // ────────────────────────────────────────────────────────────────────────────
  // 시나리오 3: [Error] CSRF guard 회귀
  //   cross-origin Origin 헤더로 start/verify 호출 → 403 + side-effect 0
  // ────────────────────────────────────────────────────────────────────────────

  it("[Error] CSRF: cross-origin start → 403, DB/쿠키/발송 side-effect 0", async () => {
    const { sendVerificationEmail } = await import("@/lib/email/send-verification");
    const { preflightSignupStart, reserveSignupStart } = await import("@/lib/rate-limit");

    const res = await startPOST(
      makeJsonReq(
        START_URL,
        { email: "attacker@evil.com", password: "password123", name: "공격자" },
        { origin: "http://evil.com" },
      ),
    );
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json).toEqual({ ok: false });

    // rate-limit, 이메일 발송 미호출
    expect(preflightSignupStart).not.toHaveBeenCalled();
    expect(reserveSignupStart).not.toHaveBeenCalled();
    expect(sendVerificationEmail).not.toHaveBeenCalled();

    // DB side-effect 없음
    const pendingInDb = await db().select().from(pendingSignups);
    expect(pendingInDb).toHaveLength(0);

    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);

    // 쿠키 미설정
    expect(cookieHolder.store.has(attemptCookieName())).toBe(false);
  });

  it("[Error] CSRF: cross-origin verify → 403, users INSERT 0", async () => {
    // 유효한 pending이 존재해도(start 실제 호출로 생성) verify는 cross-origin이면
    // 본문 파싱 전에 403으로 거절돼야 한다 — pending이 있어도 가입으로 진행 금지.
    const email = "test@example.com";
    const startRes = await startPOST(
      makeJsonReq(START_URL, { email, password: "password123", name: "테스터" }),
    );
    expect(startRes.status).toBe(200);

    const res = await verifyPOST(
      makeJsonReq(
        VERIFY_URL,
        { email, code: FIXED_OTP_CODE },
        { origin: "http://evil.com" },
      ),
    );
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json).toEqual({ ok: false });

    // users INSERT 없음
    const usersInDb = await db().select().from(users);
    expect(usersInDb).toHaveLength(0);

    // pending은 그대로 남아 있어야 함 (CSRF 거절은 pending을 건드리지 않음)
    const remaining = await db()
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, normalizeForKeyUse(email)));
    expect(remaining).toHaveLength(1);
  });

  // ────────────────────────────────────────────────────────────────────────────
  // 시나리오 4: [Boundary] 세션 발급 실패 fallback 회귀
  //   올바른 코드로 verify하되 createSessionForUser가 throw → loginRequired
  //   반환 + users는 INSERT됨(세션만 실패).
  // ────────────────────────────────────────────────────────────────────────────

  it("[Boundary] 세션 발급 실패 fallback: {ok:true, verified:true, loginRequired:true} + users INSERT 성공", async () => {
    const email = "session-fail@example.com";

    // start route 실제 호출 → pending + attempt 쿠키 생성
    const startRes = await startPOST(
      makeJsonReq(START_URL, {
        email,
        password: "password123",
        name: "세션실패유저",
      }),
    );
    expect(startRes.status).toBe(200);
    expect(cookieHolder.store.has(attemptCookieName())).toBe(true);

    // next-auth/jwt encode가 throw되도록 mock (세션 발급만 실패)
    const { encode } = await import("next-auth/jwt");
    vi.mocked(encode).mockRejectedValueOnce(new Error("session service unavailable"));

    const res = await verifyPOST(
      makeJsonReq(VERIFY_URL, { email, code: FIXED_OTP_CODE }),
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, verified: true, loginRequired: true });

    // users INSERT는 성공됨 — 세션 실패와 무관하게 계정은 생성돼야 함
    const usersInDb = await db()
      .select()
      .from(users)
      .where(eq(users.email, normalizeForStorageUse(email)));
    expect(usersInDb).toHaveLength(1);
    expect(usersInDb[0].emailVerifiedAt).toBeTruthy();

    // pending 삭제됨
    const remaining = await db()
      .select()
      .from(pendingSignups)
      .where(eq(pendingSignups.emailKey, normalizeForKeyUse(email)));
    expect(remaining).toHaveLength(0);
  });

  // ────────────────────────────────────────────────────────────────────────────
  // 시나리오 5: [Boundary] 기존 라우트 prod 차단 회귀
  //   NODE_ENV=production 시뮬레이션 → POST /api/auth/signup → 410, users INSERT 0.
  // ────────────────────────────────────────────────────────────────────────────

  it("[Boundary] 기존 라우트 prod 차단: NODE_ENV=production → 410, users INSERT 0", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      const res = await legacyPOST(
        makeJsonReq(LEGACY_URL, {
          email: "prod-user@example.com",
          password: "password123",
          name: "프로드유저",
        }),
      );
      const json = await res.json();

      expect(res.status).toBe(410);
      expect(json).toEqual({ ok: false });

      // prod에서는 어떤 user도 INSERT되지 않아야 함
      const usersInDb = await db().select().from(users);
      expect(usersInDb).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
