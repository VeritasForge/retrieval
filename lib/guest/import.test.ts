// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import {
  users,
  categories,
  strategies,
  tasks,
  reviewSchedules,
  guestImports,
} from "@/db/schema";

// seedDefaultsForUser가 기본 executor로 쓰는 `@/db`를 PGLite 인스턴스로 교체 (기존 테스트 패턴 동일).
const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

import { seedDefaultsForUser } from "@/db/seed-defaults";
import { importGuestData } from "./import";
import type { GuestImportPayload } from "./import-schema";

const db = () => dbHolder.db as TestDb;

// 테스트는 PGLite, prod는 node-postgres 드라이버 — tx의 QueryResultHKT만 다르고
// select/insert 표면은 구조적으로 동일하므로 명시 캐스트해 전달한다 (db/seed-defaults.test.ts와 같은 방식).
type Executor = Parameters<typeof importGuestData>[0];

function runImport(userId: string, payload: GuestImportPayload) {
  return db().transaction((tx) => importGuestData(tx as unknown as Executor, userId, payload));
}

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

const NOW = "2026-11-01T09:00:00.000Z";
const EBBINGHAUS = { name: "에빙하우스 (표준)", intervals: [1, 3, 7, 14, 30] };
const FIBONACCI = { name: "피보나치 (자연)", intervals: [1, 2, 3, 5, 8, 13] };
const SPEED = { name: "단기 집중 (스피드)", intervals: [1, 3, 6, 10] };

function guestCategory(name: string, displayOrder = 0) {
  return {
    id: crypto.randomUUID(),
    name,
    iconName: "menu_book",
    colorHex: "10B981",
    displayOrder,
    isDefault: true,
    createdAt: NOW,
  };
}

function guestStrategy(s: { name: string; intervals: number[] }) {
  return {
    id: crypto.randomUUID(),
    name: s.name,
    type: "fixed" as const,
    intervals: [...s.intervals],
    isDefault: true,
    createdAt: NOW,
  };
}

function guestTask(categoryId: string, strategyId: string, title = "책 1장") {
  return {
    id: crypto.randomUUID(),
    categoryId,
    strategyId,
    title,
    studyDate: "2026-11-01",
    level: 1,
    graduated: false,
    graduatedAt: null,
    createdAt: NOW,
  };
}

function completedReview(taskId: string) {
  return {
    id: crypto.randomUUID(),
    taskId,
    scheduledDate: "2026-11-02",
    reviewOrder: 0,
    status: "completed" as const,
    rating: 2,
    completedAt: "2026-11-02T10:30:00.000Z",
    createdAt: NOW,
  };
}

function pendingReview(taskId: string) {
  return {
    id: crypto.randomUUID(),
    taskId,
    scheduledDate: "2026-11-04",
    reviewOrder: 1,
    status: "pending" as const,
    rating: null,
    completedAt: null,
    createdAt: NOW,
  };
}

/** 카테고리 1개, 전략 1개(에빙하우스), 과제 1개, 일정 2개(완료 1, 대기 1)인 기본 게스트 기록. */
function basicPayload(): GuestImportPayload {
  const cat = guestCategory("독서");
  const strat = guestStrategy(EBBINGHAUS);
  const task = guestTask(cat.id, strat.id);
  return {
    guestId: crypto.randomUUID(),
    categories: [cat],
    strategies: [strat],
    tasks: [task],
    reviews: [completedReview(task.id), pendingReview(task.id)],
  };
}

const userTasks = (userId: string) => db().select().from(tasks).where(eq(tasks.userId, userId));
const userReviews = (userId: string) =>
  db().select().from(reviewSchedules).where(eq(reviewSchedules.userId, userId));
const userCategories = (userId: string) =>
  db().select().from(categories).where(eq(categories.userId, userId));
const userStrategies = (userId: string) =>
  db().select().from(strategies).where(eq(strategies.userId, userId));

describe("importGuestData", () => {
  beforeEach(async () => {
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  it("처음 가져오면 과제와 일정이 계정에 추가되고 과제 수를 돌려준다", async () => {
    const userId = await seedUser();
    await seedDefaultsForUser(userId);
    const payload = basicPayload();

    const result = await runImport(userId, payload);

    expect(result).toEqual({ status: "imported", taskCount: 1 });
    const savedTasks = await userTasks(userId);
    expect(savedTasks).toHaveLength(1);
    // id는 서버가 새로 만든다
    expect(savedTasks[0].id).not.toBe(payload.tasks[0].id);
    expect(savedTasks[0].title).toBe("책 1장");
    expect(savedTasks[0].studyDate).toBe("2026-11-01");
    expect(savedTasks[0].level).toBe(1);

    const savedReviews = await userReviews(userId);
    expect(savedReviews).toHaveLength(2);
    for (const r of savedReviews) {
      expect(r.taskId).toBe(savedTasks[0].id);
      expect(payload.reviews.map((g) => g.id)).not.toContain(r.id);
    }

    const history = await db().select().from(guestImports);
    expect(history).toHaveLength(1);
    expect(history[0].guestId).toBe(payload.guestId);
    expect(history[0].userId).toBe(userId);
  });

  it("완료된 일정의 상태, 평점, 완료 시각, 예정일과 졸업 상태가 그대로 보존된다", async () => {
    const userId = await seedUser();
    await seedDefaultsForUser(userId);
    const payload = basicPayload();
    payload.tasks[0] = {
      ...payload.tasks[0],
      level: 5,
      graduated: true,
      graduatedAt: "2026-11-05T08:00:00.000Z",
    };

    await runImport(userId, payload);

    const [task] = await userTasks(userId);
    expect(task.graduated).toBe(true);
    expect(task.graduatedAt?.toISOString()).toBe("2026-11-05T08:00:00.000Z");
    expect(task.level).toBe(5);
    expect(task.createdAt.toISOString()).toBe(NOW);

    const reviews = await userReviews(userId);
    const completed = reviews.find((r) => r.reviewOrder === 0)!;
    expect(completed.status).toBe("completed");
    expect(completed.rating).toBe(2);
    expect(completed.completedAt?.toISOString()).toBe("2026-11-02T10:30:00.000Z");
    expect(completed.scheduledDate).toBe("2026-11-02");

    const pending = reviews.find((r) => r.reviewOrder === 1)!;
    expect(pending.status).toBe("pending");
    expect(pending.rating).toBeNull();
    expect(pending.completedAt).toBeNull();
    expect(pending.scheduledDate).toBe("2026-11-04");
  });

  it("카테고리는 같은 이름이 있으면 재사용하고 없으면 새로 만든다", async () => {
    const userId = await seedUser();
    await seedDefaultsForUser(userId); // 기본 카테고리 6개(독서 포함)
    const before = await userCategories(userId);
    const accountReading = before.find((c) => c.name === "독서")!;

    const reading = guestCategory("독서");
    const fresh = { ...guestCategory("새 카테고리", 6), iconName: "star", colorHex: "123456", isDefault: false };
    const unused = guestCategory("안 쓰는 카테고리", 7);
    const strat = guestStrategy(EBBINGHAUS);
    const t1 = guestTask(reading.id, strat.id, "과제1");
    const t2 = guestTask(fresh.id, strat.id, "과제2");

    await runImport(userId, {
      guestId: crypto.randomUUID(),
      categories: [reading, fresh, unused],
      strategies: [strat],
      tasks: [t1, t2],
      reviews: [],
    });

    const after = await userCategories(userId);
    expect(after).toHaveLength(8);
    expect(after.filter((c) => c.name === "독서")).toHaveLength(1);

    const created = after.find((c) => c.name === "새 카테고리")!;
    expect(created.displayOrder).toBe(6);
    expect(created.isDefault).toBe(false);
    expect(created.iconName).toBe("star");
    expect(created.colorHex).toBe("123456");
    const createdUnused = after.find((c) => c.name === "안 쓰는 카테고리")!;
    expect(createdUnused.displayOrder).toBe(7);
    expect(createdUnused.isDefault).toBe(false);

    const saved = await userTasks(userId);
    expect(saved.find((t) => t.title === "과제1")!.categoryId).toBe(accountReading.id);
    expect(saved.find((t) => t.title === "과제2")!.categoryId).toBe(created.id);
  });

  it("이름과 간격이 같은 전략이 있으면 그것에 연결한다", async () => {
    const userId = await seedUser();
    await seedDefaultsForUser(userId);
    const accountStrats = await userStrategies(userId);
    const accountEbbinghaus = accountStrats.find((s) => s.name === EBBINGHAUS.name)!;

    await runImport(userId, basicPayload());

    expect(await userStrategies(userId)).toHaveLength(accountStrats.length);
    const [task] = await userTasks(userId);
    expect(task.strategyId).toBe(accountEbbinghaus.id);
  });

  it("기본 전략의 이름을 바꾼 계정은 같은 이름과 간격의 일반 전략(isDefault false)을 새로 만들어 연결한다", async () => {
    const userId = await seedUser();
    await seedDefaultsForUser(userId);
    await db()
      .update(strategies)
      .set({ name: "내가 바꾼 이름" })
      .where(and(eq(strategies.userId, userId), eq(strategies.name, EBBINGHAUS.name)));
    const before = await userStrategies(userId);

    await runImport(userId, basicPayload());

    const after = await userStrategies(userId);
    expect(after).toHaveLength(before.length + 1);
    const created = after.find((s) => s.name === EBBINGHAUS.name)!;
    expect(created.intervals).toEqual(EBBINGHAUS.intervals);
    expect(created.type).toBe("fixed");
    expect(created.isDefault).toBe(false);
    const [task] = await userTasks(userId);
    expect(task.strategyId).toBe(created.id);
  });

  it("기본 전략의 간격만 바꾼 계정도 같은 이름과 간격의 일반 전략을 새로 만들어 연결한다", async () => {
    const userId = await seedUser();
    await seedDefaultsForUser(userId);
    const [changed] = await db()
      .update(strategies)
      .set({ intervals: [2, 4, 8] })
      .where(and(eq(strategies.userId, userId), eq(strategies.name, EBBINGHAUS.name)))
      .returning();
    const before = await userStrategies(userId);

    await runImport(userId, basicPayload());

    const after = await userStrategies(userId);
    expect(after).toHaveLength(before.length + 1);
    const created = after.find(
      (s) => s.name === EBBINGHAUS.name && s.id !== changed.id,
    )!;
    expect(created.intervals).toEqual(EBBINGHAUS.intervals);
    expect(created.isDefault).toBe(false);
    const [task] = await userTasks(userId);
    expect(task.strategyId).toBe(created.id);
  });

  it("과제가 쓰지 않는 전략은 만들지 않는다", async () => {
    const userId = await seedUser(); // 전략이 하나도 없는 계정
    const cat = guestCategory("독서");
    const used = guestStrategy(FIBONACCI);
    const task = guestTask(cat.id, used.id);

    await runImport(userId, {
      guestId: crypto.randomUUID(),
      categories: [cat],
      strategies: [guestStrategy(EBBINGHAUS), used, guestStrategy(SPEED)],
      tasks: [task],
      reviews: [],
    });

    const after = await userStrategies(userId);
    expect(after).toHaveLength(1);
    expect(after[0].name).toBe(FIBONACCI.name);
    expect(after[0].intervals).toEqual(FIBONACCI.intervals);
  });

  it("같은 guestId로 두 번 가져오면 두 번째는 already_imported이고 행이 늘지 않는다", async () => {
    const userId = await seedUser();
    await seedDefaultsForUser(userId);
    const payload = basicPayload();

    const first = await runImport(userId, payload);
    const second = await runImport(userId, payload);

    expect(first).toEqual({ status: "imported", taskCount: 1 });
    expect(second).toEqual({ status: "already_imported", taskCount: 0 });
    expect(await userTasks(userId)).toHaveLength(1);
    expect(await userReviews(userId)).toHaveLength(2);
    expect(await userCategories(userId)).toHaveLength(6);
    expect(await db().select().from(guestImports)).toHaveLength(1);
  });

  it("동시에 두 번 호출해도 한 번만 반영된다", async () => {
    const userId = await seedUser();
    await seedDefaultsForUser(userId);
    const payload = basicPayload();

    const results = await Promise.all([runImport(userId, payload), runImport(userId, payload)]);

    expect(results.map((r) => r.status).sort()).toEqual(["already_imported", "imported"]);
    expect(await userTasks(userId)).toHaveLength(1);
    expect(await userReviews(userId)).toHaveLength(2);
    expect(await db().select().from(guestImports)).toHaveLength(1);
  });

  it("도중에 실패하면 guest_imports 기록도 함께 되돌려진다", async () => {
    const userId = await seedUser(); // 카테고리·전략이 없는 계정 → 가져오기가 새로 만든 행이 남는지 확인 가능
    const payload = basicPayload();
    const broken: GuestImportPayload = {
      ...payload,
      // 존재하지 않는 과제를 가리키는 일정
      reviews: [...payload.reviews, pendingReview(crypto.randomUUID())],
    };

    await expect(runImport(userId, broken)).rejects.toThrow();

    expect(await db().select().from(guestImports)).toHaveLength(0);
    expect(await userTasks(userId)).toHaveLength(0);
    expect(await userReviews(userId)).toHaveLength(0);
    expect(await userCategories(userId)).toHaveLength(0);
    expect(await userStrategies(userId)).toHaveLength(0);

    // 기록이 되돌려졌으므로 같은 guestId로 다시 가져올 수 있다
    expect(await runImport(userId, payload)).toEqual({ status: "imported", taskCount: 1 });
  });

  it("과제가 없으면 이력만 남기고 과제 수 0을 돌려준다", async () => {
    const userId = await seedUser();
    const payload: GuestImportPayload = {
      guestId: crypto.randomUUID(),
      categories: [],
      strategies: [guestStrategy(EBBINGHAUS)],
      tasks: [],
      reviews: [],
    };

    expect(await runImport(userId, payload)).toEqual({ status: "imported", taskCount: 0 });
    expect(await db().select().from(guestImports)).toHaveLength(1);
    expect(await userStrategies(userId)).toHaveLength(0);
  });
});
