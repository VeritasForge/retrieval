// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@/test/render";

const { peekSpy } = vi.hoisted(() => ({ peekSpy: vi.fn() }));
vi.mock("@/lib/guest/store", () => ({ peekGuestData: peekSpy }));

vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { renderToString } from "react-dom/server";
import JoinPage from "./page";

describe("JoinPage", () => {
  beforeEach(() => peekSpy.mockReset());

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
