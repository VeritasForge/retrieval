// 최근 로그인 방식 쿠키의 이름·타입·파서. 브라우저 훅에서도 import되므로 next/headers를 import하지 않는다.
// 쿠키 쓰기(서버 전용)는 lib/last-login-server.ts에 있다.
import { isSocialProviderId, type SocialProviderId } from "@/lib/social-providers";

export const LAST_LOGIN_COOKIE = "last-login-method";

export type LoginMethod = "email" | SocialProviderId;

// document.cookie 형식("a=1; last-login-method=kakao")에서 값을 꺼낸다.
// 값이 알 수 없는 방식이거나 percent-encoding이 깨졌으면 null을 반환하고 throw하지 않는다.
export function parseLastLoginMethod(cookieHeader: string): LoginMethod | null {
  const prefix = `${LAST_LOGIN_COOKIE}=`;
  const pair = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  if (!pair) return null;

  let value: string;
  try {
    value = decodeURIComponent(pair.slice(prefix.length));
  } catch {
    return null;
  }

  if (value === "email") return "email";
  if (isSocialProviderId(value)) return value;
  return null;
}
