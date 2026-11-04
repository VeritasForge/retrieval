// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// next/headers의 cookies()를 Map 기반 in-memory store로 대체.
// store.set(name, value, options) → 옵션까지 기록해 [Boundary] 검증에 사용.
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

// encode()는 결정적 stub으로 대체 — 실제 JWE 암호화 대신 호출 인자를 캡처하고
// 예측 가능한 토큰 문자열을 반환해 쿠키 set 동작을 검증한다.
const encodeHolder = vi.hoisted(() => ({
  calls: [] as Array<Record<string, unknown>>,
}));

// decode()는 테스트별로 반환값·throw를 바꿀 수 있도록 holder의 구현을 호출한다.
const decodeHolder = vi.hoisted(() => ({
  calls: [] as Array<Record<string, unknown>>,
  impl: (async () => null) as () => Promise<unknown>,
}));

vi.mock("next-auth/jwt", () => ({
  encode: async (params: Record<string, unknown>) => {
    encodeHolder.calls.push(params);
    return "encoded-jwt-token";
  },
  decode: async (params: Record<string, unknown>) => {
    decodeHolder.calls.push(params);
    return decodeHolder.impl();
  },
}));

import {
  SESSION_MAX_AGE,
  ATTEMPT_MAX_AGE,
  sessionCookieName,
  attemptCookieName,
  createSessionForUser,
  setAttemptCookie,
  readAttemptCookie,
  readPendingSocial,
} from "./auth-session";

const store = () => cookieHolder.store;

describe("auth-session", () => {
  beforeEach(() => {
    cookieHolder.store.clear();
    encodeHolder.calls = [];
    decodeHolder.calls = [];
    decodeHolder.impl = async () => null;
    process.env.AUTH_SECRET = "test-secret-value";
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("상수", () => {
    // [Boundary] 명세 상수 값 고정 — 30일 / 10분
    it("[Boundary] SESSION_MAX_AGE=30일, ATTEMPT_MAX_AGE=600초", () => {
      expect(SESSION_MAX_AGE).toBe(30 * 24 * 60 * 60);
      expect(ATTEMPT_MAX_AGE).toBe(600);
    });
  });

  describe("attemptCookieName", () => {
    // [Boundary] dev (NODE_ENV !== production) → prefix 없는 이름
    it("[Boundary] dev → 'signup-attempt'", () => {
      vi.stubEnv("NODE_ENV", "development");
      expect(attemptCookieName()).toBe("signup-attempt");
    });

    // [Boundary] production → __Secure- prefix
    it("[Boundary] production → '__Secure-signup-attempt'", () => {
      vi.stubEnv("NODE_ENV", "production");
      expect(attemptCookieName()).toBe("__Secure-signup-attempt");
    });
  });

  describe("sessionCookieName", () => {
    // [Boundary] dev → prefix 없는 authjs.session-token
    it("[Boundary] dev → 'authjs.session-token'", () => {
      vi.stubEnv("NODE_ENV", "development");
      expect(sessionCookieName()).toBe("authjs.session-token");
    });

    // [Boundary] production → __Secure-authjs.session-token
    it("[Boundary] production → '__Secure-authjs.session-token'", () => {
      vi.stubEnv("NODE_ENV", "production");
      expect(sessionCookieName()).toBe("__Secure-authjs.session-token");
    });
  });

  describe("attempt 쿠키 round-trip", () => {
    // [Happy] set → read 동일 attemptId 반환
    it("[Happy] setAttemptCookie → readAttemptCookie 동일 값 반환", async () => {
      vi.stubEnv("NODE_ENV", "development");
      await setAttemptCookie("attempt-xyz");
      expect(await readAttemptCookie()).toBe("attempt-xyz");
    });

    // [Boundary] 쿠키 부재 시 null
    it("[Boundary] 쿠키 없으면 readAttemptCookie() → null", async () => {
      vi.stubEnv("NODE_ENV", "development");
      expect(await readAttemptCookie()).toBeNull();
    });

    // [Boundary] setAttemptCookie 옵션: httpOnly / sameSite=strict / path / maxAge
    it("[Boundary] setAttemptCookie 옵션 (httpOnly·strict·path·maxAge)", async () => {
      vi.stubEnv("NODE_ENV", "development");
      await setAttemptCookie("attempt-opts");
      const entry = store().get(attemptCookieName());
      expect(entry?.options).toMatchObject({
        httpOnly: true,
        sameSite: "strict",
        path: "/api/auth/signup",
        maxAge: ATTEMPT_MAX_AGE,
      });
    });

    // [Boundary] production → secure=true 로 set
    it("[Boundary] production에서 setAttemptCookie secure=true", async () => {
      vi.stubEnv("NODE_ENV", "production");
      await setAttemptCookie("attempt-prod");
      const entry = store().get(attemptCookieName());
      expect(entry?.options).toMatchObject({ secure: true });
    });
  });

  describe("createSessionForUser", () => {
    const user = { id: "u-1", email: "u@test.com", name: "유저" };

    // [Happy] sessionCookieName() 이름으로 httpOnly+lax+path=/ 쿠키 set
    it("[Happy] 세션 쿠키 set (httpOnly·lax·path=/)", async () => {
      vi.stubEnv("NODE_ENV", "development");
      await createSessionForUser(user);
      const entry = store().get(sessionCookieName());
      expect(entry?.value).toBe("encoded-jwt-token");
      expect(entry?.options).toMatchObject({
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_MAX_AGE,
      });
    });

    // [Happy] encode()에 salt=cookieName, maxAge, token payload 전달
    it("[Happy] encode()에 salt·maxAge·token payload 전달", async () => {
      vi.stubEnv("NODE_ENV", "development");
      await createSessionForUser(user);
      expect(encodeHolder.calls).toHaveLength(1);
      expect(encodeHolder.calls[0]).toMatchObject({
        secret: "test-secret-value",
        salt: sessionCookieName(),
        maxAge: SESSION_MAX_AGE,
        token: { sub: "u-1", id: "u-1", email: "u@test.com", name: "유저" },
      });
    });

    // [Error] AUTH_SECRET 누락 시 throw (세션 발급 실패 → route에서 catch)
    it("[Error] AUTH_SECRET 없으면 throw", async () => {
      vi.stubEnv("NODE_ENV", "development");
      delete process.env.AUTH_SECRET;
      await expect(createSessionForUser(user)).rejects.toThrow("AUTH_SECRET required");
    });
  });

  describe("readPendingSocial", () => {
    const pending = { provider: "kakao", providerAccountId: "4123" };
    const setSessionCookie = () =>
      store().set(sessionCookieName(), { value: "pending-jwt-token" });

    // [Happy] 대기 토큰 쿠키 → decode(secret·salt=쿠키 이름) 후 pendingSocial 반환
    it("[Happy] 대기 토큰이면 pendingSocial 반환", async () => {
      vi.stubEnv("NODE_ENV", "development");
      setSessionCookie();
      decodeHolder.impl = async () => ({ sub: "4123", pendingSocial: pending });
      expect(await readPendingSocial()).toEqual(pending);
      expect(decodeHolder.calls).toEqual([
        { token: "pending-jwt-token", secret: "test-secret-value", salt: sessionCookieName() },
      ]);
    });

    // [Boundary] 세션 쿠키 없음 → null, decode 미호출
    it("[Boundary] 세션 쿠키 없으면 null", async () => {
      vi.stubEnv("NODE_ENV", "development");
      expect(await readPendingSocial()).toBeNull();
      expect(decodeHolder.calls).toHaveLength(0);
    });

    // [Error] 해독 실패(throw) → null (예외 전파 안 함)
    it("[Error] decode가 throw하면 null", async () => {
      vi.stubEnv("NODE_ENV", "development");
      setSessionCookie();
      decodeHolder.impl = async () => {
        throw new Error("JWEDecryptionFailed");
      };
      expect(await readPendingSocial()).toBeNull();
    });

    // [Boundary] 정식 세션 토큰(pendingSocial 없음) → null
    it("[Boundary] pendingSocial 없는 토큰이면 null", async () => {
      vi.stubEnv("NODE_ENV", "development");
      setSessionCookie();
      decodeHolder.impl = async () => ({ sub: "u-1", id: "u-1" });
      expect(await readPendingSocial()).toBeNull();
    });

    // [Boundary] decode가 null 반환(만료 등) → null
    it("[Boundary] decode가 null을 반환하면 null", async () => {
      vi.stubEnv("NODE_ENV", "development");
      setSessionCookie();
      expect(await readPendingSocial()).toBeNull();
    });

    // [Error] AUTH_SECRET 없음 → null, decode 미호출
    it("[Error] AUTH_SECRET 없으면 null", async () => {
      vi.stubEnv("NODE_ENV", "development");
      delete process.env.AUTH_SECRET;
      setSessionCookie();
      expect(await readPendingSocial()).toBeNull();
      expect(decodeHolder.calls).toHaveLength(0);
    });
  });
});
