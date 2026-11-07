// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  GUEST_STORAGE_KEY,
  createInitialGuestData,
  readGuestData,
  peekGuestData,
  writeGuestData,
  isGuestStorageAvailable,
  clearGuestData,
  guestDaysLeft,
  purgeIfExpired,
  hasGuestRecords,
  markDismissed,
  subscribeGuestStore,
} from "./store";
import type { GuestData, GuestTask } from "./types";

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse("2026-11-01T00:00:00Z");

function withFirstUsed(at: number | null): GuestData {
  return { ...createInitialGuestData(), firstUsedAt: at === null ? null : new Date(at).toISOString() };
}

function aTask(): GuestTask {
  return {
    id: "t1",
    userId: "guest",
    categoryId: "c",
    strategyId: "s",
    title: "x",
    studyDate: "2026-11-01",
    level: 0,
    easinessFactor: 2.5,
    interval: 0,
    repetitions: 0,
    graduated: false,
    graduatedAt: null,
    createdAt: new Date(T0).toISOString(),
  };
}

beforeEach(() => {
  clearGuestData();
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("guest store", () => {
  it("처음 읽으면 기본 카테고리 6개와 고정 전략 3개로 시작한다", () => {
    const data = readGuestData();
    expect(data.categories.length).toBe(6);
    expect(data.strategies.every((s) => s.type === "fixed")).toBe(true);
    expect(data.strategies.length).toBe(3);
    expect(data.tasks).toEqual([]);
    expect(data.reviews).toEqual([]);
    expect(data.version).toBe(1);
    expect(data.firstUsedAt).toBeNull();
    expect(readGuestData().guestId).toBe(data.guestId);
  });

  it("쓰고 다시 읽으면 같은 내용을 돌려준다", () => {
    const next = { ...readGuestData(), firstUsedAt: new Date(T0).toISOString(), tasks: [aTask()] };
    writeGuestData(next);
    expect(localStorage.getItem(GUEST_STORAGE_KEY)).not.toBeNull();
    expect(readGuestData()).toEqual(next);
    expect(isGuestStorageAvailable()).toBe(true);
  });

  it("저장된 JSON이 깨져 있으면 새로 시작한다", () => {
    localStorage.setItem(GUEST_STORAGE_KEY, "{not json");
    expect(readGuestData().categories.length).toBe(6);
    expect(peekGuestData()).toBeNull();
  });

  it("version이 다르면 새로 시작한다", () => {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify({ ...createInitialGuestData(), version: 2 }));
    expect(readGuestData().version).toBe(1);
    expect(peekGuestData()).toBeNull();
  });

  it.each([
    ["version만 있는 객체", { version: 1 }],
    ["tasks가 배열이 아님", { ...createInitialGuestData(), tasks: "x" }],
    ["dismissed 값이 boolean이 아님", { ...createInitialGuestData(), dismissed: { firstSessionCard: 1, expiryModal: false } }],
    ["dismissed가 없음", { ...createInitialGuestData(), dismissed: null }],
    ["guestId가 문자열이 아님", { ...createInitialGuestData(), guestId: 1 }],
    ["firstUsedAt이 파싱되지 않는 문자열", { ...createInitialGuestData(), firstUsedAt: "garbage" }],
    ["firstUsedAt이 문자열도 null도 아님", { ...createInitialGuestData(), firstUsedAt: 5 }],
    ["JSON null", null],
  ])("구조가 깨진 저장값(%s)이면 초기 데이터로 새로 시작한다", (_name, value) => {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(value));
    expect(peekGuestData()).toBeNull();
    const data = readGuestData();
    expect(data.categories.length).toBe(6);
    expect(data.firstUsedAt).toBeNull();
    expect(hasGuestRecords(data)).toBe(false);
    expect(purgeIfExpired(T0)).toBe("active");
  });

  it("setItem이 QuotaExceededError를 던지면 메모리로 계속 동작하고 isGuestStorageAvailable이 false가 된다", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const next = { ...readGuestData(), tasks: [aTask()] };
    writeGuestData(next);
    expect(isGuestStorageAvailable()).toBe(false);
    expect(readGuestData()).toEqual(next);
    expect(peekGuestData()).toEqual(next);
  });

  it("localStorage 접근 자체가 던져도 읽기가 동작한다", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(readGuestData().categories.length).toBe(6);
    expect(peekGuestData()).toBeNull();
  });

  it("clearGuestData는 removeItem이 던져도 메모리를 비운다", () => {
    writeGuestData({ ...readGuestData(), tasks: [aTask()] });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("denied");
    });
    clearGuestData();
    vi.restoreAllMocks();
    localStorage.clear();
    expect(peekGuestData()).toBeNull();
  });

  it("peekGuestData는 저장된 것이 없으면 null을 돌려주고 저장소를 만들지 않는다", () => {
    expect(peekGuestData()).toBeNull();
    expect(localStorage.getItem(GUEST_STORAGE_KEY)).toBeNull();
  });

  it("peekGuestData는 저장된 것이 있으면 그대로 돌려준다", () => {
    const next = withFirstUsed(T0);
    writeGuestData(next);
    expect(peekGuestData()).toEqual(next);
  });
});

describe("guestDaysLeft", () => {
  it("firstUsedAt이 null이면 null", () => {
    expect(guestDaysLeft(withFirstUsed(null), T0)).toBeNull();
  });

  it("6일 23시간 경과면 1", () => {
    expect(guestDaysLeft(withFirstUsed(T0), T0 + 6 * DAY + 23 * 60 * 60 * 1000)).toBe(1);
  });

  it("7일 + 1ms 경과면 0", () => {
    expect(guestDaysLeft(withFirstUsed(T0), T0 + 7 * DAY + 1)).toBe(0);
  });

  it("now를 생략하면 현재 시각을 쓴다", () => {
    expect(guestDaysLeft(withFirstUsed(Date.now()))).toBe(7);
  });
});

describe("purgeIfExpired", () => {
  it("7일 경과 시 저장소가 비워지고 expired", () => {
    writeGuestData(withFirstUsed(T0));
    expect(purgeIfExpired(T0 + 7 * DAY)).toBe("expired");
    expect(localStorage.getItem(GUEST_STORAGE_KEY)).toBeNull();
    expect(peekGuestData()).toBeNull();
  });

  it("7일 - 1ms에는 active", () => {
    writeGuestData(withFirstUsed(T0));
    expect(purgeIfExpired(T0 + 7 * DAY - 1)).toBe("active");
    expect(peekGuestData()).not.toBeNull();
  });

  it("저장된 것이 없거나 firstUsedAt이 null이면 active", () => {
    expect(purgeIfExpired(T0)).toBe("active");
    writeGuestData(withFirstUsed(null));
    expect(purgeIfExpired(T0 + 100 * DAY)).toBe("active");
  });

  it("now를 생략하면 현재 시각을 쓴다", () => {
    writeGuestData(withFirstUsed(Date.now() - 8 * DAY));
    expect(purgeIfExpired()).toBe("expired");
  });
});

describe("hasGuestRecords / markDismissed", () => {
  it("hasGuestRecords는 과제가 하나라도 있어야 true", () => {
    const base = createInitialGuestData();
    expect(hasGuestRecords(base)).toBe(false);
    expect(hasGuestRecords({ ...base, tasks: [aTask()] })).toBe(true);
  });

  it("markDismissed는 저장된 값에 반영된다", () => {
    markDismissed("firstSessionCard");
    expect(readGuestData().dismissed).toEqual({ firstSessionCard: true, expiryModal: false });
    markDismissed("expiryModal");
    expect(readGuestData().dismissed).toEqual({ firstSessionCard: true, expiryModal: true });
  });
});

describe("subscribeGuestStore", () => {
  it("writeGuestData, clearGuestData, markDismissed가 바꿀 때마다 구독자에게 알린다", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeGuestStore(listener);

    writeGuestData(withFirstUsed(T0));
    expect(listener).toHaveBeenCalledTimes(1);

    markDismissed("firstSessionCard");
    expect(listener).toHaveBeenCalledTimes(2);

    clearGuestData();
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
  });

  it("쓰기가 실패해 저장소 가용성이 바뀌면 알리고, 그 시점에 isGuestStorageAvailable은 이미 false다", () => {
    const seen: boolean[] = [];
    const unsubscribe = subscribeGuestStore(() => seen.push(isGuestStorageAvailable()));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    writeGuestData(withFirstUsed(T0));

    expect(seen).toEqual([false]);
    unsubscribe();
  });

  it("구독을 해제하면 더 이상 알리지 않는다", () => {
    const listener = vi.fn();
    const other = vi.fn();
    const unsubscribe = subscribeGuestStore(listener);
    const unsubscribeOther = subscribeGuestStore(other);

    unsubscribe();
    writeGuestData(withFirstUsed(T0));

    expect(listener).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledTimes(1);
    unsubscribeOther();
  });
});
