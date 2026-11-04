// 최근 로그인 방식 쿠키 쓰기. 서버 코드(route handler)에서만 호출한다.
import { cookies } from "next/headers";
import { LAST_LOGIN_COOKIE, type LoginMethod } from "@/lib/last-login";

// HttpOnly가 아니다: 브라우저 훅이 document.cookie로 읽어 "최근 사용" 배지를 그려야 한다. 값은 민감하지 않다.
export async function recordLastLoginMethod(method: LoginMethod): Promise<void> {
  (await cookies()).set(LAST_LOGIN_COOKIE, method, {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 365 * 24 * 60 * 60,
  });
}
