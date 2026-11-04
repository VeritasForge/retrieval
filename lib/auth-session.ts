import { encode, decode } from "next-auth/jwt"; // @auth/core/jwt 직접 import 금지 — next-auth/jwt re-export
import { cookies } from "next/headers";
import type { SocialProviderId } from "@/lib/social-providers";

export const SESSION_MAX_AGE = 30 * 24 * 60 * 60; // 30일
export const ATTEMPT_MAX_AGE = 600; // 10분 (pending expiresAt 동기)

export function sessionCookieName(): string {
  return process.env.NODE_ENV === "production"
    ? "__Secure-authjs.session-token"
    : "authjs.session-token";
}

// v9 S5: __Secure- prefix는 Secure 속성 필수 → 브라우저가 non-secure(dev http) 쿠키를 거부.
// dev에서는 prefix 없는 이름으로, prod에서는 __Secure-로 분기.
export function attemptCookieName(): string {
  return process.env.NODE_ENV === "production"
    ? "__Secure-signup-attempt"
    : "signup-attempt";
}

export async function createSessionForUser(user: {
  id: string;
  email: string | null;
  name: string;
}) {
  const cookieName = sessionCookieName();
  const useSecure = process.env.NODE_ENV === "production";
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET required");
  const token = await encode({
    secret,
    salt: cookieName,
    maxAge: SESSION_MAX_AGE,
    token: { sub: user.id, id: user.id, email: user.email, name: user.name },
  });
  const store = await cookies();
  store.set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: useSecure,
    maxAge: SESSION_MAX_AGE,
  });
}

/**
 * 세션 쿠키(HttpOnly·암호화)에 든 소셜 가입 대기 정보를 읽는다.
 * 쿠키 없음·해독 실패·대기 정보 없음(정식 세션)·AUTH_SECRET 없음이면 null.
 * 회원번호는 이 경로로만 얻는다 — 요청 body의 값은 신뢰하지 않는다.
 */
export async function readPendingSocial(): Promise<{
  provider: SocialProviderId;
  providerAccountId: string;
} | null> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) return null;
  const cookieName = sessionCookieName();
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  try {
    const payload = await decode({ token, secret, salt: cookieName });
    return payload?.pendingSocial ?? null;
  } catch {
    return null;
  }
}

export async function setAttemptCookie(attemptId: string) {
  const useSecure = process.env.NODE_ENV === "production";
  (await cookies()).set(attemptCookieName(), attemptId, {
    httpOnly: true,
    secure: useSecure,
    sameSite: "strict",
    path: "/api/auth/signup",
    maxAge: ATTEMPT_MAX_AGE,
  });
}

export async function readAttemptCookie(): Promise<string | null> {
  return (await cookies()).get(attemptCookieName())?.value ?? null;
}
