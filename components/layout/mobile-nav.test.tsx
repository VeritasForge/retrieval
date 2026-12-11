// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

// next/navigation usePathname mock — active 상태 분기 검증.
const { pathnameHolder } = vi.hoisted(() => ({ pathnameHolder: { value: "/" } }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathnameHolder.value,
}));

// next/link mock — anchor로 렌더 (href/className 검사)
vi.mock("next/link", () => ({
  default: ({
    href,
    className,
    prefetch,
    children,
  }: {
    href: string;
    className: string;
    prefetch?: boolean;
    children: React.ReactNode;
  }) => (
    <a href={href} className={className} data-testid={`nav-${href}`} data-prefetch={String(prefetch)}>
      {children}
    </a>
  ),
}));

import { MobileNav } from "./mobile-nav";

describe("MobileNav", () => {
  // [Happy] 5개 네비 항목 렌더
  it("[Happy] 모든 네비 항목 렌더 (홈/통계/카테고리/전략/설정)", () => {
    pathnameHolder.value = "/";
    render(<MobileNav />);
    expect(screen.getByText("홈")).toBeTruthy();
    expect(screen.getByText("통계")).toBeTruthy();
    expect(screen.getByText("카테고리")).toBeTruthy();
    expect(screen.getByText("전략")).toBeTruthy();
    expect(screen.getByText("설정")).toBeTruthy();
  });

  // [Happy] pathname="/" → 홈만 active (text-primary), 나머지 muted
  it("[Happy] pathname='/' → 홈 active, 다른 항목 비active", () => {
    pathnameHolder.value = "/";
    render(<MobileNav />);
    expect(screen.getByTestId("nav-/").className).toContain("text-primary");
    expect(screen.getByTestId("nav-/statistics").className).toContain("text-muted-foreground");
  });

  // [Boundary] pathname="/statistics/detail" → startsWith 매칭 (통계 active, 홈 비active)
  it("[Boundary] 하위 경로 '/statistics/detail' → 통계 active (startsWith), 홈 비active", () => {
    pathnameHolder.value = "/statistics/detail";
    render(<MobileNav />);
    // 홈은 exact match만 active → "/" !== "/statistics/detail" → 비active
    expect(screen.getByTestId("nav-/").className).toContain("text-muted-foreground");
    expect(screen.getByTestId("nav-/statistics").className).toContain("text-primary");
  });

  // 순수 네비 컴포넌트 — [Error] 자연 부재 (외부 IO 없음).

  // 메뉴 화면은 요청마다 서버에서 그려져 기본으로는 미리 받아지지 않는다.
  // prefetch를 켜야 클릭할 때 서버 응답을 기다리지 않는다.
  it("[Happy] 메뉴 링크 5개 모두 미리 받기(prefetch)가 켜져 있다", () => {
    pathnameHolder.value = "/";
    render(<MobileNav />);
    for (const href of ["/", "/statistics", "/categories", "/strategies", "/settings"]) {
      expect(screen.getByTestId(`nav-${href}`).getAttribute("data-prefetch")).toBe("true");
    }
  });

  // 버튼·알약·본문 여백이 같은 값에서 위치를 계산하므로, 메뉴 높이도 그 값으로 정해져야 어긋나지 않는다.
  it("[Happy] 메뉴 높이를 전역 값 --bottom-nav-height로 지정한다", () => {
    pathnameHolder.value = "/";
    render(<MobileNav />);
    expect(screen.getByRole("navigation").className).toContain("h-(--bottom-nav-height)");
  });
});
