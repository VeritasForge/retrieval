import { DEFAULT_CATEGORIES, DEFAULT_STRATEGIES } from "@/lib/default-data";
import { GUEST_RETENTION_DAYS } from "./limits";
import type { GuestData } from "./types";

export const GUEST_STORAGE_KEY = "retrieval.guest.v1";

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_MS = GUEST_RETENTION_DAYS * DAY_MS;

// 저장소를 쓸 수 없을 때(쓰기 실패) 값을 들고 있는 메모리 사본.
let memory: GuestData | null = null;
let storageAvailable = true;
// 저장된 것이 없을 때 readGuestData가 돌려준 초기값. 쓰기 전까지 guestId를 안정적으로 유지한다.
let pendingInitial: GuestData | null = null;

// useSyncExternalStore 구독자. 저장값이나 저장소 가용성이 바뀌면 화면이 스냅샷을 다시 읽게 알린다.
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** 저장값·저장소 가용성 변화를 구독한다. 반환값은 구독 해제 함수. */
export function subscribeGuestStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function createInitialGuestData(): GuestData {
  const now = new Date().toISOString();
  return {
    version: 1,
    guestId: crypto.randomUUID(),
    firstUsedAt: null,
    categories: DEFAULT_CATEGORIES.map((c) => ({
      id: crypto.randomUUID(),
      userId: "guest" as const,
      name: c.name,
      iconName: c.iconName,
      colorHex: c.colorHex,
      displayOrder: c.displayOrder,
      isDefault: true,
      createdAt: now,
    })),
    strategies: DEFAULT_STRATEGIES.flatMap((s) =>
      s.type === "fixed"
        ? [
            {
              id: crypto.randomUUID(),
              userId: "guest" as const,
              name: s.name,
              type: "fixed" as const,
              intervals: [...s.intervals],
              isDefault: true,
              createdAt: now,
            },
          ]
        : [],
    ),
    tasks: [],
    reviews: [],
    dismissed: { firstSessionCard: false, expiryModal: false },
  };
}

/** 최상위 형태만 확인한다(행 내용까지는 검증하지 않음). 깨진 값이 앱 오류나 만료 누락을 일으키지 않게 막는다. */
function isGuestData(x: unknown): x is GuestData {
  if (x === null || typeof x !== "object") return false;
  const d = x as Record<string, unknown>;
  const dismissed = d.dismissed as Record<string, unknown> | null;
  return (
    d.version === 1 &&
    typeof d.guestId === "string" &&
    Array.isArray(d.categories) &&
    Array.isArray(d.strategies) &&
    Array.isArray(d.tasks) &&
    Array.isArray(d.reviews) &&
    dismissed !== null &&
    typeof dismissed === "object" &&
    typeof dismissed.firstSessionCard === "boolean" &&
    typeof dismissed.expiryModal === "boolean" &&
    (d.firstUsedAt === null ||
      (typeof d.firstUsedAt === "string" && Number.isFinite(Date.parse(d.firstUsedAt))))
  );
}

/** 저장된 값을 읽는다. 없거나 깨졌거나 version이 다르면 null. */
function load(): GuestData | null {
  if (!storageAvailable) return memory;
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isGuestData(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function readGuestData(): GuestData {
  const stored = load();
  if (stored) return stored;
  pendingInitial ??= createInitialGuestData();
  return pendingInitial;
}

export function peekGuestData(): GuestData | null {
  return load();
}

export function writeGuestData(next: GuestData): void {
  pendingInitial = null;
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(next));
    memory = null;
    storageAvailable = true;
  } catch {
    memory = next;
    storageAvailable = false;
  }
  notify();
}

export function isGuestStorageAvailable(): boolean {
  return storageAvailable;
}

export function clearGuestData(): void {
  memory = null;
  pendingInitial = null;
  storageAvailable = true;
  try {
    localStorage.removeItem(GUEST_STORAGE_KEY);
  } catch {
    // 접근 불가 환경에서는 지울 저장분도 없다.
  }
  notify();
}

/** 남은 보관 일수(올림). 아직 기록이 없으면 null. */
export function guestDaysLeft(data: GuestData, now: number = Date.now()): number | null {
  if (data.firstUsedAt === null) return null;
  const remaining = Date.parse(data.firstUsedAt) + RETENTION_MS - now;
  return Math.max(0, Math.ceil(remaining / DAY_MS));
}

export function purgeIfExpired(now: number = Date.now()): "expired" | "active" {
  const data = peekGuestData();
  if (data === null || data.firstUsedAt === null) return "active";
  if (now - Date.parse(data.firstUsedAt) >= RETENTION_MS) {
    clearGuestData();
    return "expired";
  }
  return "active";
}

export function hasGuestRecords(data: GuestData): boolean {
  return data.tasks.length > 0;
}

export function markDismissed(key: keyof GuestData["dismissed"]): void {
  const data = readGuestData();
  writeGuestData({ ...data, dismissed: { ...data.dismissed, [key]: true } });
}
