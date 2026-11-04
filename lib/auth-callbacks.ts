import type { Session, User } from "next-auth";
import type { JWT } from "next-auth/jwt";

/**
 * NextAuth `jwt` 콜백의 핵심 로직. NextAuth() 설정 객체 내부에 인라인되어 있으면
 * 단위 테스트가 불가능하므로 추출. (auth.ts는 NextAuth glue만 남기고 이 함수를 호출)
 *
 * 세션 계약: 최초 로그인 시(`user` 존재) JWT에 user.id를 스탬프한다.
 * 이후 요청(`user` 부재)에는 토큰을 그대로 통과시켜 id를 유지한다.
 *
 * @returns id가 스탬프된(또는 그대로 통과된) JWT
 */
export function jwtCallback({
  token,
  user,
}: {
  token: JWT;
  user?: User | null;
}): JWT {
  if (user) {
    token.id = user.id;
  }
  return token;
}

/**
 * NextAuth `session` 콜백의 핵심 로직. JWT의 id를 세션 user에 매핑.
 *
 * 세션 계약: 클라이언트에 노출되는 `session.user.id`를 토큰의 id로 채운다.
 * (types/next-auth.d.ts에서 Session.user.id를 string으로 선언)
 *
 * 소셜 가입 대기 토큰이면 `pendingSocialSignup`만 true로 둔다. 회원번호(token.pendingSocial)는
 * 브라우저에 노출되지 않도록 session에 복사하지 않는다.
 *
 * @returns user.id가 매핑된 Session
 */
export function sessionCallback({
  session,
  token,
}: {
  session: Session;
  token: JWT;
}): Session {
  session.user.id = token.id as string;
  session.pendingSocialSignup = !!token.pendingSocial;
  return session;
}
