import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { apiFetchSpy, isGuestModeSpy } = vi.hoisted(() => ({
  apiFetchSpy: vi.fn(),
  isGuestModeSpy: vi.fn(),
}));
vi.mock("@/lib/api-client", () => ({ apiFetch: apiFetchSpy, isGuestMode: isGuestModeSpy }));

import { fetcher } from "./fetcher";

function response(status: number, statusText: string) {
  return { ok: status < 400, status, statusText, json: () => Promise.resolve({}) } as Response;
}

describe("fetcher 401 처리 (세션 만료)", () => {
  // node 환경에는 window가 없다. 실제 이동 대신 assign 호출만 기록한다(jsdom의 "Not implemented: navigation" 출력도 피함).
  const assign = vi.fn();

  beforeEach(() => {
    assign.mockReset();
    apiFetchSpy.mockReset();
    isGuestModeSpy.mockReset().mockReturnValue(false);
    vi.stubGlobal("window", { location: { assign } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("게스트 모드가 아닐 때 401이면 /login으로 이동하고 오류도 그대로 던진다", async () => {
    apiFetchSpy.mockResolvedValue(response(401, "Unauthorized"));

    await expect(fetcher("/api/reviews")).rejects.toThrow("Fetch failed: 401 Unauthorized");
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith("/login");
  });

  it("게스트 모드에서는 401이어도 이동하지 않는다", async () => {
    isGuestModeSpy.mockReturnValue(true);
    apiFetchSpy.mockResolvedValue(response(401, "Unauthorized"));

    await expect(fetcher("/api/reviews")).rejects.toThrow("Fetch failed: 401 Unauthorized");
    expect(assign).not.toHaveBeenCalled();
  });

  it.each([
    [403, "Forbidden"],
    [500, "Internal Server Error"],
  ])("401이 아닌 오류(%s)는 이동하지 않고 던지기만 한다", async (status, statusText) => {
    apiFetchSpy.mockResolvedValue(response(status, statusText));

    await expect(fetcher("/api/reviews")).rejects.toThrow(`Fetch failed: ${status} ${statusText}`);
    expect(assign).not.toHaveBeenCalled();
  });
});
