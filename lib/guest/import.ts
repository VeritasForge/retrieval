import { eq } from "drizzle-orm";
import type { Db, Tx } from "@/db";
import { categories, guestImports, reviewSchedules, strategies, tasks } from "@/db/schema";
import type { GuestImportPayload } from "./import-schema";

export type GuestImportResult = {
  status: "imported" | "already_imported";
  taskCount: number;
};

/** 게스트 id → 계정 id 대응표에서 찾는다. 없으면 예외를 던져 호출한 쪽 트랜잭션 전체를 롤백시킨다. */
function lookup(map: Map<string, string>, guestRowId: string, label: string): string {
  const id = map.get(guestRowId);
  if (!id) throw new Error(`게스트 기록의 ${label}(${guestRowId})를 찾을 수 없습니다`);
  return id;
}

const toDate = (iso: string | null) => (iso === null ? null : new Date(iso));

/**
 * 게스트 기록을 userId 계정으로 옮긴다. 호출한 쪽의 트랜잭션(executor) 안에서 실행해야 한다.
 *
 * 1. guest_imports에 먼저 기록한다. 같은 guestId가 이미 있으면 아무것도 하지 않고 already_imported.
 *    (동시에 두 요청이 오면 PostgreSQL이 기본 키 충돌 검사에서 두 번째 INSERT를 첫 트랜잭션 종료까지 기다리게 하고,
 *    첫 트랜잭션이 커밋되면 두 번째는 아무 행도 넣지 않는다.)
 * 2. 카테고리: 모든 게스트 카테고리를 이름으로 맞춘다. 없으면 displayOrder를 현재 개수로 정해 새로 만든다.
 * 3. 전략: 과제가 쓰는 것만, 이름과 간격이 모두 같은 계정 전략에 연결한다. 없으면 일반 전략(isDefault false)으로 새로 만든다.
 * 4. 과제와 일정: 기존 항목과 비교하지 않고 전부 추가한다. id는 새로 만들고 상태·평점·시각·예정일·졸업 상태는 그대로 둔다.
 */
export async function importGuestData(
  executor: Db | Tx,
  userId: string,
  payload: GuestImportPayload,
): Promise<GuestImportResult> {
  const recorded = await executor
    .insert(guestImports)
    .values({ guestId: payload.guestId, userId })
    .onConflictDoNothing()
    .returning();
  if (recorded.length === 0) return { status: "already_imported", taskCount: 0 };

  const accountCategories = await executor
    .select()
    .from(categories)
    .where(eq(categories.userId, userId));
  const categoryIdMap = new Map<string, string>();
  for (const gc of payload.categories) {
    let match = accountCategories.find((c) => c.name === gc.name);
    if (!match) {
      [match] = await executor
        .insert(categories)
        .values({
          userId,
          name: gc.name,
          iconName: gc.iconName,
          colorHex: gc.colorHex,
          displayOrder: accountCategories.length,
          isDefault: false,
        })
        .returning();
      accountCategories.push(match);
    }
    categoryIdMap.set(gc.id, match.id);
  }

  const usedStrategyIds = new Set(payload.tasks.map((t) => t.strategyId));
  const accountStrategies = await executor
    .select()
    .from(strategies)
    .where(eq(strategies.userId, userId));
  const strategyIdMap = new Map<string, string>();
  for (const gs of payload.strategies) {
    if (!usedStrategyIds.has(gs.id)) continue;
    const intervalsKey = JSON.stringify(gs.intervals);
    let match = accountStrategies.find(
      (s) => s.name === gs.name && JSON.stringify(s.intervals) === intervalsKey,
    );
    if (!match) {
      [match] = await executor
        .insert(strategies)
        .values({ userId, name: gs.name, type: "fixed", intervals: gs.intervals, isDefault: false })
        .returning();
      accountStrategies.push(match);
    }
    strategyIdMap.set(gs.id, match.id);
  }

  const taskRows = payload.tasks.map((t) => ({
    id: crypto.randomUUID(),
    userId,
    categoryId: lookup(categoryIdMap, t.categoryId, "카테고리"),
    strategyId: lookup(strategyIdMap, t.strategyId, "전략"),
    title: t.title,
    studyDate: t.studyDate,
    level: t.level,
    graduated: t.graduated,
    graduatedAt: toDate(t.graduatedAt),
    createdAt: new Date(t.createdAt),
  }));
  const taskIdMap = new Map(payload.tasks.map((t, i) => [t.id, taskRows[i].id]));
  // 한 번의 INSERT로 넣는다. 상한(과제 200 × 10열, 일정 5000 × 8열)은 PostgreSQL 바인드 변수 한도(65535) 안이다.
  if (taskRows.length > 0) await executor.insert(tasks).values(taskRows);

  const reviewRows = payload.reviews.map((r) => ({
    userId,
    taskId: lookup(taskIdMap, r.taskId, "과제"),
    scheduledDate: r.scheduledDate,
    reviewOrder: r.reviewOrder,
    status: r.status,
    rating: r.rating,
    completedAt: toDate(r.completedAt),
    createdAt: new Date(r.createdAt),
  }));
  if (reviewRows.length > 0) await executor.insert(reviewSchedules).values(reviewRows);

  return { status: "imported", taskCount: taskRows.length };
}
