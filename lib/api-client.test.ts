import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/guest/api", () => ({
  handleGuestRequest: vi.fn(),
}));

import { handleGuestRequest } from "@/lib/guest/api";
import { apiFetch, isGuestMode, setGuestMode } from "./api-client";

describe("apiFetch", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    setGuestMode(false);
    global.fetch = vi.fn().mockResolvedValue({ ok: true } as Response);
  });

  afterEach(() => {
    setGuestMode(false);
    global.fetch = originalFetch;
  });

  it("게스트 모드가 아니면 fetch에 그대로 위임한다", async () => {
    await apiFetch("/api/tasks");
    expect(global.fetch).toHaveBeenLastCalledWith("/api/tasks");

    const init = { method: "DELETE" };
    await apiFetch("/api/tasks/1", init);
    expect(global.fetch).toHaveBeenLastCalledWith("/api/tasks/1", init);
    expect(handleGuestRequest).not.toHaveBeenCalled();
  });

  it("setGuestMode로 게스트 여부를 바꾸고 isGuestMode로 읽는다", () => {
    expect(isGuestMode()).toBe(false);
    setGuestMode(true);
    expect(isGuestMode()).toBe(true);
  });

  it("게스트 모드이면 handleGuestRequest 결과를 Response로 돌려준다", async () => {
    setGuestMode(true);
    vi.mocked(handleGuestRequest).mockReturnValue({ status: 201, body: { id: "t1" } });

    const res = await apiFetch("/api/tasks", {
      method: "POST",
      body: JSON.stringify({ title: "a" }),
    });

    expect(handleGuestRequest).toHaveBeenCalledWith("POST", "/api/tasks", { title: "a" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "t1" });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("게스트 모드에서 본문이 없는 요청은 body를 undefined로 넘긴다", async () => {
    setGuestMode(true);
    vi.mocked(handleGuestRequest).mockReturnValue({ status: 200, body: [] });

    await apiFetch("/api/tasks");

    expect(handleGuestRequest).toHaveBeenCalledWith("GET", "/api/tasks", undefined);
  });
});
