import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetcher } from "./fetcher";

describe("fetcher", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  // [Happy]
  it("returns parsed JSON for 2xx responses", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "OK",
      json: () => Promise.resolve({ foo: "bar" }),
    } as Response);

    const result = await fetcher<{ foo: string }>("/api/test");
    expect(result).toEqual({ foo: "bar" });
    expect(global.fetch).toHaveBeenCalledWith("/api/test");
  });

  // [Error] non-2xx
  it("throws Error with status and statusText when response is not ok", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      json: () => Promise.resolve({}),
    } as Response);

    await expect(fetcher("/api/test")).rejects.toThrow(
      "Fetch failed: 500 Internal Server Error"
    );
  });

  // [Error] network failure
  it("propagates network errors from fetch", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("Network down"));

    await expect(fetcher("/api/test")).rejects.toThrow("Network down");
  });
});
