// @vitest-environment jsdom
import { StrictMode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@/test/render";

const { peekSpy, clearSpy, toastSpy, toastErrorSpy, mutateSpy } = vi.hoisted(() => ({
  peekSpy: vi.fn(),
  clearSpy: vi.fn(),
  toastSpy: vi.fn(),
  toastErrorSpy: vi.fn(),
  mutateSpy: vi.fn(),
}));
vi.mock("@/lib/guest/store", () => ({
  peekGuestData: peekSpy,
  clearGuestData: clearSpy,
  hasGuestRecords: (d: { tasks: unknown[] }) => d.tasks.length > 0,
}));
vi.mock("sonner", () => ({ toast: Object.assign(toastSpy, { error: toastErrorSpy }) }));
vi.mock("swr", () => ({ __esModule: true, default: vi.fn(), mutate: mutateSpy }));

import { GuestImportRunner } from "./guest-import-runner";

const NOW = "2026-11-01T09:00:00.000Z";
const guestData = (tasks = 1) => ({
  version: 1,
  guestId: "11111111-1111-4111-8111-111111111111",
  firstUsedAt: NOW,
  categories: [],
  strategies: [],
  tasks: Array.from({ length: tasks }, (_, i) => ({ id: String(i) })),
  reviews: [],
  dismissed: { firstSessionCard: false, expiryModal: false },
});

const fetchSpy = vi.fn();
const response = (ok: boolean, body: unknown) =>
  ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response;

describe("GuestImportRunner", () => {
  beforeEach(() => {
    peekSpy.mockReset().mockReturnValue(guestData());
    clearSpy.mockReset();
    toastSpy.mockReset();
    toastErrorSpy.mockReset();
    mutateSpy.mockReset();
    fetchSpy.mockReset();
    vi.stubGlobal("fetch", fetchSpy);
  });

  it("성공하면 이 기기의 기록을 지우고 N개 기록을 계정으로 옮겼어요 알림을 보이고 SWR 전체를 다시 불러온다", async () => {
    fetchSpy.mockResolvedValue(response(true, { status: "imported", taskCount: 3 }));
    render(<GuestImportRunner />);

    await waitFor(() => expect(clearSpy).toHaveBeenCalledTimes(1));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("/api/guest/import");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body).guestId).toBe("11111111-1111-4111-8111-111111111111");
    expect(toastSpy).toHaveBeenCalledWith("3개 기록을 계정으로 옮겼어요.");
    expect(toastErrorSpy).not.toHaveBeenCalled();
    expect(mutateSpy).toHaveBeenCalledTimes(1);
    const matcher = mutateSpy.mock.calls[0][0] as () => boolean;
    expect(matcher()).toBe(true);
  });

  it("already_imported이면 기록을 지우되 알림은 보이지 않는다", async () => {
    fetchSpy.mockResolvedValue(response(true, { status: "already_imported", taskCount: 0 }));
    render(<GuestImportRunner />);

    await waitFor(() => expect(clearSpy).toHaveBeenCalledTimes(1));
    expect(toastSpy).not.toHaveBeenCalled();
    expect(toastErrorSpy).not.toHaveBeenCalled();
  });

  it("서버가 500이면 기록을 지우지 않고 오류 알림을 보인다", async () => {
    fetchSpy.mockResolvedValue(response(false, { error: "x" }));
    render(<GuestImportRunner />);

    await waitFor(() => expect(toastErrorSpy).toHaveBeenCalledTimes(1));
    expect(clearSpy).not.toHaveBeenCalled();
    expect(toastSpy).not.toHaveBeenCalled();
    expect(mutateSpy).not.toHaveBeenCalled();
  });

  it("네트워크 오류로 fetch가 던져도 기록을 지우지 않는다", async () => {
    fetchSpy.mockRejectedValue(new Error("network"));
    render(<GuestImportRunner />);

    await waitFor(() => expect(toastErrorSpy).toHaveBeenCalledTimes(1));
    expect(clearSpy).not.toHaveBeenCalled();
  });

  it("저장된 게스트 데이터가 없으면 요청하지 않는다", () => {
    peekSpy.mockReturnValue(null);
    render(<GuestImportRunner />);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
  });

  it("과제가 하나도 없으면 요청 없이 저장소만 비운다", () => {
    peekSpy.mockReturnValue(guestData(0));
    render(<GuestImportRunner />);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).not.toHaveBeenCalled();
  });

  it("StrictMode로 효과가 두 번 실행돼도 요청은 한 번이다", async () => {
    fetchSpy.mockResolvedValue(response(true, { status: "imported", taskCount: 1 }));
    render(
      <StrictMode>
        <GuestImportRunner />
      </StrictMode>,
    );

    await waitFor(() => expect(clearSpy).toHaveBeenCalledTimes(1));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
