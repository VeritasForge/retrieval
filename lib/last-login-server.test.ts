// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// ── next/headers cookies mock ────────────────────────────────────────────────
// Map 기반 in-memory store — recordLastLoginMethod가 쿠키를 어떤 옵션으로 쓰는지 검증한다.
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

import { recordLastLoginMethod } from "./last-login-server";

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

describe("recordLastLoginMethod", () => {
  beforeEach(() => {
    cookieHolder.store.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // [Happy]
  it("[Happy] 카카오 로그인 방식을 쿠키에 기록한다", async () => {
    await recordLastLoginMethod("kakao");

    expect(cookieHolder.store.get("last-login-method")).toMatchObject({
      value: "kakao",
      options: {
        httpOnly: false,
        maxAge: ONE_YEAR_SECONDS,
        path: "/",
        sameSite: "lax",
      },
    });
  });

  it("[Happy] 이메일 로그인 방식을 쿠키에 기록한다", async () => {
    await recordLastLoginMethod("email");

    expect(cookieHolder.store.get("last-login-method")?.value).toBe("email");
  });

  // [Boundary]
  it("[Boundary] 개발 환경(NODE_ENV !== production)에서는 secure: false", async () => {
    vi.stubEnv("NODE_ENV", "development");

    await recordLastLoginMethod("kakao");

    expect(cookieHolder.store.get("last-login-method")?.options).toMatchObject({
      secure: false,
    });
  });

  it("[Boundary] production에서는 secure: true", async () => {
    vi.stubEnv("NODE_ENV", "production");

    await recordLastLoginMethod("kakao");

    expect(cookieHolder.store.get("last-login-method")?.options).toMatchObject({
      secure: true,
    });
  });
});
