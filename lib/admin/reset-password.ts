import { eq } from "drizzle-orm";
import { hash as bcryptHash, compare as bcryptCompare } from "bcryptjs";
import { users } from "@/db/schema";
import { normalizeForStorageUse } from "@/lib/utils";
import { BCRYPT_COST } from "./guards";
// type-only — value `db` import 금지 (spec §6-3). db는 파라미터 주입.
import type { Db, Tx } from "@/db";

/**
 * 사용자 비밀번호를 재설정한다. storage exact 조회 → 없으면 throw → bcrypt(12) 해시 → UPDATE.
 * 평문은 해싱 직후 폐기하며, 반환·throw 어디에도 평문/해시를 포함하지 않는다 (spec §6-6).
 * 반환: 변경된 계정의 {id, email} (감사 로그용 — 해시 미포함).
 */
export async function resetUserPassword(
  db: Db | Tx,
  email: string,
  newPw: string,
): Promise<{ id: string; email: string | null }> {
  const storage = normalizeForStorageUse(email);
  const [user] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.email, storage))
    .limit(1);
  if (!user) {
    throw new Error(`계정을 찾을 수 없습니다: ${storage}`);
  }
  const passwordHash = await bcryptHash(newPw, BCRYPT_COST);
  await db.update(users).set({ passwordHash }).where(eq(users.id, user.id));
  return { id: user.id, email: user.email };
}

/**
 * 재설정 직후 검증(spec §5-7): 저장된 해시가 새 비밀번호와 일치하는지 확인한다.
 * 해시는 함수 내부에서만 읽혀 compare에 쓰이고 호출자에게 노출되지 않는다.
 * email로 재조회(정규화 일관) — 단일 운영자 가정이라 read-after-write로 충분 (spec §7).
 */
export async function verifyUserPassword(
  db: Db | Tx,
  email: string,
  pw: string,
): Promise<boolean> {
  const storage = normalizeForStorageUse(email);
  const [row] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, storage))
    .limit(1);
  if (!row || !row.passwordHash) return false;
  return bcryptCompare(pw, row.passwordHash);
}
