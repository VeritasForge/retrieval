// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@/test/render";

// next/navigation usePathname mock
const { pathnameHolder } = vi.hoisted(() => ({ pathnameHolder: { value: "/" } }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathnameHolder.value,
}));

// ui-store mock — sidebarCollapsed + toggleSidebar spy
const { storeState } = vi.hoisted(() => ({
  storeState: { sidebarCollapsed: false, toggleSidebar: vi.fn() },
}));
vi.mock("@/stores/ui-store", () => ({
  useUiStore: () => storeState,
}));

// ThemeToggle mock — 렌더 여부만 검사 (자체 테스트 별도 존재)
vi.mock("./theme-toggle", () => ({
  ThemeToggle: () => <div data-testid="theme-toggle" />,
}));

// next/link mock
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

import { Sidebar } from "./sidebar";

describe("Sidebar", () => {
  beforeEach(() => {
    pathnameHolder.value = "/";
    storeState.sidebarCollapsed = false;
    storeState.toggleSidebar.mockClear();
  });

  // [Happy] 펼친 상태 — 로고 + 라벨 + ThemeToggle 렌더
  it("[Happy] collapsed=false — 로고/라벨/ThemeToggle 렌더", () => {
    render(<Sidebar />);
    expect(screen.getByText("Retrieval")).toBeTruthy();
    expect(screen.getByText("대시보드")).toBeTruthy();
    expect(screen.getByText("통계")).toBeTruthy();
    expect(screen.getByTestId("theme-toggle")).toBeTruthy();
  });

  // [Happy] 토글 버튼 클릭 → toggleSidebar
  it("[Happy] 토글 버튼 클릭 → toggleSidebar 호출", () => {
    render(<Sidebar />);
    // nav 링크는 anchor, 토글은 유일한 button
    fireEvent.click(screen.getByRole("button"));
    expect(storeState.toggleSidebar).toHaveBeenCalled();
  });

  // [Happy] active 상태 — pathname='/' → 대시보드 active
  it("[Happy] pathname='/' → 대시보드 링크 active 스타일", () => {
    render(<Sidebar />);
    expect(screen.getByTestId("nav-/").className).toContain("neon-accent-bar");
    expect(screen.getByTestId("nav-/statistics").className).toContain("text-muted-foreground");
  });

  // [Boundary] collapsed=true — 로고/라벨 숨김 (아이콘만)
  it("[Boundary] collapsed=true — 로고/라벨 텍스트 숨김", () => {
    storeState.sidebarCollapsed = true;
    render(<Sidebar />);
    expect(screen.queryByText("Retrieval")).toBeNull();
    expect(screen.queryByText("대시보드")).toBeNull();
    // 링크 자체는 여전히 존재 (아이콘만)
    expect(screen.getByTestId("nav-/")).toBeTruthy();
  });

  // [Boundary] 하위 경로 → startsWith 매칭
  it("[Boundary] '/categories/123' → 카테고리 active (startsWith)", () => {
    pathnameHolder.value = "/categories/123";
    render(<Sidebar />);
    expect(screen.getByTestId("nav-/categories").className).toContain("neon-accent-bar");
    expect(screen.getByTestId("nav-/").className).toContain("text-muted-foreground");
  });

  // 순수 네비 컴포넌트 — [Error] 자연 부재 (외부 IO 없음).

  // 메뉴 화면은 요청마다 서버에서 그려져 기본으로는 미리 받아지지 않는다.
  // prefetch를 켜야 클릭할 때 서버 응답을 기다리지 않는다.
  it("[Happy] 메뉴 링크 5개 모두 미리 받기(prefetch)가 켜져 있다", () => {
    pathnameHolder.value = "/";
    render(<Sidebar />);
    for (const href of ["/", "/statistics", "/categories", "/strategies", "/settings"]) {
      expect(screen.getByTestId(`nav-${href}`).getAttribute("data-prefetch")).toBe("true");
    }
  });
});
