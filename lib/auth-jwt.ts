import type { Account, User } from "next-auth";
import type { JWT } from "next-auth/jwt";
import { db } from "@/db";
import { jwtCallback } from "@/lib/auth-callbacks";
import { recordLastLoginMethod } from "@/lib/last-login-server";
import { errorLogFields } from "@/lib/log-fields";
import { isSocialProviderId } from "@/lib/social-providers";
import { findUserByIdentity } from "@/lib/social-users";

/**
 * NextAuth `jwt` 콜백. 로그인 방식에 따라 토큰을 만든다.
 *
 * - 소셜 로그인(account.type이 credentials가 아닌 모든 로그인 — oauth·oidc 포함): 연결된 사용자가 있으면 정식 토큰, 없으면 가입 대기 토큰을 **새 객체로** 반환한다.
 *   기본 토큰의 name·email·picture(소셜 프로필)는 저장하지 않기 위해 버린다.
 *   정식 토큰의 name은 카카오 프로필이 아니라 사용자가 이름 입력 화면에서 입력해 DB에 저장한 이름이다.
 * - 이메일 로그인: 기존 jwtCallback에 위임한다.
 * - 세션 읽기(user 부재): 기존 jwtCallback에 위임한다(쿠키 기록 없음).
 */
export async function authJwtCallback(params: {
  token: JWT;
  user?: User | null;
  account?: Account | null;
}): Promise<JWT> {
  const { user, account } = params;

  // credentials가 아닌 모든 account(oauth·oidc 등)는 소셜 분기다. 목록에 없는 provider는 아래에서
  // throw한다 — 이메일 분기로 새면 DB에 없는 임의 uuid로 정식 세션이 만들어지기 때문이다.
  if (user && account && account.type !== "credentials") {
    const provider = account.provider;
    if (!isSocialProviderId(provider)) {
      throw new Error(`지원하지 않는 소셜 로그인 제공자: ${provider}`);
    }

    await recordLastLoginMethod(provider);
    const { providerAccountId } = account;
    let linked;
    try {
      linked = await findUserByIdentity(db, { provider, providerAccountId });
    } catch (err) {
      // Auth.js 기본 로거가 오류를 그대로 출력하는데, DrizzleQueryError에는 params(provider·회원번호)가
      // 들어 있다. message·cause·params를 버리고 이름과 Postgres 코드만 담은 오류로 다시 던진다.
      const { name, code } = errorLogFields(err);
      throw new Error(`소셜 계정 조회 실패 (${code ? `${name}, ${code}` : name})`);
    }
    if (linked) {
      return { sub: linked.id, id: linked.id, name: linked.name };
    }
    return { sub: providerAccountId, pendingSocial: { provider, providerAccountId } };
  }

  if (user) {
    await recordLastLoginMethod("email");
  }
  return jwtCallback(params);
}
