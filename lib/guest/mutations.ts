import { z } from "zod";
import { calculateFirstReviewDate, calculateNextFixedDate } from "@/lib/review-scheduler";
import {
  completeReviewSchema,
  createCategorySchema,
  createTaskSchema,
  updateCategorySchema,
} from "@/lib/validators";
import { GUEST_CATEGORY_LIMIT, GUEST_TASK_LIMIT } from "./limits";
import { readGuestData, writeGuestData } from "./store";
import type { GuestData, GuestReview, GuestTask } from "./types";

/**
 * 서버 변경 API(tasks, reviews/:id/complete|reset, categories)를 브라우저 저장소 위에서 같은 응답으로 재현한다.
 * 모든 변경은 readGuestData() → 새 객체로 수정 → writeGuestData() 순서이며, 읽은 객체는 제자리에서 바꾸지 않는다.
 * 게스트 전략은 모두 고정 간격이라 SM-2 분기는 없다.
 */

export type GuestResponse = { status: number; body: unknown };

const reorderSchema = z.object({ orderedIds: z.array(z.string().uuid()) });

const ok = (body: unknown, status = 200): GuestResponse => ({ status, body });
const fail = (status: number, error: unknown): GuestResponse => ({ status, body: { error } });
const notFound = (): GuestResponse => fail(404, "Not found");

function newReview(taskId: string, scheduledDate: string, reviewOrder: number): GuestReview {
  return {
    id: crypto.randomUUID(),
    userId: "guest",
    taskId,
    scheduledDate,
    reviewOrder,
    status: "pending",
    rating: null,
    completedAt: null,
    createdAt: new Date().toISOString(),
  };
}

export function createTask(body: unknown): GuestResponse {
  const parsed = createTaskSchema.safeParse(body);
  if (!parsed.success) return fail(400, parsed.error.flatten());

  const data = readGuestData();
  if (data.tasks.length >= GUEST_TASK_LIMIT) {
    return fail(400, `게스트 체험에서는 과제를 최대 ${GUEST_TASK_LIMIT}개까지 만들 수 있습니다`);
  }
  const strategy = data.strategies.find((s) => s.id === parsed.data.strategyId);
  if (!strategy) return fail(400, "전략을 찾을 수 없습니다");
  if (!data.categories.some((c) => c.id === parsed.data.categoryId)) {
    return fail(400, "카테고리를 찾을 수 없습니다");
  }

  const now = new Date().toISOString();
  const task: GuestTask = {
    id: crypto.randomUUID(),
    userId: "guest",
    categoryId: parsed.data.categoryId,
    strategyId: parsed.data.strategyId,
    title: parsed.data.title,
    studyDate: parsed.data.studyDate,
    level: 0,
    easinessFactor: 2.5,
    interval: 0,
    repetitions: 0,
    graduated: false,
    graduatedAt: null,
    createdAt: now,
  };
  const firstDate = calculateFirstReviewDate(parsed.data.studyDate, "fixed", strategy.intervals);
  writeGuestData({
    ...data,
    firstUsedAt: data.firstUsedAt ?? now,
    tasks: [...data.tasks, task],
    reviews: [...data.reviews, newReview(task.id, firstDate, 0)],
  });
  return ok(task, 201);
}

export function getTask(id: string): GuestResponse {
  const task = readGuestData().tasks.find((t) => t.id === id);
  return task ? ok(task) : notFound();
}

export function updateTask(id: string, body: unknown): GuestResponse {
  const parsed = createTaskSchema.partial().safeParse(body);
  if (!parsed.success) return fail(400, parsed.error.flatten());

  const data = readGuestData();
  const current = data.tasks.find((t) => t.id === id);
  if (!current) return notFound();
  // 서버처럼 일정을 다시 계산하지 않는다.
  const updated: GuestTask = { ...current, ...parsed.data };
  writeGuestData({ ...data, tasks: data.tasks.map((t) => (t.id === id ? updated : t)) });
  return ok(updated);
}

export function deleteTask(id: string): GuestResponse {
  const data = readGuestData();
  writeGuestData({
    ...data,
    tasks: data.tasks.filter((t) => t.id !== id),
    reviews: data.reviews.filter((r) => r.taskId !== id),
  });
  return ok({ success: true });
}

export function completeReview(id: string, body: unknown): GuestResponse {
  const parsed = completeReviewSchema.safeParse(body);
  if (!parsed.success) return fail(400, parsed.error.flatten());

  const data = readGuestData();
  const claimed = data.reviews.find((r) => r.id === id && r.status === "pending");
  if (!claimed) return fail(404, "Not found or already completed");
  const task = data.tasks.find((t) => t.id === claimed.taskId);
  const strategy = task && data.strategies.find((s) => s.id === task.strategyId);
  if (!task || !strategy) return notFound();

  const now = new Date().toISOString();
  const nextLevel = task.level + 1;
  const nextDate = calculateNextFixedDate(task.studyDate, strategy.intervals, nextLevel);
  const updatedTask: GuestTask = nextDate
    ? { ...task, level: nextLevel }
    : { ...task, level: nextLevel, graduated: true, graduatedAt: now };
  const reviews = data.reviews.map((r) =>
    r.id === id
      ? { ...r, status: "completed" as const, rating: parsed.data.rating ?? null, completedAt: now }
      : r,
  );
  if (nextDate) reviews.push(newReview(task.id, nextDate, nextLevel));

  writeGuestData({
    ...data,
    tasks: data.tasks.map((t) => (t.id === task.id ? updatedTask : t)),
    reviews,
  });
  return ok({ success: true });
}

export function resetReview(id: string, todayStr: string): GuestResponse {
  const data = readGuestData();
  const review = data.reviews.find((r) => r.id === id);
  const task = review && data.tasks.find((t) => t.id === review.taskId);
  const strategy = task && data.strategies.find((s) => s.id === task.strategyId);
  if (!task || !strategy) return notFound();

  const firstDate = calculateFirstReviewDate(todayStr, "fixed", strategy.intervals);
  writeGuestData({
    ...data,
    tasks: data.tasks.map((t) =>
      t.id === task.id
        ? { ...t, level: 0, studyDate: todayStr, graduated: false, graduatedAt: null }
        : t,
    ),
    reviews: [
      ...data.reviews.filter((r) => !(r.taskId === task.id && r.status === "pending")),
      newReview(task.id, firstDate, 0),
    ],
  });
  return ok({ success: true });
}

export function createCategory(body: unknown): GuestResponse {
  const parsed = createCategorySchema.safeParse(body);
  if (!parsed.success) return fail(400, parsed.error.flatten());

  const data = readGuestData();
  if (data.categories.length >= GUEST_CATEGORY_LIMIT) {
    return fail(400, `게스트 체험에서는 카테고리를 최대 ${GUEST_CATEGORY_LIMIT}개까지 만들 수 있습니다`);
  }
  const created = {
    id: crypto.randomUUID(),
    userId: "guest" as const,
    ...parsed.data,
    displayOrder: data.categories.length,
    isDefault: false,
    createdAt: new Date().toISOString(),
  };
  writeGuestData({ ...data, categories: [...data.categories, created] });
  return ok(created, 201);
}

export function updateCategory(id: string, body: unknown): GuestResponse {
  const parsed = updateCategorySchema.safeParse(body);
  if (!parsed.success) return fail(400, parsed.error.flatten());

  const data = readGuestData();
  const current = data.categories.find((c) => c.id === id);
  if (!current) return notFound();
  const updated = { ...current, ...parsed.data };
  writeGuestData({ ...data, categories: data.categories.map((c) => (c.id === id ? updated : c)) });
  return ok(updated);
}

export function deleteCategory(id: string): GuestResponse {
  const data = readGuestData();
  const category = data.categories.find((c) => c.id === id);
  if (!category) return notFound();
  if (category.isDefault) return fail(400, "기본 카테고리는 삭제할 수 없습니다");
  // 서버는 참조 중이면 FK 오류(500)가 나지만, 게스트는 400으로 안내한다.
  if (data.tasks.some((t) => t.categoryId === id)) {
    return fail(400, "사용 중인 카테고리는 삭제할 수 없습니다");
  }
  writeGuestData({ ...data, categories: data.categories.filter((c) => c.id !== id) });
  return ok({ success: true });
}

export function reorderCategories(body: unknown): GuestResponse {
  const parsed = reorderSchema.safeParse(body);
  if (!parsed.success) return fail(400, parsed.error.flatten());

  const data = readGuestData();
  const order = new Map(parsed.data.orderedIds.map((id, index) => [id, index]));
  const categories: GuestData["categories"] = data.categories.map((c) =>
    order.has(c.id) ? { ...c, displayOrder: order.get(c.id)! } : c,
  );
  writeGuestData({ ...data, categories });
  return ok({ success: true });
}
