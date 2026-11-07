import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  today,
  addDays,
  daysBetween,
  isPast,
  formatDate,
  kstDateOf,
  getKstDayOfWeek,
  normalizeForStorageUse,
  normalizeForKeyUse,
  _resetGmailClassCache,
  enforceMinLatency,
  SameOriginGuardError,
  assertSameOriginJsonRequest,
  _resetAppHostsCache,
} from "./utils";

describe("KST timezone utils", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("today()", () => {
    it("KST 자정 직후 — UTC 15:00은 다음날 00:00 KST", () => {
      // 2026-05-09 15:00 UTC = 2026-05-10 00:00 KST
      vi.setSystemTime(new Date("2026-05-09T15:00:00Z"));
      expect(today()).toBe("2026-05-10");
    });

    it("KST 자정 직전 — UTC 14:59은 같은날 23:59 KST", () => {
      // 2026-05-09 14:59 UTC = 2026-05-09 23:59 KST
      vi.setSystemTime(new Date("2026-05-09T14:59:00Z"));
      expect(today()).toBe("2026-05-09");
    });

    it("UTC 자정과 KST는 9시간 차이", () => {
      // 2026-05-09 00:00 UTC = 2026-05-09 09:00 KST → 2026-05-09
      vi.setSystemTime(new Date("2026-05-09T00:00:00Z"));
      expect(today()).toBe("2026-05-09");
    });
  });

  describe("addDays()", () => {
    it("양수 일수 추가", () => {
      expect(addDays("2026-01-01", 3)).toBe("2026-01-04");
    });

    it("음수 일수 빼기", () => {
      expect(addDays("2026-01-04", -3)).toBe("2026-01-01");
    });

    it("월 경계 넘기", () => {
      expect(addDays("2026-01-30", 5)).toBe("2026-02-04");
    });

    it("연도 경계 넘기", () => {
      expect(addDays("2025-12-30", 5)).toBe("2026-01-04");
    });

    it("0일 추가는 동일 날짜", () => {
      expect(addDays("2026-05-09", 0)).toBe("2026-05-09");
    });
  });

  describe("daysBetween()", () => {
    it("미래 - 과거 = 양수", () => {
      expect(daysBetween("2026-01-01", "2026-01-04")).toBe(3);
    });

    it("같은 날 = 0", () => {
      expect(daysBetween("2026-05-09", "2026-05-09")).toBe(0);
    });

    it("과거 - 미래 = 음수", () => {
      expect(daysBetween("2026-01-04", "2026-01-01")).toBe(-3);
    });

    it("월 경계 정확", () => {
      expect(daysBetween("2026-01-30", "2026-02-04")).toBe(5);
    });
  });

  describe("isPast()", () => {
    it("과거 날짜 true", () => {
      vi.setSystemTime(new Date("2026-05-09T03:00:00Z")); // KST 12:00
      expect(isPast("2026-05-08")).toBe(true);
    });

    it("오늘 false", () => {
      vi.setSystemTime(new Date("2026-05-09T03:00:00Z"));
      expect(isPast("2026-05-09")).toBe(false);
    });

    it("미래 false", () => {
      vi.setSystemTime(new Date("2026-05-09T03:00:00Z"));
      expect(isPast("2026-05-10")).toBe(false);
    });
  });

  describe("formatDate()", () => {
    it("ko-KR locale로 포맷", () => {
      const result = formatDate("2026-05-09");
      // ko-KR: "2026년 5월 9일"
      expect(result).toContain("2026");
      expect(result).toContain("5");
      expect(result).toContain("9");
    });
  });

  describe("getKstDayOfWeek()", () => {
    // [Happy]
    it("2026-05-22 (금) → 5", () => {
      expect(getKstDayOfWeek("2026-05-22")).toBe(5);
    });

    // [Boundary] 일요일
    it("2026-05-24 (일) → 0", () => {
      expect(getKstDayOfWeek("2026-05-24")).toBe(0);
    });

    // [Boundary] 토요일
    it("2026-05-23 (토) → 6", () => {
      expect(getKstDayOfWeek("2026-05-23")).toBe(6);
    });

    // [Boundary] 월 경계
    it("2026-06-01 (월) → 1", () => {
      expect(getKstDayOfWeek("2026-06-01")).toBe(1);
    });

    // [Boundary] 년 경계
    it("2026-01-01 (목) → 4", () => {
      expect(getKstDayOfWeek("2026-01-01")).toBe(4);
    });

    // [Error] — pure function이며 외부 IO 부재. 산술 함수로 invalid 입력은
    // 호출 측 책임 (statistics 라우트에서 today() 결과만 전달, 형식 보장).
    // CLAUDE.md TDD 규칙의 "외부 호출/IO 부재로 예외 케이스 없음" 예외 적용.
  });
});

// ===== Task 0.2: normalizeForStorageUse + normalizeForKeyUse =====
// [Error] 케이스 N/A — 순수 문자열 정규화 함수, 외부 IO/throw 분기 없음.
// CLAUDE.md TDD 규칙의 "외부 호출/IO 부재로 예외 케이스 없음" 예외 적용.
describe("normalizeForStorageUse() / normalizeForKeyUse()", () => {
  const originalGmailEnv = process.env.GMAIL_CLASS_DOMAINS;

  beforeEach(() => {
    // 각 테스트 시작 시 env 와 cache를 깨끗하게.
    delete process.env.GMAIL_CLASS_DOMAINS;
    _resetGmailClassCache();
  });

  afterEach(() => {
    if (originalGmailEnv === undefined) delete process.env.GMAIL_CLASS_DOMAINS;
    else process.env.GMAIL_CLASS_DOMAINS = originalGmailEnv;
    _resetGmailClassCache();
  });

  // [Happy]
  it("[Happy] normalizeForStorageUse trims and lowercases", () => {
    expect(normalizeForStorageUse("  User@X.Com  ")).toBe("user@x.com");
  });

  // [Boundary]
  it("[Boundary] normalizeForStorageUse preserves dots and plus tag", () => {
    expect(normalizeForStorageUse("u.s.e.r+tag@gmail.com")).toBe(
      "u.s.e.r+tag@gmail.com",
    );
  });

  // [Happy]
  it("[Happy] normalizeForKeyUse strips dots and plus tag for gmail", () => {
    expect(normalizeForKeyUse("u.s.e.r+spam@Gmail.com")).toBe("user@gmail.com");
  });

  // [Boundary]
  it("[Boundary] normalizeForKeyUse keeps dots/plus for non-gmail", () => {
    expect(normalizeForKeyUse("U.ser+x@naver.com")).toBe("u.ser+x@naver.com");
  });

  // [Boundary]
  it("[Boundary] normalizeForKeyUse treats googlemail.com as gmail class", () => {
    expect(normalizeForKeyUse("a.b@googlemail.com")).toBe("ab@googlemail.com");
  });

  // [Boundary] custom env list
  it("[Boundary] custom GMAIL_CLASS_DOMAINS env overrides default", () => {
    process.env.GMAIL_CLASS_DOMAINS = "custom.com";
    _resetGmailClassCache();
    expect(normalizeForKeyUse("a.b@custom.com")).toBe("ab@custom.com");
    // gmail.com no longer in class
    expect(normalizeForKeyUse("a.b@gmail.com")).toBe("a.b@gmail.com");
  });

  // [Boundary] missing local or domain
  it("[Boundary] missing @ — returns storage form as-is", () => {
    expect(normalizeForKeyUse("noatsign")).toBe("noatsign");
  });

  // [Boundary] empty local part
  it("[Boundary] empty local part — returns storage form as-is", () => {
    expect(normalizeForKeyUse("@gmail.com")).toBe("@gmail.com");
  });

  // [Boundary] empty domain part
  it("[Boundary] empty domain part — returns storage form as-is", () => {
    expect(normalizeForKeyUse("user@")).toBe("user@");
  });

  // [Boundary] cache hit path (call twice — second uses cached Set)
  it("[Boundary] cache returns same domain set on repeated calls", () => {
    expect(normalizeForKeyUse("a.b@gmail.com")).toBe("ab@gmail.com");
    // second call — hits cached branch
    expect(normalizeForKeyUse("c.d+x@gmail.com")).toBe("cd@gmail.com");
  });
});

// ===== Task 0.3: enforceMinLatency =====
// [Error] 케이스 N/A — Promise/setTimeout만 사용, throw 분기 없음.
describe("enforceMinLatency()", () => {
  // [Happy]
  it("[Happy] waits until floor when elapsed < floor", async () => {
    const start = Date.now();
    await enforceMinLatency(start, 200, 0);
    const elapsed = Date.now() - start;
    // Node setTimeout may fire ~1ms early in some envs; allow ≥195ms.
    expect(elapsed).toBeGreaterThanOrEqual(195);
  });

  // [Boundary]
  it("[Boundary] no-op when elapsed >= floor", async () => {
    const fakeStart = Date.now() - 1000;
    const t0 = Date.now();
    await enforceMinLatency(fakeStart, 200, 0);
    const wait = Date.now() - t0;
    expect(wait).toBeLessThan(50);
  });

  // [Boundary] default floor from env var (RATE_LIMIT_TIMING_FLOOR_MS)
  it("[Boundary] respects RATE_LIMIT_TIMING_FLOOR_MS env default", async () => {
    const originalEnv = process.env.RATE_LIMIT_TIMING_FLOOR_MS;
    process.env.RATE_LIMIT_TIMING_FLOOR_MS = "150";
    try {
      const start = Date.now();
      // Don't pass floorMs — picks from env default.
      await enforceMinLatency(start, undefined as unknown as number, 0);
      const elapsed = Date.now() - start;
      // Node setTimeout may fire ~1ms early in some envs; allow ≥145ms.
      expect(elapsed).toBeGreaterThanOrEqual(145);
    } finally {
      if (originalEnv === undefined) delete process.env.RATE_LIMIT_TIMING_FLOOR_MS;
      else process.env.RATE_LIMIT_TIMING_FLOOR_MS = originalEnv;
    }
  });

  // [Boundary] jitter is bounded — with jitter=50, total delay <= floor+50+slack
  it("[Boundary] jitter adds at most jitterMs to floor", async () => {
    const start = Date.now();
    await enforceMinLatency(start, 100, 50);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(100);
    expect(elapsed).toBeLessThan(100 + 50 + 100); // 100 slack for CI
  });

  // [Boundary] floorMs default param (no arg + RATE_LIMIT_TIMING_FLOOR_MS unset) → uses 800 fallback
  it("[Boundary] default 800ms floor when floorMs omitted and env unset", async () => {
    const originalEnv = process.env.RATE_LIMIT_TIMING_FLOOR_MS;
    delete process.env.RATE_LIMIT_TIMING_FLOOR_MS;
    try {
      // Pass startMs well in the past so the function no-ops immediately — avoids 800ms wait.
      const fakeStart = Date.now() - 2000;
      const t0 = Date.now();
      // No floorMs arg → default = Number(undefined ?? 800) = 800; elapsed>floor → no-op
      await enforceMinLatency(fakeStart);
      expect(Date.now() - t0).toBeLessThan(50);
    } finally {
      if (originalEnv === undefined) delete process.env.RATE_LIMIT_TIMING_FLOOR_MS;
      else process.env.RATE_LIMIT_TIMING_FLOOR_MS = originalEnv;
    }
  });
});

// ===== Task 0.4: assertSameOriginJsonRequest =====
describe("assertSameOriginJsonRequest()", () => {
  const originalAppHosts = process.env.APP_HOSTS;

  beforeEach(() => {
    delete process.env.APP_HOSTS;
    _resetAppHostsCache();
  });

  afterEach(() => {
    if (originalAppHosts === undefined) delete process.env.APP_HOSTS;
    else process.env.APP_HOSTS = originalAppHosts;
    _resetAppHostsCache();
  });

  // [Happy]
  it("[Happy] same-origin JSON POST passes with default APP_HOSTS", () => {
    const headers = new Headers({
      "content-type": "application/json",
      origin: "http://localhost:3000",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).not.toThrow();
  });

  // [Happy]
  it("[Happy] Content-Type with charset parameter passes", () => {
    const headers = new Headers({
      "content-type": "application/json; charset=utf-8",
      origin: "http://localhost:3000",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).not.toThrow();
  });

  // [Boundary] Referer fallback when Origin absent
  it("[Boundary] Origin missing + Referer same-origin passes", () => {
    const headers = new Headers({
      "content-type": "application/json",
      referer: "http://localhost:3000/api/auth/signup/start",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).not.toThrow();
  });

  // [Boundary] custom APP_HOSTS
  it("[Boundary] custom APP_HOSTS env list allows configured host", () => {
    process.env.APP_HOSTS = "app.example.com";
    _resetAppHostsCache();
    const headers = new Headers({
      "content-type": "application/json",
      origin: "https://app.example.com",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).not.toThrow();
  });

  // [Boundary] cache hit on repeated call
  it("[Boundary] appHosts cache hit on repeated call", () => {
    const headers = new Headers({
      "content-type": "application/json",
      origin: "http://localhost:3000",
    });
    // second call — exercises the cached-set branch
    expect(() => assertSameOriginJsonRequest({ headers })).not.toThrow();
    expect(() => assertSameOriginJsonRequest({ headers })).not.toThrow();
  });

  // [Error] cross-origin Origin
  it("[Error] cross-origin Origin throws SameOriginGuardError (origin mismatch)", () => {
    const headers = new Headers({
      "content-type": "application/json",
      origin: "http://evil.example.com",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).toThrow(
      SameOriginGuardError,
    );
    try {
      assertSameOriginJsonRequest({ headers });
    } catch (e) {
      expect((e as Error).message).toBe("origin mismatch");
    }
  });

  // [Error] cross-origin Referer (when Origin absent)
  it("[Error] cross-origin Referer throws SameOriginGuardError (referer mismatch)", () => {
    const headers = new Headers({
      "content-type": "application/json",
      referer: "http://evil.example.com/path",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).toThrow(
      SameOriginGuardError,
    );
    try {
      assertSameOriginJsonRequest({ headers });
    } catch (e) {
      expect((e as Error).message).toBe("referer mismatch");
    }
  });

  // [Error] text/plain content-type
  it("[Error] text/plain content-type throws (invalid content-type)", () => {
    const headers = new Headers({
      "content-type": "text/plain",
      origin: "http://localhost:3000",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).toThrow(
      SameOriginGuardError,
    );
    try {
      assertSameOriginJsonRequest({ headers });
    } catch (e) {
      expect((e as Error).message).toBe("invalid content-type");
    }
  });

  // [Error] form-encoded content-type
  it("[Error] application/x-www-form-urlencoded throws (invalid content-type)", () => {
    const headers = new Headers({
      "content-type": "application/x-www-form-urlencoded",
      origin: "http://localhost:3000",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).toThrow(
      SameOriginGuardError,
    );
    try {
      assertSameOriginJsonRequest({ headers });
    } catch (e) {
      expect((e as Error).message).toBe("invalid content-type");
    }
  });

  // [Error] missing both Origin and Referer
  it("[Error] missing both Origin and Referer throws (missing origin and referer)", () => {
    const headers = new Headers({
      "content-type": "application/json",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).toThrow(
      SameOriginGuardError,
    );
    try {
      assertSameOriginJsonRequest({ headers });
    } catch (e) {
      expect((e as Error).message).toBe("missing origin and referer");
    }
  });

  // [Error] missing content-type header entirely
  it("[Error] missing content-type header throws (invalid content-type)", () => {
    const headers = new Headers({
      origin: "http://localhost:3000",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).toThrow(
      SameOriginGuardError,
    );
    try {
      assertSameOriginJsonRequest({ headers });
    } catch (e) {
      expect((e as Error).message).toBe("invalid content-type");
    }
  });

  // [Error] malformed Origin URL (safeUrl returns null)
  it("[Error] malformed Origin URL throws (origin mismatch)", () => {
    const headers = new Headers({
      "content-type": "application/json",
      origin: "not-a-url",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).toThrow(
      SameOriginGuardError,
    );
    try {
      assertSameOriginJsonRequest({ headers });
    } catch (e) {
      expect((e as Error).message).toBe("origin mismatch");
    }
  });

  // [Error] malformed Referer URL (safeUrl returns null, no Origin)
  it("[Error] malformed Referer URL throws (referer mismatch)", () => {
    const headers = new Headers({
      "content-type": "application/json",
      referer: "not-a-url",
    });
    expect(() => assertSameOriginJsonRequest({ headers })).toThrow(
      SameOriginGuardError,
    );
    try {
      assertSameOriginJsonRequest({ headers });
    } catch (e) {
      expect((e as Error).message).toBe("referer mismatch");
    }
  });
});

describe("kstDateOf", () => {
  it("UTC 15:00은 KST 다음 날 자정이다", () => {
    expect(kstDateOf("2026-11-06T15:00:00Z")).toBe("2026-11-07");
  });

  it("UTC 14:59:59는 KST 같은 날이다", () => {
    expect(kstDateOf("2026-11-06T14:59:59Z")).toBe("2026-11-06");
  });

  it("Date 인스턴스도 받는다", () => {
    expect(kstDateOf(new Date("2026-11-06T15:00:00Z"))).toBe("2026-11-07");
  });
});
