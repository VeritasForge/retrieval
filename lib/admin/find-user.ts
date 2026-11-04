import { eq } from "drizzle-orm";
import { users } from "@/db/schema";
import { normalizeForStorageUse, normalizeForKeyUse } from "@/lib/utils";
// type-only — value `db` import 금지(즉시 연결 부작용). db는 파라미터로 주입받는다 (spec §6-3).
import type { Db, Tx } from "@/db";

// 관리자에게 노출하는 안전한 사용자 view — passwordHash 절대 미포함 (spec §4).
export type AdminUserView = {
  id: string;
  email: string | null;
  name: string;
  emailVerifiedAt: Date | null;
  createdAt: Date;
};

/**
 * 이메일로 사용자를 조회한다. storage 정규화(trim+lower) 후 exact 매칭(로그인과 일관).
 * passwordHash를 select에서 제외해 해시가 호출자에게 흘러가지 않도록 한다.
 * users.email 이중 unique 보장으로 최대 1행 (spec §8).
 */
export async function findUserByEmail(
  db: Db | Tx,
  email: string,
): Promise<AdminUserView | null> {
  const storage = normalizeForStorageUse(email);
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      emailVerifiedAt: users.emailVerifiedAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.email, storage))
    .limit(1);
  return row ?? null;
}

/**
 * storage exact 조회 + (미스 시) gmail-class key-form 2차 조회(읽기 전용 안내용).
 * find 커맨드의 fallback 분기 로직을 코어로 두어 테스트 가능하게 한다 (spec §6-8).
 *
 * 비대칭 한계: 저장 이메일이 key-canonical 형태(예: foobar@gmail.com)일 때만 hint가 잡힌다.
 * 점/+별칭으로 *저장*된 계정은 surface하지 못한다 (users에 email_key 컬럼이 없어 역방향 매칭 불가).
 * best-effort 힌트이며 대상 특정(reset)에는 쓰지 않는다 (spec §6-7).
 */
export async function findUserWithKeyFallback(
  db: Db | Tx,
  email: string,
): Promise<{ exact: AdminUserView | null; hint: AdminUserView | null }> {
  const exact = await findUserByEmail(db, email);
  if (exact) return { exact, hint: null };

  const keyForm = normalizeForKeyUse(email);
  // key-form이 storage-form과 같으면(non-gmail 등) 위 조회와 동일 → 중복 조회 불필요.
  if (keyForm === normalizeForStorageUse(email)) return { exact: null, hint: null };

  const hint = await findUserByEmail(db, keyForm);
  return { exact: null, hint };
}
