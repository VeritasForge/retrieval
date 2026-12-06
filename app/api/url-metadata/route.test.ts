// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

// auth mocking
vi.mock("@/lib/auth-utils", () => ({
  getAuthUserId: vi.fn(),
  unauthorized: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
}));

// url-validate mocking — 실제 DNS 호출 회피
vi.mock("@/lib/url-validate", () => ({
  validateUrlForFetch: vi.fn(),
}));

// next/cache mocking — vitest 환경엔 incrementalCache 없음
vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

// fetch mocking
const fetchMock = vi.fn();
global.fetch = fetchMock as unknown as typeof fetch;

import { GET } from "./route";
import { getAuthUserId } from "@/lib/auth-utils";
import { validateUrlForFetch } from "@/lib/url-validate";

function makeRequest(url: string) {
  return new Request(`http://localhost/api/url-metadata?url=${encodeURIComponent(url)}`);
}

describe("GET /api/url-metadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  // [Boundary] fetch가 타임아웃(5s) 초과 → setTimeout 콜백이 controller.abort() 실행
  // F-06: title hint 우연 일치가 아니라 abort가 *실제로* 발생함을 직접 검증한다.
  //  - fetch가 AbortSignal과 함께 호출됐는지
  //  - 타이머 진행 후 그 signal.aborted === true 인지 (timeout 콜백이 abort()를 호출)
  //  - abort 이벤트가 실제로 발화했는지 (listener spy)
  it("[Boundary] fetch 타임아웃 → 5s 경과 시 AbortSignal이 abort되고 fallback", async () => {
    vi.useFakeTimers();
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });

    const abortListener = vi.fn();
    let capturedSignal: AbortSignal | undefined;
    // fetch는 signal.abort 시 reject (실제 fetch 동작 모사) → 타임아웃 콜백이 abort를 호출하면 reject
    fetchMock.mockImplementation((_url: string, init: { signal: AbortSignal }) => {
      capturedSignal = init.signal;
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          abortListener();
          reject(new Error("aborted"));
        });
      });
    });

    const promise = GET(makeRequest("https://leetcode.com/problems/two-sum"));

    // fetch는 AbortSignal과 함께 호출됐고, 아직 타임아웃 전이므로 abort 안 됨
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal!.aborted).toBe(false);
    expect(abortListener).not.toHaveBeenCalled();

    // 타임아웃(5s) 경과 → setTimeout 콜백 실행 → controller.abort()
    await vi.advanceTimersByTimeAsync(5000);

    // abort가 실제로 발생했음을 직접 검증 (hint 우연 일치가 아님)
    expect(capturedSignal!.aborted).toBe(true);
    expect(abortListener).toHaveBeenCalledTimes(1);

    const res = await promise;
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("Two Sum"); // abort → fetchOnce catch → fallback(hint)
    vi.useRealTimers();
  });

  // [Happy]
  it("[Happy] 인증 + 검증 + fetch 성공 시 title/favicon 반환", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Map([["content-length", "200"]]),
      text: async () => `<html><head><title>Foo</title><link rel="icon" href="/i.png" /></head></html>`,
    });

    const res = await GET(makeRequest("https://example.com/foo"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("Foo");
    expect(json.faviconUrl).toBe("https://example.com/i.png");
    expect(json.host).toBe("example.com");
  });

  // [Happy] C2: redirect 1회 정상 따라감
  it("[Happy] redirect 1회 + Location 재검증 통과 시 최종 응답 처리", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 301,
        headers: new Map([["location", "https://example.com/final"]]),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Map([["content-length", "100"]]),
        text: async () => `<html><head><title>Final</title></head></html>`,
      });

    const res = await GET(makeRequest("https://example.com/foo"));
    const json = await res.json();
    expect(json.title).toBe("Final");
  });

  // [Boundary] — T4 동작 변경: fetch 실패 시 url hint 폴백 (T4 plan 의도)
  it("[Boundary] fetch가 실패하면 200 + url hint + host fallback", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock.mockRejectedValue(new Error("network"));

    const res = await GET(makeRequest("https://example.com/foo"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("Foo"); // T4: hint fallback
    expect(json.host).toBe("example.com");
  });

  // [Boundary] C2: redirect 의 Location 이 사설 IP면 fallback
  it("[Boundary] redirect Location 검증 실패 시 url hint + host fallback", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch)
      .mockResolvedValueOnce({ ok: true, resolvedAddress: "1.2.3.4" })  // 첫 URL
      .mockResolvedValueOnce({ ok: false, reason: "private ipv4 address" });  // Location
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 301,
      headers: new Map([["location", "http://10.0.0.1/internal"]]),
    });

    const res = await GET(makeRequest("https://example.com/foo"));
    const json = await res.json();
    expect(json.title).toBe("Foo"); // T4: hint fallback
    expect(json.host).toBe("example.com");
  });

  // [Boundary] — hint 추출 불가 URL (path 없음) → title이 진짜로 null인 케이스 커버
  it("[Boundary] fetch 실패 + hint 추출 불가 URL (root) → title null", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock.mockRejectedValue(new Error("network"));

    const res = await GET(makeRequest("https://example.com/"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBeNull();
    expect(json.iconKey).toBeNull();
    expect(json.host).toBe("example.com");
  });

  // [Error]
  it("[Error] 비인증 → 401", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue(null);

    const res = await GET(makeRequest("https://example.com/foo"));
    expect(res.status).toBe(401);
  });

  it("[Error] URL 누락 → 400", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");

    const req = new Request("http://localhost/api/url-metadata");
    const res = await GET(req);
    expect(res.status).toBe(400);
  });

  it("[Error] 사설 IP/스킴 차단 → 400", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: false, reason: "private ipv4 address" });

    const res = await GET(makeRequest("http://10.0.0.1/foo"));
    expect(res.status).toBe(400);
  });

  // T4: iconKey + url hint 통합
  it("[Happy] 200 + og:title 있는 응답 → og:title 사용, iconKey 매핑 (LeetCode → code-2)", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Map([["content-length", "200"]]),
      text: async () =>
        `<html><head><title>Generic</title><meta property="og:title" content="Real LeetCode Title" /></head></html>`,
    });

    const res = await GET(makeRequest("https://leetcode.com/problems/two-sum"));
    const json = await res.json();
    expect(json.title).toBe("Real LeetCode Title");
    expect(json.iconKey).toBe("code-2");
  });

  it("[Boundary] 200 + title 추출 실패 (og/twitter/title 모두 부재) → url hint 사용, iconKey 매핑", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Map([["content-length", "100"]]),
      text: async () => `<html><head></head><body></body></html>`,
    });

    const res = await GET(makeRequest("https://leetcode.com/problems/first-bad-version"));
    const json = await res.json();
    expect(json.title).toBe("First Bad Version");
    expect(json.iconKey).toBe("code-2");
  });

  // [Error] fetch는 성공(200)했으나 res.text()가 throw → 바깥 catch(line 77)로 fallback
  it("[Error] res.text() throw → 바깥 catch에서 url hint + host fallback", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Map([["content-length", "100"]]),
      text: async () => {
        throw new Error("stream read error");
      },
    });

    const res = await GET(makeRequest("https://leetcode.com/problems/valid-anagram"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("Valid Anagram"); // hint fallback
    expect(json.host).toBe("leetcode.com");
  });

  // [Boundary] Content-Length 헤더가 1MB 초과 → 사전 차단 fallback
  it("[Boundary] Content-Length > 1MB → fallback (text 미호출)", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    const textSpy = vi.fn();
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Map([["content-length", String(2 * 1024 * 1024)]]),
      text: textSpy,
    });

    const res = await GET(makeRequest("https://leetcode.com/problems/two-sum"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("Two Sum"); // hint fallback
    expect(textSpy).not.toHaveBeenCalled();
  });

  // [Boundary] body가 1MB 초과 (헤더엔 없으나 실제 text가 큼) → fallback
  it("[Boundary] body 길이 > 1MB → fallback", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    const huge = "x".repeat(1024 * 1024 + 1);
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Map(), // content-length 없음
      text: async () => huge,
    });

    const res = await GET(makeRequest("https://leetcode.com/problems/two-sum"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("Two Sum"); // hint fallback
  });

  // [Boundary] redirect 응답이지만 Location 헤더 없음 → fallback
  it("[Boundary] 3xx인데 Location 헤더 없음 → fallback", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock.mockResolvedValue({
      ok: false,
      status: 302,
      headers: new Map(), // location 없음
    });

    const res = await GET(makeRequest("https://leetcode.com/problems/two-sum"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("Two Sum"); // hint fallback
  });

  // [Boundary] redirect 후 두 번째도 redirect → 거부 fallback
  it("[Boundary] redirect 연쇄(2회) → 두 번째 redirect 거부 fallback", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 301,
        headers: new Map([["location", "https://leetcode.com/intermediate"]]),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 301,
        headers: new Map([["location", "https://leetcode.com/again"]]),
      });

    const res = await GET(makeRequest("https://leetcode.com/problems/two-sum"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("Two Sum"); // hint fallback
  });

  // [Boundary] redirect 후 두 번째 fetch가 null(네트워크 실패) → fallback
  it("[Boundary] redirect 후 두 번째 fetch 실패(null) → fallback", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 301,
        headers: new Map([["location", "https://leetcode.com/final"]]),
      })
      .mockRejectedValueOnce(new Error("network on redirect"));

    const res = await GET(makeRequest("https://leetcode.com/problems/two-sum"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("Two Sum"); // hint fallback
  });

  it("[Error] 403 응답 (Cloudflare 차단) → fallback 객체에 url hint + iconKey 'code-2'", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue("user-1");
    vi.mocked(validateUrlForFetch).mockResolvedValue({ ok: true, resolvedAddress: "1.2.3.4" });
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      headers: new Map(),
    });

    const res = await GET(makeRequest("https://leetcode.com/problems/number-of-1-bits"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.title).toBe("Number Of 1 Bits");
    expect(json.iconKey).toBe("code-2");
    expect(json.host).toBe("leetcode.com");
  });
});
