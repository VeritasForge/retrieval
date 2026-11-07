// @vitest-environment jsdom
// store를 모의하지 않고 실제 저장소와 고정 시각으로 만료 안내·삭제 경계를 확인한다.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@/test/render";
import {
  clearGuestData,
  createInitialGuestData,
  peekGuestData,
  writeGuestData,
} from "@/lib/guest/store";
import type { GuestTask } from "@/lib/guest/types";

const { toastSpy, mutateSpy } = vi.hoisted(() => ({ toastSpy: vi.fn(), mutateSpy: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastSpy }));
vi.mock("swr", () => ({ __esModule: true, default: vi.fn(), mutate: mutateSpy }));

import { GuestLifecycle } from "./guest-lifecycle";

// KST 시각을 UTC epoch ms로: KST = UTC+9
const kst = (y: number, m: number, d: number, h: number, min: number) =>
  Date.UTC(y, m - 1, d, h - 9, min);
// 첫 기록 D0 = 2026-11-01 10:00 KST → 만료 D7 = 2026-11-08 10:00 KST
const D0 = kst(2026, 11, 1, 10, 0);

function task(id: string): GuestTask {
  return {
    id,
    userId: "guest",
    categoryId: "c",
    strategyId: "s",
    title: id,
    studyDate: "2026-11-01",
    level: 0,
    easinessFactor: 2.5,
    interval: 0,
    repetitions: 0,
    graduated: false,
    graduatedAt: null,
    createdAt: new Date(D0).toISOString(),
  };
}

function seed() {
  writeGuestData({
    ...createInitialGuestData(),
    firstUsedAt: new Date(D0).toISOString(),
    tasks: [task("a"), task("b"), task("c")],
  });
}

describe("GuestLifecycle 실제 저장소 + KST 달력일", () => {
  beforeEach(() => {
    clearGuestData();
    localStorage.clear();
    toastSpy.mockReset();
    mutateSpy.mockReset();
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["D6 00:05", kst(2026, 11, 7, 0, 5)],
    ["D6 09:59", kst(2026, 11, 7, 9, 59)],
    ["D6 23:59", kst(2026, 11, 7, 23, 59)],
  ])("%s KST에 열면 내일 끝난다는 모달이 남은 기록 개수와 함께 뜬다", async (_name, now) => {
    vi.setSystemTime(now);
    seed();
    render(<GuestLifecycle />);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText("내일이면 체험 기간이 끝나요")).toBeTruthy();
    expect(screen.getByText(/기록 3개/)).toBeTruthy();
    expect(toastSpy).not.toHaveBeenCalled();
  });

  it("D7 09:59 KST(아직 만료 전)에 열면 오늘 끝난다는 모달이 뜬다", async () => {
    vi.setSystemTime(kst(2026, 11, 8, 9, 59));
    seed();
    render(<GuestLifecycle />);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText("오늘 체험 기간이 끝나요")).toBeTruthy();
    expect(screen.getByText(/기록 3개/)).toBeTruthy();
    expect(peekGuestData()).not.toBeNull();
  });

  it("D5 23:59 KST에는 모달이 뜨지 않는다", () => {
    vi.setSystemTime(kst(2026, 11, 6, 23, 59));
    seed();
    render(<GuestLifecycle />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(peekGuestData()).not.toBeNull();
  });

  it("D7 10:00 KST(만료)에는 모달 대신 기록이 삭제되고 한 줄로 알린다", () => {
    vi.setSystemTime(kst(2026, 11, 8, 10, 0));
    seed();
    render(<GuestLifecycle />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(peekGuestData()).toBeNull();
    expect(toastSpy).toHaveBeenCalledTimes(1);
  });
});
