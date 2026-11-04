import { encode } from "next-auth/jwt"; // @auth/core/jwt 직접 import 금지 — next-auth/jwt re-export
import { cookies } from "next/headers";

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
