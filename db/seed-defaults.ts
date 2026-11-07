/**
 * 기본 카테고리 및 전략 시드 데이터
 *
 * 신규 사용자 가입 시 또는 DB 초기화 후 복원 시 사용
 * Flutter 버전 default_categories.dart + seed_default_strategies.dart에서 이식
 *
 * 실행: npx tsx db/seed-defaults.ts
 */

import { pathToFileURL } from "node:url";
import { db, type Db, type Tx } from "./index";
import { categories, strategies } from "./schema";
import { eq } from "drizzle-orm";
import { DEFAULT_CATEGORIES, DEFAULT_STRATEGIES } from "@/lib/default-data";

// v9 P0-2: db 또는 transaction(tx) 둘 다 받는 executor 타입.
// /verify 성공 트랜잭션에서 seedDefaultsForUser(userId, tx)로 호출하면 users INSERT와
// 원자적으로 묶여 롤백 시 seed도 함께 취소됨. CLI/dev는 default(db)로 후방 호환.
type Executor = Db | Tx;

// 상수는 클라이언트에서도 쓰도록 lib/default-data.ts로 옮겼다. 기존 import 경로 유지를 위해 다시 내보낸다.
export { DEFAULT_CATEGORIES, DEFAULT_STRATEGIES };

export async function seedDefaultsForUser(userId: string, executor: Executor = db) {
  const existingCats = await executor.select().from(categories).where(eq(categories.userId, userId));
  if (existingCats.length === 0) {
    for (const cat of DEFAULT_CATEGORIES) {
      await executor.insert(categories).values({ userId, ...cat, isDefault: true });
    }
    console.log(`Seeded ${DEFAULT_CATEGORIES.length} categories for user ${userId}`);
  }

  const existingStrats = await executor.select().from(strategies).where(eq(strategies.userId, userId));
  if (existingStrats.length === 0) {
    for (const strat of DEFAULT_STRATEGIES) {
      await executor.insert(strategies).values({
        userId,
        name: strat.name,
        type: strat.type,
        intervals: strat.intervals as number[] | null,
        isDefault: true,
      });
    }
    console.log(`Seeded ${DEFAULT_STRATEGIES.length} strategies for user ${userId}`);
  }
}

// CLI 실행 시 모든 사용자에 대해 시딩
async function main() {
  const { users } = await import("./schema");
  const allUsers = await db.select().from(users);
  for (const user of allUsers) {
    await seedDefaultsForUser(user.id);
  }
  console.log("Seed complete");
  process.exit(0);
}

// CLI로 직접 실행될 때만 main()을 돌린다 (`npx tsx db/seed-defaults.ts`).
// 가드가 없으면 이 모듈을 import하는 순간(테스트 러너 포함) main()+process.exit가
// 실행되어 프로세스를 죽인다. import.meta.url(이 모듈 경로)과 process.argv[1](실행
// 엔트리 경로)을 비교해, 엔트리로 실행된 경우에만 main을 호출한다. import 시엔 둘이
// 달라 실행되지 않으므로 라이브러리(seedDefaultsForUser)로 안전하게 쓸 수 있다.
// pathToFileURL로 argv[1]을 file URL로 변환해 비교 — 경로에 공백/특수문자가 있어도
// percent-encoding이 import.meta.url과 일관되게 일치한다(수동 `file://` 결합은 불일치 위험).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
