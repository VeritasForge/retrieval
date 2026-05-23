import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";

// cwd(process.cwd())에 의존하지 않도록 이 파일 기준 절대경로로 해석 (rl-verify N1)
const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../drizzle");

/**
 * 격리된 인메모리 PostgreSQL(PGLite) 테스트 DB를 생성한다.
 * - 매 호출마다 새 인스턴스(휘발성) → 테스트 간/병렬 격리
 * - drizzle/ 마이그레이션을 그대로 적용 (실제 스키마와 동일)
 *
 * 참고: ORM insert/select는 drizzle 스키마 키(passwordHash)를 쓴다
 *       (SQL 컬럼명 password_hash 아님).
 */
export async function makeTestDb() {
  const client = new PGlite(); // in-memory, ephemeral
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return { db, client };
}
