// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { addDays, today } from "@/lib/utils";
import { GUEST_CATEGORY_LIMIT, GUEST_TASK_LIMIT } from "./limits";
import { clearGuestData, readGuestData, writeGuestData } from "./store";
import {
  completeReview,
  createCategory,
  createTask,
  deleteCategory,
  deleteTask,
  getTask,
  reorderCategories,
  resetReview,
  updateCategory,
  updateTask,
} from "./mutations";
import type { GuestData, GuestTask } from "./types";

const UUID = "00000000-0000-4000-8000-000000000000";

beforeEach(() => {
  localStorage.clear();
  clearGuestData();
});

function validBody(over: Record<string, unknown> = {}) {
  const d = readGuestData();
  return {
    categoryId: d.categories[0].id,
    strategyId: d.strategies[0].id, // 에빙하우스 [1,3,7,14,30]
    studyDate: today(),
    title: "과제",
    ...over,
  };
}

function created(over: Record<string, unknown> = {}): GuestTask {
  const res = createTask(validBody(over));
  expect(res.status).toBe(201);
  return res.body as GuestTask;
}

function pendingOf(taskId: string) {
  return readGuestData().reviews.filter((r) => r.taskId === taskId && r.status === "pending");
}

describe("createTask", () => {
  it("과제를 만들면 첫 복습 일정이 생기고 firstUsedAt이 처음 한 번만 기록된다", () => {
    expect(readGuestData().firstUsedAt).toBeNull();
    const t1 = created();
    const first = readGuestData().firstUsedAt;
    expect(first).not.toBeNull();
    expect(t1).toMatchObject({ userId: "guest", level: 0, graduated: false, title: "과제" });

    const [review] = pendingOf(t1.id);
    expect(review).toMatchObject({ reviewOrder: 0, scheduledDate: addDays(today(), 1), status: "pending" });

    created({ title: "두 번째" });
    expect(readGuestData().firstUsedAt).toBe(first);
    expect(readGuestData().tasks).toHaveLength(2);
  });

  it("검증에 실패하면 400", () => {
    const res = createTask({ title: "" });
    expect(res.status).toBe(400);
    expect(readGuestData().tasks).toHaveLength(0);
  });

  it("과제가 200개이면 400을 돌려주고 메시지에 200개를 포함한다", () => {
    const d = readGuestData();
    const filler: GuestTask = {
      id: "x", userId: "guest", categoryId: d.categories[0].id, strategyId: d.strategies[0].id,
      title: "x", studyDate: today(), level: 0, easinessFactor: 2.5, interval: 0, repetitions: 0,
      graduated: false, graduatedAt: null, createdAt: new Date().toISOString(),
    };
    writeGuestData({ ...d, tasks: Array.from({ length: GUEST_TASK_LIMIT }, (_, i) => ({ ...filler, id: `x${i}` })) });
    const res = createTask(validBody());
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toContain("200개");
    expect(readGuestData().tasks).toHaveLength(GUEST_TASK_LIMIT);
  });

  it("없는 전략이나 카테고리는 400", () => {
    expect(createTask(validBody({ strategyId: UUID }))).toEqual({
      status: 400,
      body: { error: "전략을 찾을 수 없습니다" },
    });
    expect(createTask(validBody({ categoryId: UUID })).status).toBe(400);
    expect(readGuestData().tasks).toHaveLength(0);
  });
});

describe("getTask / updateTask / deleteTask", () => {
  it("조회와 404", () => {
    const t = created();
    expect(getTask(t.id)).toEqual({ status: 200, body: t });
    expect(getTask("none")).toEqual({ status: 404, body: { error: "Not found" } });
  });

  it("수정은 부분 검증 후 병합하고 일정은 다시 계산하지 않는다", () => {
    const t = created();
    const before = pendingOf(t.id);
    const res = updateTask(t.id, { title: "바뀜", studyDate: addDays(today(), -30) });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: t.id, title: "바뀜" });
    expect(readGuestData().tasks[0].title).toBe("바뀜");
    expect(pendingOf(t.id)).toEqual(before);
  });

  it("수정 검증 실패는 400, 없는 과제는 404", () => {
    const t = created();
    expect(updateTask(t.id, { title: "" }).status).toBe(400);
    expect(updateTask("none", { title: "a" }).status).toBe(404);
  });

  it("과제 삭제는 그 과제의 일정도 지운다", () => {
    const a = created();
    const b = created({ title: "남는 과제" });
    expect(deleteTask(a.id)).toEqual({ status: 200, body: { success: true } });
    const d = readGuestData();
    expect(d.tasks.map((t) => t.id)).toEqual([b.id]);
    expect(d.reviews.every((r) => r.taskId === b.id)).toBe(true);
    expect(d.reviews).toHaveLength(1);
  });
});

describe("completeReview", () => {
  it("완료하면 다음 단계 일정이 생기고, 마지막 단계면 졸업 처리한다", () => {
    const t = created({ studyDate: today() }); // intervals [1,3,7,14,30]
    const intervals = [1, 3, 7, 14, 30];
    for (let level = 0; level < intervals.length - 1; level++) {
      const [review] = pendingOf(t.id);
      expect(completeReview(review.id, { rating: 2 })).toEqual({ status: 200, body: { success: true } });
      const d = readGuestData();
      const done = d.reviews.find((r) => r.id === review.id)!;
      expect(done).toMatchObject({ status: "completed", rating: 2 });
      expect(done.completedAt).not.toBeNull();
      const task = d.tasks[0];
      expect(task.level).toBe(level + 1);
      expect(task.graduated).toBe(false);
      const [next] = pendingOf(t.id);
      expect(next).toMatchObject({ reviewOrder: level + 1, scheduledDate: addDays(today(), intervals[level + 1]) });
    }
    const [last] = pendingOf(t.id);
    completeReview(last.id, {});
    const d = readGuestData();
    expect(d.tasks[0]).toMatchObject({ level: 5, graduated: true });
    expect(d.tasks[0].graduatedAt).not.toBeNull();
    expect(pendingOf(t.id)).toHaveLength(0);
    expect(d.reviews.find((r) => r.id === last.id)!.rating).toBeNull();
  });

  it("같은 일정을 다시 완료하면 404 Not found or already completed", () => {
    const t = created();
    const [review] = pendingOf(t.id);
    completeReview(review.id, {});
    expect(completeReview(review.id, {})).toEqual({
      status: 404,
      body: { error: "Not found or already completed" },
    });
  });

  it("검증 실패는 400, 짝이 없는 일정은 404이고 아무것도 바꾸지 않는다", () => {
    expect(completeReview("r", { rating: 9 }).status).toBe(400);
    const d = readGuestData();
    writeGuestData({
      ...d,
      reviews: [
        { id: "orphan", userId: "guest", taskId: "gone", scheduledDate: today(), reviewOrder: 0,
          status: "pending", rating: null, completedAt: null, createdAt: "2026-11-01T00:00:00.000Z" },
      ],
    });
    expect(completeReview("orphan", {})).toEqual({ status: 404, body: { error: "Not found" } });
    expect(readGuestData().reviews[0].status).toBe("pending");
  });

  it("전략이 사라진 과제의 일정도 404", () => {
    const t = created();
    const [review] = pendingOf(t.id);
    writeGuestData({ ...readGuestData(), strategies: [] });
    expect(completeReview(review.id, {}).status).toBe(404);
  });
});

describe("resetReview", () => {
  it("되돌리기는 대기 중 일정을 지우고 단계 0, 공부한 날 오늘로 초기화한다", () => {
    const t = created({ studyDate: addDays(today(), -20) });
    const [first] = pendingOf(t.id);
    completeReview(first.id, {});
    const [second] = pendingOf(t.id);
    expect(readGuestData().tasks[0].level).toBe(1);

    expect(resetReview(second.id, today())).toEqual({ status: 200, body: { success: true } });
    const d = readGuestData();
    expect(d.tasks[0]).toMatchObject({ level: 0, studyDate: today(), graduated: false, graduatedAt: null });
    const pending = pendingOf(t.id);
    expect(pending).toHaveLength(1);
    expect(pending[0].id).not.toBe(second.id);
    expect(pending[0]).toMatchObject({ reviewOrder: 0, scheduledDate: addDays(today(), 1) });
    // 완료 기록은 남는다
    expect(d.reviews.find((r) => r.id === first.id)!.status).toBe("completed");
  });

  it("졸업한 과제도 되돌리면 다시 시작한다", () => {
    const t = created();
    let guard = 0;
    while (pendingOf(t.id).length && guard++ < 10) completeReview(pendingOf(t.id)[0].id, {});
    expect(readGuestData().tasks[0].graduated).toBe(true);
    const completedId = readGuestData().reviews[0].id;
    expect(resetReview(completedId, today()).status).toBe(200);
    expect(readGuestData().tasks[0]).toMatchObject({ graduated: false, graduatedAt: null, level: 0 });
    expect(pendingOf(t.id)).toHaveLength(1);
  });

  it("없는 일정·과제·전략이면 404", () => {
    expect(resetReview("none", today()).status).toBe(404);
    const t = created();
    const [review] = pendingOf(t.id);
    writeGuestData({ ...readGuestData(), strategies: [] });
    expect(resetReview(review.id, today()).status).toBe(404);
  });
});

describe("카테고리", () => {
  const body = { name: "새것", iconName: "code", colorHex: "AABBCC" };

  it("카테고리 추가는 표시 순서를 개수로 정하고 기본 카테고리는 삭제할 수 없다", () => {
    const before = readGuestData().categories;
    const res = createCategory(body);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ...body, displayOrder: before.length, isDefault: false, userId: "guest" });
    expect(readGuestData().categories).toHaveLength(before.length + 1);

    expect(deleteCategory(before[0].id)).toEqual({
      status: 400,
      body: { error: "기본 카테고리는 삭제할 수 없습니다" },
    });
  });

  it("추가 검증 실패는 400", () => {
    expect(createCategory({ ...body, colorHex: "zz" }).status).toBe(400);
  });

  function fillCategories(count: number) {
    const d = readGuestData();
    const template = d.categories[0];
    writeGuestData({
      ...d,
      categories: Array.from({ length: count }, (_, i) => ({ ...template, id: `c${i}`, name: `c${i}`, displayOrder: i })),
    });
  }

  it("카테고리가 1000개이면 400을 돌려주고 메시지에 1000개를 포함한다", () => {
    fillCategories(GUEST_CATEGORY_LIMIT);
    const res = createCategory(body);
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toContain("1000개");
    expect(readGuestData().categories).toHaveLength(GUEST_CATEGORY_LIMIT);
  });

  it("카테고리가 999개일 때 하나 더 만들 수 있다", () => {
    fillCategories(GUEST_CATEGORY_LIMIT - 1);
    const res = createCategory(body);
    expect(res.status).toBe(201);
    expect(readGuestData().categories).toHaveLength(GUEST_CATEGORY_LIMIT);
  });

  it("수정은 병합하고 404/400을 돌려준다", () => {
    const c = createCategory(body).body as { id: string };
    const res = updateCategory(c.id, { name: "바뀐 이름" });
    expect(res.body).toMatchObject({ id: c.id, name: "바뀐 이름", colorHex: "AABBCC" });
    expect(readGuestData().categories.find((x) => x.id === c.id)!.name).toBe("바뀐 이름");
    expect(updateCategory(c.id, { colorHex: "bad" }).status).toBe(400);
    expect(updateCategory("none", { name: "a" }).status).toBe(404);
  });

  it("사용 중이 아닌 사용자 카테고리는 삭제되고, 없는 id는 404", () => {
    const c = createCategory(body).body as { id: string };
    expect(deleteCategory(c.id)).toEqual({ status: 200, body: { success: true } });
    expect(readGuestData().categories.some((x) => x.id === c.id)).toBe(false);
    expect(deleteCategory(c.id).status).toBe(404);
  });

  it("과제가 쓰는 카테고리 삭제는 400 사용 중인 카테고리는 삭제할 수 없습니다", () => {
    const c = createCategory(body).body as { id: string };
    created({ categoryId: c.id });
    expect(deleteCategory(c.id)).toEqual({
      status: 400,
      body: { error: "사용 중인 카테고리는 삭제할 수 없습니다" },
    });
    expect(readGuestData().categories.some((x) => x.id === c.id)).toBe(true);
  });

  it("순서 변경은 orderedIds 순서대로 displayOrder를 다시 매긴다", () => {
    const ids = readGuestData().categories.map((c) => c.id);
    const reversed = [...ids].reverse();
    expect(reorderCategories({ orderedIds: reversed })).toEqual({ status: 200, body: { success: true } });
    const after = readGuestData().categories;
    for (const c of after) expect(c.displayOrder).toBe(reversed.indexOf(c.id));
  });

  it("목록에 없는 카테고리는 그대로 두고, 알 수 없는 id는 무시하며, 형식이 틀리면 400", () => {
    const before = readGuestData().categories;
    reorderCategories({ orderedIds: [before[3].id, UUID] });
    const after = readGuestData().categories;
    expect(after[3].displayOrder).toBe(0);
    expect(after[0].displayOrder).toBe(before[0].displayOrder);
    expect(reorderCategories({ orderedIds: ["not-uuid"] }).status).toBe(400);
  });
});

it("읽은 객체를 제자리에서 바꾸지 않는다", () => {
  const snapshot: GuestData = structuredClone(readGuestData());
  const shared = readGuestData(); // 저장된 것이 없을 때 돌려주는 공유 초기값
  created();
  expect(shared).toEqual(snapshot);
});

it("다른 과제는 건드리지 않는다(수정·완료·되돌리기)", () => {
  const a = created({ title: "A" });
  const b = created({ title: "B" });
  const bBefore = readGuestData().tasks.find((t) => t.id === b.id);

  updateTask(a.id, { title: "A2" });
  completeReview(pendingOf(a.id)[0].id, {});
  resetReview(pendingOf(a.id)[0].id, today());

  expect(readGuestData().tasks.find((t) => t.id === b.id)).toEqual(bBefore);
  expect(pendingOf(b.id)).toHaveLength(1);
});
