// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import { users, categories, strategies, tasks, reviewSchedules, guestImports } from "@/db/schema";
import { GUEST_CATEGORY_LIMIT, IMPORT_MAX_TASKS } from "@/lib/guest/limits";

// ── mock 선언 (hoisting) ──────────────────────────────────────────────
const auth = await vi.hoisted(async () => {
  const { createAuthMock } = await import("@/test/auth");
  return createAuthMock();
});
vi.mock("@/lib/auth-utils", () => auth.module);

const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

import { POST } from "./route";

const db = () => dbHolder.db as TestDb;

async function seedUser(email: string) {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

function postReq(body: unknown) {
  return new Request("http://localhost/api/guest/import", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const NOW = "2026-11-01T09:00:00.000Z";

/** 브라우저 저장소의 GuestData와 같은 모양(userId "guest", SM-2 필드 포함)으로 만든 본문. */
function guestBody(taskCount = 1) {
  const cat = {
    id: crypto.randomUUID(),
    userId: "guest",
    name: "독서",
    iconName: "menu_book",
    colorHex: "10B981",
    displayOrder: 0,
    isDefault: true,
    createdAt: NOW,
  };
  const strat = {
    id: crypto.randomUUID(),
    userId: "guest",
    name: "에빙하우스 (표준)",
    type: "fixed",
    intervals: [1, 3, 7, 14, 30],
    isDefault: true,
    createdAt: NOW,
  };
  const taskList = Array.from({ length: taskCount }, (_, i) => ({
    id: crypto.randomUUID(),
    userId: "guest",
    categoryId: cat.id,
    strategyId: strat.id,
    title: `과제${i}`,
    studyDate: "2026-11-01",
    level: 0,
    easinessFactor: 2.5,
    interval: 0,
    repetitions: 0,
    graduated: false,
    graduatedAt: null,
    createdAt: NOW,
  }));
  const reviews = taskList.slice(0, 1).map((t) => ({
    id: crypto.randomUUID(),
    userId: "guest",
    taskId: t.id,
    scheduledDate: "2026-11-02",
    reviewOrder: 0,
    status: "pending",
    rating: null,
    completedAt: null,
    createdAt: NOW,
  }));
  return {
    version: 1,
    guestId: crypto.randomUUID(),
    firstUsedAt: NOW,
    categories: [cat],
    strategies: [strat],
    tasks: taskList,
    reviews,
    dismissed: { firstSessionCard: true, expiryModal: false },
  };
}

describe("POST /api/guest/import", () => {
  beforeEach(async () => {
    auth.reset();
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  it("미인증이면 401", async () => {
    auth.setUserId(null);
    const res = await POST(postReq(guestBody()));
    expect(res.status).toBe(401);
    expect(await db().select().from(guestImports)).toHaveLength(0);
  });

  it("잘못된 본문이면 400", async () => {
    const userId = await seedUser("a@test.com");
    auth.setUserId(userId);
    const res = await POST(postReq({ ...guestBody(), guestId: "not-a-uuid" }));
    expect(res.status).toBe(400);
    expect(await db().select().from(guestImports)).toHaveLength(0);
  });

  it("JSON이 아닌 본문이면 400", async () => {
    const userId = await seedUser("a@test.com");
    auth.setUserId(userId);
    const res = await POST(postReq("{not json"));
    expect(res.status).toBe(400);
  });

  it("과제가 상한을 넘으면 400", async () => {
    const userId = await seedUser("a@test.com");
    auth.setUserId(userId);
    const res = await POST(postReq(guestBody(IMPORT_MAX_TASKS + 1)));
    expect(res.status).toBe(400);
    expect(await db().select().from(tasks)).toHaveLength(0);
  });

  it("과제가 상한과 같으면 가져온다", async () => {
    const userId = await seedUser("a@test.com");
    auth.setUserId(userId);
    const res = await POST(postReq(guestBody(IMPORT_MAX_TASKS)));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "imported", taskCount: IMPORT_MAX_TASKS });
  });

  /** guestBody에 이름이 서로 다른 카테고리를 덧붙여 카테고리가 모두 count개가 되게 한다. */
  function withCategories(count: number) {
    const body = guestBody();
    const base = body.categories[0];
    const extra = Array.from({ length: count - 1 }, (_, i) => ({
      ...base,
      id: crypto.randomUUID(),
      name: `카테고리${i}`,
      displayOrder: i + 1,
    }));
    return { ...body, categories: [base, ...extra] };
  }

  it("카테고리 1000개는 가져오고 1001개는 400으로 거절한다", async () => {
    const userId = await seedUser("a@test.com");
    auth.setUserId(userId);

    const over = await POST(postReq(withCategories(GUEST_CATEGORY_LIMIT + 1)));
    expect(over.status).toBe(400);
    expect(await db().select().from(categories)).toHaveLength(0);

    const ok = await POST(postReq(withCategories(GUEST_CATEGORY_LIMIT)));
    expect(ok.status).toBe(200);
    expect(await db().select().from(categories).where(eq(categories.userId, userId))).toHaveLength(
      GUEST_CATEGORY_LIMIT,
    );
  });

  it.each([
    [
      "과제가 본문에 없는 카테고리를 가리키면 400",
      (b: ReturnType<typeof guestBody>) => {
        b.tasks[0].categoryId = crypto.randomUUID();
      },
    ],
    [
      "과제가 본문에 없는 전략을 가리키면 400",
      (b: ReturnType<typeof guestBody>) => {
        b.tasks[0].strategyId = crypto.randomUUID();
      },
    ],
    [
      "일정이 본문에 없는 과제를 가리키면 400",
      (b: ReturnType<typeof guestBody>) => {
        b.reviews[0].taskId = crypto.randomUUID();
      },
    ],
  ])("%s", async (_name, breakIt) => {
    const userId = await seedUser("a@test.com");
    auth.setUserId(userId);
    const body = guestBody();
    breakIt(body);
    const res = await POST(postReq(body));
    expect(res.status).toBe(400);
    expect(await db().select().from(guestImports)).toHaveLength(0);
  });

  it("처음 가져오면 200과 상태, 과제 수를 돌려주고 두 번째는 already_imported", async () => {
    const userId = await seedUser("a@test.com");
    auth.setUserId(userId);
    const body = guestBody(2);

    const first = await POST(postReq(body));
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ status: "imported", taskCount: 2 });

    const second = await POST(postReq(body));
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ status: "already_imported", taskCount: 0 });
    expect(await db().select().from(tasks)).toHaveLength(2);
  });

  it("본문에 userId가 있어도 무시하고 세션 사용자로만 저장한다", async () => {
    const me = await seedUser("me@test.com");
    const victim = await seedUser("victim@test.com");
    auth.setUserId(me);
    const body = guestBody();
    const forged = {
      ...body,
      userId: victim,
      categories: body.categories.map((c) => ({ ...c, userId: victim })),
      strategies: body.strategies.map((s) => ({ ...s, userId: victim })),
      tasks: body.tasks.map((t) => ({ ...t, userId: victim })),
      reviews: body.reviews.map((r) => ({ ...r, userId: victim })),
    };

    const res = await POST(postReq(forged));
    expect(res.status).toBe(200);

    const savedTasks = await db().select().from(tasks);
    expect(savedTasks).toHaveLength(1);
    expect(savedTasks[0].userId).toBe(me);
    const savedReviews = await db().select().from(reviewSchedules);
    expect(savedReviews.every((r) => r.userId === me)).toBe(true);
    expect((await db().select().from(categories)).every((c) => c.userId === me)).toBe(true);
    expect((await db().select().from(strategies)).every((s) => s.userId === me)).toBe(true);
    const [history] = await db().select().from(guestImports);
    expect(history.userId).toBe(me);
    expect(await db().select().from(tasks).where(eq(tasks.userId, victim))).toHaveLength(0);
  });

  it("다른 사용자의 기존 데이터를 건드리지 않는다", async () => {
    const me = await seedUser("me@test.com");
    const other = await seedUser("other@test.com");
    // 다른 사용자는 게스트 기록과 같은 이름의 카테고리와 같은 이름·간격의 전략을 이미 가지고 있다
    const [otherCat] = await db()
      .insert(categories)
      .values({ userId: other, name: "독서", iconName: "x", colorHex: "000000", displayOrder: 0 })
      .returning();
    const [otherStrat] = await db()
      .insert(strategies)
      .values({ userId: other, name: "에빙하우스 (표준)", type: "fixed", intervals: [1, 3, 7, 14, 30] })
      .returning();
    const [otherTask] = await db()
      .insert(tasks)
      .values({
        userId: other,
        categoryId: otherCat.id,
        strategyId: otherStrat.id,
        title: "남의 과제",
        studyDate: "2026-10-01",
      })
      .returning();
    const [otherReview] = await db()
      .insert(reviewSchedules)
      .values({ userId: other, taskId: otherTask.id, scheduledDate: "2026-10-02", reviewOrder: 0 })
      .returning();
    auth.setUserId(me);

    const res = await POST(postReq(guestBody()));
    expect(res.status).toBe(200);

    // 내 과제는 다른 사용자의 카테고리·전략이 아니라 내 계정에 새로 만든 것을 가리킨다
    const [myTask] = await db().select().from(tasks).where(eq(tasks.userId, me));
    expect(myTask.categoryId).not.toBe(otherCat.id);
    expect(myTask.strategyId).not.toBe(otherStrat.id);
    const [myCat] = await db().select().from(categories).where(eq(categories.id, myTask.categoryId));
    expect(myCat.userId).toBe(me);
    const [myStrat] = await db().select().from(strategies).where(eq(strategies.id, myTask.strategyId));
    expect(myStrat.userId).toBe(me);

    // 다른 사용자의 행은 그대로
    expect(await db().select().from(categories).where(eq(categories.userId, other))).toEqual([otherCat]);
    expect(await db().select().from(strategies).where(eq(strategies.userId, other))).toEqual([otherStrat]);
    expect(await db().select().from(tasks).where(eq(tasks.userId, other))).toEqual([otherTask]);
    expect(
      await db().select().from(reviewSchedules).where(eq(reviewSchedules.userId, other)),
    ).toEqual([otherReview]);
  });
});
