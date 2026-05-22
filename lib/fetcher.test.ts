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

  // [Boundary] 200 OK + non-JSON body (proxy/CDN HTML 응답 시나리오)
  // res.json()이 throw하면 SWR의 error로 전파됨을 검증.
  it("propagates SyntaxError when 2xx body is not JSON", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "OK",
      json: () => Promise.reject(new SyntaxError("Unexpected token < in JSON")),
    } as Response);

    await expect(fetcher("/api/test")).rejects.toThrow(SyntaxError);
  });
});
