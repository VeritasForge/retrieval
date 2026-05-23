// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@/test/render";

// @wrksz/themes/client useTheme mock — theme 상태 + setTheme spy를 hoisted holder로 제어.
const { themeState } = vi.hoisted(() => ({
  themeState: { theme: "light" as string, setTheme: vi.fn() },
}));

vi.mock("@wrksz/themes/client", () => ({
  useTheme: () => ({ theme: themeState.theme, setTheme: themeState.setTheme }),
}));

import { ThemeToggle } from "./theme-toggle";

describe("ThemeToggle", () => {
  beforeEach(() => {
    themeState.theme = "light";
    themeState.setTheme.mockClear();
  });

  // [Happy] light → 클릭 시 setTheme("dark")
  it("[Happy] theme=light에서 클릭 → setTheme('dark')", () => {
    themeState.theme = "light";
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole("button"));
    expect(themeState.setTheme).toHaveBeenCalledWith("dark");
  });

  // [Boundary] dark → 클릭 시 setTheme("light") (반대 분기)
  it("[Boundary] theme=dark에서 클릭 → setTheme('light')", () => {
    themeState.theme = "dark";
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole("button"));
    expect(themeState.setTheme).toHaveBeenCalledWith("light");
  });

  // 순수 토글 컴포넌트 — [Error] 자연 부재 (외부 IO 없음, useTheme 위임만).
});
