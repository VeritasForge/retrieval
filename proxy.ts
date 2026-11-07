import { auth } from "@/lib/auth";

export const proxy = auth((req) => {
  const { pathname } = req.nextUrl;
  const isLoggedIn = !!req.auth;
  const isSocialSignupPage = pathname.startsWith("/signup/social");
  const isAuthPage =
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/join");

  // 소셜 가입 대기 세션은 이름 입력 화면(/signup/social)만 접근 가능하다.
  // 가장 먼저 검사해야 한다 — 대기 세션도 req.auth가 truthy라서 아래 분기로 내려가면
  // /signup/social → / → /signup/social 무한 redirect가 생긴다.
  if (req.auth?.pendingSocialSignup) {
    if (isSocialSignupPage) {
      return;
    }
    return Response.redirect(new URL("/signup/social", req.nextUrl));
  }

  // 세션이 없으면 /signup/social도 보호 페이지와 같이 /login으로 보낸다.
  if (isSocialSignupPage) {
    return Response.redirect(
      new URL(isLoggedIn ? "/" : "/login", req.nextUrl),
    );
  }

  if (isAuthPage) {
    if (isLoggedIn) {
      return Response.redirect(new URL("/", req.nextUrl));
    }
    return;
  }

  // 비로그인이어도 메인 경로는 통과한다 — 게스트 체험 모드. 게스트 여부는
  // app/(main)/layout.tsx가 세션으로 판별한다. 서버 /api/*는 proxy 밖이며 각자 로그인을 요구한다.
});

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
