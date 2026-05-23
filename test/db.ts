import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";

// cwd(process.cwd())에 의존하지 않도록 이 파일 기준 절대경로로 해석 (rl-verify N1).
// fileURLToPath는 모든 Node LTS에서 동작 (import.meta.dirname은 21.2+ 전용 — kieran-ts K-002).
const MIGRATIONS_DIR = fileURLToPath(new URL("../drizzle", import.meta.url));

/**
 * 격리된 인메모리 PostgreSQL(PGLite) 테스트 DB를 생성한다.
 * - 매 호출마다 새 인스턴스(휘발성) → 테스트 간/병렬 격리
 * - drizzle/ 마이그레이션을 그대로 적용 (실제 스키마와 동일)
 *
 * 반환 `client`: Phase 2에서 raw SQL seed / 명시적 close() 용도로 사용 예정 (현재 미소비).
 * 참고: ORM insert/select는 drizzle 스키마 키(passwordHash)를 쓴다 (SQL 컬럼명 password_hash 아님).
 */
export async function makeTestDb() {
  const client = new PGlite(); // in-memory, ephemeral
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return { db, client };
}

/** makeTestDb가 반환하는 drizzle DB 타입 — route 테스트에서 `@/db` mock 홀더 타이핑에 사용. */
export type TestDb = Awaited<ReturnType<typeof makeTestDb>>["db"];
