import { z } from "zod";
import { GUEST_CATEGORY_LIMIT, IMPORT_MAX_REVIEWS, IMPORT_MAX_TASKS } from "./limits";

/**
 * 게스트 기록 가져오기 요청 본문. 필드는 lib/guest/types.ts와 같다.
 * - 행의 userId("guest")와 본문 최상위 userId는 받지 않는다(zod 기본 동작으로 버려진다). 사용자 번호는 세션에서만 얻는다.
 * - 과제의 SM-2 필드(easinessFactor, interval, repetitions)는 받지 않는다. 게스트는 고정 간격 전략만 쓴다.
 * - 과제가 가리키는 카테고리·전략 id와 일정이 가리키는 과제 id는 본문 안에 있어야 한다.
 */

const categorySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(50),
  iconName: z.string().min(1),
  colorHex: z.string().regex(/^[0-9A-Fa-f]{6}$/),
  displayOrder: z.number().int().min(0),
  isDefault: z.boolean(),
  createdAt: z.iso.datetime(),
});

const strategySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(50),
  type: z.literal("fixed"),
  intervals: z.array(z.number().int().positive()).min(1),
  isDefault: z.boolean(),
  createdAt: z.iso.datetime(),
});

const taskSchema = z.object({
  id: z.uuid(),
  categoryId: z.uuid(),
  strategyId: z.uuid(),
  title: z.string().min(1),
  studyDate: z.iso.date(),
  level: z.number().int().min(0),
  graduated: z.boolean(),
  graduatedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

const reviewSchema = z.object({
  id: z.uuid(),
  taskId: z.uuid(),
  scheduledDate: z.iso.date(),
  reviewOrder: z.number().int().min(0),
  status: z.enum(["pending", "completed", "skipped"]),
  rating: z.number().int().min(0).max(3).nullable(),
  completedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const guestImportSchema = z
  .object({
    guestId: z.uuid(),
    // 카테고리는 게스트 쪽 생성 상한(createCategory)과 같은 값으로 묶어, 정상적으로 만든 기록이 거절되지 않게 한다.
    categories: z.array(categorySchema).max(GUEST_CATEGORY_LIMIT),
    // 게스트는 전략을 만들 수 없고 기본 전략만 쓰므로 넉넉한 값(과제 상한)으로 묶는다.
    strategies: z.array(strategySchema).max(IMPORT_MAX_TASKS),
    tasks: z.array(taskSchema).max(IMPORT_MAX_TASKS),
    reviews: z.array(reviewSchema).max(IMPORT_MAX_REVIEWS),
  })
  .superRefine((data, ctx) => {
    const categoryIds = new Set(data.categories.map((c) => c.id));
    const strategyIds = new Set(data.strategies.map((s) => s.id));
    const taskIds = new Set(data.tasks.map((t) => t.id));
    data.tasks.forEach((t, i) => {
      if (!categoryIds.has(t.categoryId)) {
        ctx.addIssue({ code: "custom", path: ["tasks", i, "categoryId"], message: "본문에 없는 카테고리입니다" });
      }
      if (!strategyIds.has(t.strategyId)) {
        ctx.addIssue({ code: "custom", path: ["tasks", i, "strategyId"], message: "본문에 없는 전략입니다" });
      }
    });
    data.reviews.forEach((r, i) => {
      if (!taskIds.has(r.taskId)) {
        ctx.addIssue({ code: "custom", path: ["reviews", i, "taskId"], message: "본문에 없는 과제입니다" });
      }
    });
  });

export type GuestImportPayload = z.infer<typeof guestImportSchema>;
