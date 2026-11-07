// @vitest-environment node
import { describe, it, expect } from "vitest";
import { toImportPayload } from "./payload";
import { guestImportSchema } from "./import-schema";
import type { GuestData } from "./types";

const NOW = "2026-11-01T09:00:00.000Z";
const id = () => crypto.randomUUID();

function realisticData(): GuestData {
  const usedCat = id();
  const unusedCat = id();
  const strategyId = id();
  const t1 = id();
  const t2 = id();
  const t3 = id();
  return {
    version: 1,
    guestId: id(),
    firstUsedAt: NOW,
    categories: [
      { id: usedCat, userId: "guest", name: "영어", iconName: "menu_book", colorHex: "10B981", displayOrder: 0, isDefault: true, createdAt: NOW },
      { id: unusedCat, userId: "guest", name: "사용 안 함", iconName: "code", colorHex: "3B82F6", displayOrder: 1, isDefault: false, createdAt: NOW },
    ],
    strategies: [
      { id: strategyId, userId: "guest", name: "에빙하우스 (표준)", type: "fixed", intervals: [1, 3, 7, 14, 30], isDefault: true, createdAt: NOW },
    ],
    tasks: [
      { id: t1, userId: "guest", categoryId: usedCat, strategyId, title: "진행 중", studyDate: "2026-11-01", level: 1, easinessFactor: 2.5, interval: 0, repetitions: 0, graduated: false, graduatedAt: null, createdAt: NOW },
      { id: t2, userId: "guest", categoryId: usedCat, strategyId, title: "졸업", studyDate: "2026-10-01", level: 5, easinessFactor: 2.5, interval: 0, repetitions: 0, graduated: true, graduatedAt: NOW, createdAt: NOW },
      { id: t3, userId: "guest", categoryId: usedCat, strategyId, title: "세 번째", studyDate: "2026-11-02", level: 0, easinessFactor: 2.5, interval: 0, repetitions: 0, graduated: false, graduatedAt: null, createdAt: NOW },
    ],
    reviews: [
      { id: id(), userId: "guest", taskId: t1, scheduledDate: "2026-11-02", reviewOrder: 1, status: "completed", rating: 3, completedAt: NOW, createdAt: NOW },
      { id: id(), userId: "guest", taskId: t1, scheduledDate: "2026-11-04", reviewOrder: 2, status: "pending", rating: null, completedAt: null, createdAt: NOW },
      { id: id(), userId: "guest", taskId: t2, scheduledDate: "2026-10-02", reviewOrder: 1, status: "skipped", rating: null, completedAt: null, createdAt: NOW },
    ],
    dismissed: { firstSessionCard: true, expiryModal: false },
  };
}

describe("toImportPayload", () => {
  it("서버 스키마에 맞는 필드만 남기고 userId 같은 불필요한 필드는 보내지 않는다", () => {
    const data = realisticData();
    const payload = toImportPayload(data);

    expect(Object.keys(payload).sort()).toEqual(["categories", "guestId", "reviews", "strategies", "tasks"]);
    expect(payload.guestId).toBe(data.guestId);
    for (const row of [...payload.categories, ...payload.strategies, ...payload.tasks, ...payload.reviews]) {
      expect(row).not.toHaveProperty("userId");
    }
    for (const t of payload.tasks) {
      expect(t).not.toHaveProperty("easinessFactor");
      expect(t).not.toHaveProperty("interval");
      expect(t).not.toHaveProperty("repetitions");
    }
    expect(payload.tasks[1]).toMatchObject({ graduated: true, graduatedAt: NOW, level: 5 });
    expect(payload.reviews[0]).toMatchObject({ status: "completed", rating: 3, completedAt: NOW });
    expect(payload.categories).toHaveLength(2);
  });

  it("계약: 만든 본문이 서버 스키마 guestImportSchema를 통과한다", () => {
    const result = guestImportSchema.safeParse(toImportPayload(realisticData()));
    expect(result.success).toBe(true);
  });

  it("계약: 만든 본문은 서버 스키마가 버릴 키가 하나도 없다(파싱 결과와 같다)", () => {
    const payload = toImportPayload(realisticData());
    const parsed = guestImportSchema.parse(payload);
    expect(parsed).toEqual(payload);
  });
});
