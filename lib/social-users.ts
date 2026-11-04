import { and, eq } from "drizzle-orm";
import type { Db, Tx } from "@/db";
import { users, userIdentities } from "@/db/schema";
import { seedDefaultsForUser } from "@/db/seed-defaults";

export type SocialIdentity = { provider: string; providerAccountId: string };

const UNIQUE_VIOLATION = "23505";

// drizzle가 드라이버 오류를 감싸는 경우(cause)까지 확인한다.
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  return e?.code === UNIQUE_VIOLATION || e?.cause?.code === UNIQUE_VIOLATION;
}

/** 소셜 계정(provider + 회원번호)에 연결된 사용자(id·저장된 이름). 없으면 null. */
export async function findUserByIdentity(
  db: Db | Tx,
  { provider, providerAccountId }: SocialIdentity,
): Promise<{ id: string; name: string } | null> {
  const [row] = await db
    .select({ id: users.id, name: users.name })
    .from(userIdentities)
    .innerJoin(users, eq(users.id, userIdentities.userId))
    .where(
      and(
        eq(userIdentities.provider, provider),
        eq(userIdentities.providerAccountId, providerAccountId),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * 소셜 사용자 생성: users INSERT(name만) + 기본 시드 + user_identities INSERT를 한 트랜잭션으로 실행.
 * 반환값은 DB에 저장된 행(id·이름)이다. 동시 요청·재제출 등으로 이미 연결된 계정이면(unique 위반)
 * 기존 사용자를 반환한다 — 이때 이름은 입력값이 아니라 처음 저장된 이름이다.
 */
export async function createSocialUser(
  db: Db,
  { name, provider, providerAccountId }: SocialIdentity & { name: string },
): Promise<{ id: string; name: string }> {
  try {
    return await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({ name })
        .returning({ id: users.id, name: users.name });
      await seedDefaultsForUser(u.id, tx);
      await tx.insert(userIdentities).values({ provider, providerAccountId, userId: u.id });
      return u;
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const existing = await findUserByIdentity(db, { provider, providerAccountId });
    if (existing) return existing;
    throw err;
  }
}
