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

// v9 P0-2: db 또는 transaction(tx) 둘 다 받는 executor 타입.
// /verify 성공 트랜잭션에서 seedDefaultsForUser(userId, tx)로 호출하면 users INSERT와
// 원자적으로 묶여 롤백 시 seed도 함께 취소됨. CLI/dev는 default(db)로 후방 호환.
type Executor = Db | Tx;

export const DEFAULT_CATEGORIES = [
  { name: "독서", iconName: "menu_book", colorHex: "10B981", displayOrder: 0 },
  { name: "알고리즘", iconName: "code", colorHex: "6366F1", displayOrder: 1 },
  { name: "강의", iconName: "school", colorHex: "F59E0B", displayOrder: 2 },
  { name: "메모", iconName: "description", colorHex: "F43F5E", displayOrder: 3 },
  { name: "CS", iconName: "cpu", colorHex: "8B5CF6", displayOrder: 4 },
  { name: "System Design", iconName: "network", colorHex: "0EA5E9", displayOrder: 5 },
] as const;

export const DEFAULT_STRATEGIES = [
  { name: "에빙하우스 (표준)", type: "fixed" as const, intervals: [1, 3, 7, 14, 30] },
  { name: "피보나치 (자연)", type: "fixed" as const, intervals: [1, 2, 3, 5, 8, 13] },
  { name: "단기 집중 (스피드)", type: "fixed" as const, intervals: [1, 3, 6, 10] },
  { name: "SM-2 (적응형)", type: "sm2" as const, intervals: null },
] as const;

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
