import { compare } from "bcryptjs";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { normalizeForStorageUse } from "@/lib/utils";

export type AuthUser = { id: string; email: string | null; name: string };

/**
 * Credentials 로그인의 핵심 검증 로직. next-auth `authorize` 콜백에서 추출.
 *
 * 동작:
 *  - 입력 email을 normalizeForStorageUse(lower+trim)로 정규화 후 조회 (v9 P0-1)
 *  - bcrypt compare로 비밀번호 검증 (불일치 시 null)
 *
 * @returns 인증 성공 시 세션 user 객체, 실패 시 null
 */
export async function verifyCredentials(
  email: string,
  password: string
): Promise<AuthUser | null> {
  const emailNormalized = normalizeForStorageUse(email);
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, emailNormalized))
    .limit(1);

  // passwordHash NULL = 소셜 전용 계정 등 비밀번호 로그인 불가 행 → compare 없이 거부
  if (!user || !user.passwordHash) return null;

  const isValid = await compare(password, user.passwordHash);
  if (!isValid) return null;

  return { id: user.id, email: user.email, name: user.name };
}
