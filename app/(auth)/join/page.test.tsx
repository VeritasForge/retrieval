// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen } from "@/test/render";

const { peekSpy, listeners } = vi.hoisted(() => ({
  peekSpy: vi.fn(),
  listeners: new Set<() => void>(),
}));
vi.mock("@/lib/guest/store", () => ({
  peekGuestData: peekSpy,
  subscribeGuestStore: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));

// next/link로 그린 앵커에는 표식을 붙여, 로그인·가입이 클라이언트 이동(Link)이 아닌 일반 <a>(전체 페이지 이동)인지 구분한다.
vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-client-nav="" {...rest}>
      {children}
    </a>
  ),
}));

import { renderToString } from "react-dom/server";
import JoinPage from "./page";

describe("JoinPage", () => {
  beforeEach(() => {
    peekSpy.mockReset();
    listeners.clear();
  });

  it("저장소가 바뀌었다고 알리면 개수를 다시 읽는다", () => {
    peekSpy.mockReturnValue({ tasks: [{}] });
    render(<JoinPage />);
    expect(screen.getByText(/지금까지 복습한 1개/)).toBeTruthy();
    expect(listeners.size).toBe(1);

    peekSpy.mockReturnValue({ tasks: [{}, {}] });
    act(() => listeners.forEach((l) => l()));
    expect(screen.getByText(/지금까지 복습한 2개/)).toBeTruthy();
  });

  it("게스트 기록이 있으면 안내 문구에 개수를 넣어 보여 준다", () => {
    peekSpy.mockReturnValue({ tasks: [{}, {}, {}] });
    render(<JoinPage />);
    expect(
      screen.getByText(
        "지금까지 복습한 3개 기록이 계정으로 옮겨지고, 이 기기에 남은 임시 기록은 정리됩니다.",
      ),
    ).toBeTruthy();
  });

  it("기록이 없으면 안내 문구가 없다", () => {
    peekSpy.mockReturnValue(null);
    render(<JoinPage />);
    expect(screen.queryByText(/계정으로 옮겨지고/)).toBeNull();
    peekSpy.mockReturnValue({ tasks: [] });
    render(<JoinPage />);
    expect(screen.queryByText(/계정으로 옮겨지고/)).toBeNull();
  });

  it("로그인·가입 링크는 Link가 아닌 일반 <a>라서 전체 페이지 이동으로 클라이언트 캐시와 게스트 모드 상태를 비운다", () => {
    peekSpy.mockReturnValue(null);
    render(<JoinPage />);
    for (const [name, href] of [["로그인", "/login"], ["가입", "/signup"]] as const) {
      const link = screen.getByRole("link", { name });
      expect(link.tagName).toBe("A");
      expect(link.getAttribute("href")).toBe(href);
      expect(link.hasAttribute("data-client-nav")).toBe(false);
    }
  });

  it("폭을 꽉 채우는 로그인 링크는 w-full을 달아 마우스를 올려도 커지지 않는다", () => {
    render(<JoinPage />);
    expect(screen.getByRole("link", { name: "로그인" }).className.split(/\s+/)).toContain("w-full");
  });

  it("로그인(/login)과 가입(/signup) 링크가 있다", () => {
    peekSpy.mockReturnValue(null);
    render(<JoinPage />);
    expect(screen.getByRole("link", { name: "로그인" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: "가입" }).getAttribute("href")).toBe("/signup");
  });

  it("서버 렌더에서는 저장소를 읽지 않고 안내 문구를 넣지 않는다", () => {
    peekSpy.mockReturnValue({ tasks: [{}, {}] });
    const html = renderToString(<JoinPage />);
    expect(html).not.toContain("계정으로 옮겨지고");
    expect(peekSpy).not.toHaveBeenCalled();
  });
});
