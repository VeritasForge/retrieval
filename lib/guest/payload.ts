import type { GuestImportPayload } from "./import-schema";
import type { GuestData } from "./types";

/**
 * 게스트 저장소 전체를 서버 가져오기 요청 본문(guestImportSchema)으로 줄인다.
 * 서버가 쓰지 않는 값은 보내지 않는다: 행의 userId("guest"), 과제의 SM-2 필드, dismissed·version 같은 클라이언트 전용 값.
 */
export function toImportPayload(data: GuestData): GuestImportPayload {
  return {
    guestId: data.guestId,
    categories: data.categories.map((c) => ({
      id: c.id,
      name: c.name,
      iconName: c.iconName,
      colorHex: c.colorHex,
      displayOrder: c.displayOrder,
      isDefault: c.isDefault,
      createdAt: c.createdAt,
    })),
    strategies: data.strategies.map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type,
      intervals: s.intervals,
      isDefault: s.isDefault,
      createdAt: s.createdAt,
    })),
    tasks: data.tasks.map((t) => ({
      id: t.id,
      categoryId: t.categoryId,
      strategyId: t.strategyId,
      title: t.title,
      studyDate: t.studyDate,
      level: t.level,
      graduated: t.graduated,
      graduatedAt: t.graduatedAt,
      createdAt: t.createdAt,
    })),
    reviews: data.reviews.map((r) => ({
      id: r.id,
      taskId: r.taskId,
      scheduledDate: r.scheduledDate,
      reviewOrder: r.reviewOrder,
      status: r.status,
      rating: r.rating,
      completedAt: r.completedAt,
      createdAt: r.createdAt,
    })),
  };
}
