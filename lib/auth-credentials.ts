import { compare } from "bcryptjs";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";

export type AuthUser = { id: string; email: string; name: string };

/**
 * Credentials 로그인의 핵심 검증 로직. next-auth `authorize` 콜백에서 추출.
 * (NextAuth() 설정 내부에 인라인되어 있으면 단위 테스트가 불가능하므로 분리)
 *
 * 동작:
 *  - 이메일로 user를 조회 (없으면 null)
 *  - dev 환경 + test@test.com 임시 우회 (기존 동작 보존)
 *  - bcrypt compare로 비밀번호 검증 (불일치 시 null)
 *
 * @returns 인증 성공 시 세션 user 객체, 실패 시 null
 */
export async function verifyCredentials(
  email: string,
  password: string
): Promise<AuthUser | null> {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!user) return null;

  // TODO: 임시 자동 로그인 우회 (dev only) - 반드시 제거할 것
  if (process.env.NODE_ENV === "development" && email === "test@test.com") {
    return { id: user.id, email: user.email, name: user.name };
  }

  const isValid = await compare(password, user.passwordHash);
  if (!isValid) return null;

  return { id: user.id, email: user.email, name: user.name };
}
