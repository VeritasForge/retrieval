// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { SWRConfig } from "swr";
import { UrlMention } from "./url-mention";

const fetchMock = vi.fn();
global.fetch = fetchMock as unknown as typeof fetch;

// C4: 매 테스트별 fresh SWR cache provider
function renderWithFreshCache(ui: React.ReactElement) {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>{ui}</SWRConfig>
  );
}

describe("UrlMention", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // [Happy]
  it("[Happy] metadata 성공 시 title 표시", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        title: "Foo",
        faviconUrl: "https://example.com/i.png",
        host: "example.com",
      }),
    });
    renderWithFreshCache(<UrlMention url="https://example.com/foo" />);
    await waitFor(() => expect(screen.getByText("Foo")).toBeTruthy());

    const link = screen.getByRole("link") as HTMLAnchorElement;
    expect(link.href).toBe("https://example.com/foo");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener noreferrer");
  });

  // [Boundary]
  it("[Boundary] 로딩 중 host fallback", async () => {
    // fetch 미해결 (pending). fresh cache provider라 [Happy] 캐시 영향 없음
    fetchMock.mockReturnValue(new Promise(() => {}));
    renderWithFreshCache(<UrlMention url="https://example.com/foo" />);
    expect(screen.getByText("example.com")).toBeTruthy();
  });

  it("[Boundary] title이 null이면 host로", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ title: null, faviconUrl: null, host: "example.com" }),
    });
    renderWithFreshCache(<UrlMention url="https://example.com/foo" />);
    await waitFor(() => expect(screen.getByText("example.com")).toBeTruthy());
  });

  // [Boundary] H1: favicon 로드 실패 시 LinkIcon fallback
  it("[Boundary] favicon img onError 시 LinkIcon으로 fallback", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        title: "Foo",
        faviconUrl: "https://example.com/dead-favicon.png",
        host: "example.com",
      }),
    });
    renderWithFreshCache(<UrlMention url="https://example.com/foo" />);
    const img = await screen.findByRole("img", { hidden: true });
    fireEvent.error(img);
    // onError 후 LinkIcon (img가 사라지고 svg로 교체)
    await waitFor(() => {
      expect(screen.queryByRole("img", { hidden: true })).toBeNull();
    });
  });

  // [Error]
  it("[Error] fetch 실패 시 host fallback", async () => {
    fetchMock.mockRejectedValue(new Error("network"));
    renderWithFreshCache(<UrlMention url="https://example.com/foo" />);
    await waitFor(() => expect(screen.getByText("example.com")).toBeTruthy());
  });

  // [Error] url prop이 파싱 불가 → getHost catch → 원본 url을 fallback label로 사용
  it("[Error] 파싱 불가 url → getHost catch에서 원본 url 반환 (로딩 중 label)", () => {
    // fetch pending 상태 + 잘못된 url → data 없음 → fallbackHost = getHost(url) = 원본
    fetchMock.mockReturnValue(new Promise(() => {}));
    renderWithFreshCache(<UrlMention url="not a url" />);
    expect(screen.getByText("not a url")).toBeTruthy();
  });

  // [Error] res.ok=false (HTTP 500 등) → fetcher가 throw → SWR error → host fallback
  it("[Error] res.ok=false → fetcher throw → host fallback", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    renderWithFreshCache(<UrlMention url="https://example.com/foo" />);
    await waitFor(() => expect(screen.getByText("example.com")).toBeTruthy());
    // 에러 상태이므로 favicon/iconKey 없이 LinkIcon만
    expect(screen.queryByRole("img", { hidden: true })).toBeNull();
  });

  // [Boundary] data 도착 + favicon 없음 + registry에 없는 iconKey → ICON_REGISTRY[key] ?? null → LinkIcon
  it("[Boundary] registry에 없는 iconKey → ?? null 폴백으로 LinkIcon", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        title: "Foo",
        faviconUrl: null,
        host: "example.com",
        iconKey: "unknown-icon-key", // 런타임에 도착할 수 있는 미등록 키 (registry 미스 → ?? null)
      }),
    });
    renderWithFreshCache(<UrlMention url="https://example.com/foo" />);
    await waitFor(() => expect(screen.getByText("Foo")).toBeTruthy());
    // 미등록 키 → IconComponent null → url-mention-icon 미렌더 (LinkIcon)
    expect(screen.queryByTestId("url-mention-icon")).toBeNull();
    expect(screen.queryByRole("img", { hidden: true })).toBeNull();
  });

  // T5: iconKey 폴백 통합 테스트
  it("[Happy] favicon 있음 + iconKey 있음 → favicon 우선 (iconKey 무시)", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        title: "Two Sum",
        faviconUrl: "https://leetcode.com/favicon.ico",
        host: "leetcode.com",
        iconKey: "code-2",
      }),
    });
    renderWithFreshCache(<UrlMention url="https://leetcode.com/problems/two-sum" />);
    await waitFor(() => expect(screen.getByText("Two Sum")).toBeTruthy());
    // favicon img가 렌더되어야 함, iconKey 폴백 SVG는 없어야 함
    expect(screen.getByRole("img", { hidden: true })).toBeTruthy();
    expect(screen.queryByTestId("url-mention-icon")).toBeNull();
  });

  it("[Boundary] 로딩 중에는 iconKey 무시하고 LinkIcon 유지", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    renderWithFreshCache(<UrlMention url="https://leetcode.com/problems/two-sum" />);
    // 로딩 중 host text, favicon 없음, iconKey 미적용
    expect(screen.getByText("leetcode.com")).toBeTruthy();
    expect(screen.queryByRole("img", { hidden: true })).toBeNull();
    expect(screen.queryByTestId("url-mention-icon")).toBeNull();
  });

  it("[Boundary] data 도착 + favicon 없음 + iconKey='code-2' → Code2 SVG", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        title: "Two Sum",
        faviconUrl: null,
        host: "leetcode.com",
        iconKey: "code-2",
      }),
    });
    renderWithFreshCache(<UrlMention url="https://leetcode.com/problems/two-sum" />);
    await waitFor(() => expect(screen.getByText("Two Sum")).toBeTruthy());
    // iconKey SVG가 렌더되어야 함
    const icon = await screen.findByTestId("url-mention-icon");
    expect(icon.getAttribute("data-icon-key")).toBe("code-2");
    // favicon img는 없어야 함
    expect(screen.queryByRole("img", { hidden: true })).toBeNull();
  });

  it("[Boundary] data 도착 + favicon 없음 + iconKey null → LinkIcon (registry 아이콘 없음)", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        title: "Foo",
        faviconUrl: null,
        host: "example.com",
        iconKey: null,
      }),
    });
    renderWithFreshCache(<UrlMention url="https://example.com/foo" />);
    await waitFor(() => expect(screen.getByText("Foo")).toBeTruthy());
    expect(screen.queryByTestId("url-mention-icon")).toBeNull();
    expect(screen.queryByRole("img", { hidden: true })).toBeNull();
  });

  it("[Error] favicon onError + iconKey='code-2' → Code2로 폴백", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        title: "Two Sum",
        faviconUrl: "https://leetcode.com/dead-favicon.png",
        host: "leetcode.com",
        iconKey: "code-2",
      }),
    });
    renderWithFreshCache(<UrlMention url="https://leetcode.com/problems/two-sum" />);
    const img = await screen.findByRole("img", { hidden: true });
    fireEvent.error(img);
    // img 사라지고 iconKey SVG로 폴백
    await waitFor(() => {
      expect(screen.queryByRole("img", { hidden: true })).toBeNull();
      expect(screen.getByTestId("url-mention-icon").getAttribute("data-icon-key")).toBe(
        "code-2"
      );
    });
  });
});
