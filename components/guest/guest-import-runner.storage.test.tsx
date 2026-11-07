// @vitest-environment jsdom
// 모의 store가 아니라 실제 lib/guest/store.ts와 jsdom localStorage로 저장소 상태를 단언한다.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@/test/render";

const { toastSpy, toastErrorSpy } = vi.hoisted(() => ({ toastSpy: vi.fn(), toastErrorSpy: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(toastSpy, { error: toastErrorSpy }) }));
vi.mock("swr", () => ({ __esModule: true, default: vi.fn(), mutate: vi.fn() }));

import { GuestImportRunner } from "./guest-import-runner";
import {
  GUEST_STORAGE_KEY,
  clearGuestData,
  createInitialGuestData,
  peekGuestData,
  writeGuestData,
} from "@/lib/guest/store";
import type { GuestData, GuestTask, GuestReview } from "@/lib/guest/types";

const NOW = "2026-11-01T09:00:00.000Z";
const stored = () => JSON.parse(localStorage.getItem(GUEST_STORAGE_KEY)!) as GuestData;

function task(data: GuestData, title: string): GuestTask {
  return {
    id: crypto.randomUUID(),
    userId: "guest",
    categoryId: data.categories[0].id,
    strategyId: data.strategies[0].id,
    title,
    studyDate: "2026-11-01",
    level: 0,
    easinessFactor: 2.5,
    interval: 0,
    repetitions: 0,
    graduated: false,
    graduatedAt: null,
    createdAt: NOW,
  };
}
const review = (taskId: string): GuestReview => ({
  id: crypto.randomUUID(),
  userId: "guest",
  taskId,
  scheduledDate: "2026-11-02",
  reviewOrder: 1,
  status: "pending",
  rating: null,
  completedAt: null,
  createdAt: NOW,
});

function seed() {
  const data = createInitialGuestData();
  const t = task(data, "원래 과제");
  const next = { ...data, firstUsedAt: NOW, tasks: [t], reviews: [review(t.id)] };
  writeGuestData(next);
  return next;
}

/** 다른 탭이 요청 중에 과제 하나(와 일정)를 추가한 상황. */
function addFromOtherTab(title: string) {
  const cur = peekGuestData()!;
  const t = task(cur, title);
  writeGuestData({ ...cur, tasks: [...cur.tasks, t], reviews: [...cur.reviews, review(t.id)] });
  return t;
}

const fetchSpy = vi.fn();
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

describe("GuestImportRunner (실제 저장소)", () => {
  beforeEach(() => {
    clearGuestData();
    toastSpy.mockReset();
    toastErrorSpy.mockReset();
    fetchSpy.mockReset();
    vi.stubGlobal("fetch", fetchSpy);
  });

  it("요청 중에 다른 탭이 과제를 추가하면 그 과제는 남기고 새 guestId로 다시 쓴다", async () => {
    const original = seed();
    let added!: GuestTask;
    fetchSpy.mockImplementation(async () => {
      added = addFromOtherTab("다른 탭 과제");
      return ok({ status: "imported", taskCount: 1 });
    });
    render(<GuestImportRunner />);

    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith("1개 기록을 계정으로 옮겼어요."));
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.tasks.map((t: { id: string }) => t.id)).toEqual([original.tasks[0].id]);
    expect(body.tasks.some((t: { id: string }) => t.id === added.id)).toBe(false);

    const after = stored();
    expect(after.tasks.map((t) => t.id)).toEqual([added.id]);
    expect(after.reviews.map((r) => r.taskId)).toEqual([added.id]);
    expect(after.guestId).not.toBe(body.guestId);
    expect(after.categories).toEqual(original.categories);
    expect(after.strategies).toEqual(original.strategies);
    expect(after.firstUsedAt).toBe(NOW);
  });

  it("요청 중 추가된 과제가 없으면 저장소 키가 사라진다", async () => {
    seed();
    fetchSpy.mockResolvedValue(ok({ status: "imported", taskCount: 1 }));
    render(<GuestImportRunner />);

    await waitFor(() => expect(toastSpy).toHaveBeenCalled());
    expect(localStorage.getItem(GUEST_STORAGE_KEY)).toBeNull();
  });

  it("already_imported이어도 요청 중 추가된 과제는 남긴다", async () => {
    seed();
    let added!: GuestTask;
    fetchSpy.mockImplementation(async () => {
      added = addFromOtherTab("다른 탭 과제");
      return ok({ status: "already_imported", taskCount: 0 });
    });
    render(<GuestImportRunner />);

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    await waitFor(() => expect(stored().tasks.map((t) => t.id)).toEqual([added.id]));
    expect(stored().guestId).not.toBe(JSON.parse(fetchSpy.mock.calls[0][1].body).guestId);
    expect(toastSpy).not.toHaveBeenCalled();
  });

  it("요청 중 다른 탭이 이미 저장소를 비웠으면 아무것도 쓰지 않는다", async () => {
    seed();
    fetchSpy.mockImplementation(async () => {
      clearGuestData();
      return ok({ status: "imported", taskCount: 1 });
    });
    render(<GuestImportRunner />);

    await waitFor(() => expect(toastSpy).toHaveBeenCalled());
    expect(localStorage.getItem(GUEST_STORAGE_KEY)).toBeNull();
  });

  it("서버가 오류를 응답하면 저장소 내용이 그대로다", async () => {
    seed();
    const before = localStorage.getItem(GUEST_STORAGE_KEY);
    fetchSpy.mockResolvedValue({ ok: false, status: 400, json: async () => ({}) } as Response);
    render(<GuestImportRunner />);

    await waitFor(() => expect(toastErrorSpy).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem(GUEST_STORAGE_KEY)).toBe(before);
  });

  it("res.ok인데 json()이 던지면 저장소 내용이 그대로다", async () => {
    seed();
    const before = localStorage.getItem(GUEST_STORAGE_KEY);
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error("bad json");
      },
    } as unknown as Response);
    render(<GuestImportRunner />);

    await waitFor(() => expect(toastErrorSpy).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem(GUEST_STORAGE_KEY)).toBe(before);
  });
});
