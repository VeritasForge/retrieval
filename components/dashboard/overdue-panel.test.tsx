// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

// lib/utils mock — daysBetween/today 결정론화 (daysLate 계산 검증)
vi.mock("@/lib/utils", () => ({
  today: () => "2026-05-15",
  daysBetween: (from: string, to: string) => {
    // 단순 일수 차 계산 (테스트 결정론)
    const a = Date.parse(from + "T00:00:00Z");
    const b = Date.parse(to + "T00:00:00Z");
    return Math.round((b - a) / 86400000);
  },
}));

vi.mock("./collapsible-section", () => ({
  CollapsibleSection: ({
    title,
    count,
    children,
  }: {
    title: string;
    count: number;
    children: React.ReactNode;
  }) => (
    <section data-testid="section" data-title={title} data-count={count}>
      {children}
    </section>
  ),
}));
vi.mock("./task-card", () => ({
  TaskCard: ({
    title,
    mode,
    daysLate,
    categoryIcon,
  }: {
    title: string;
    mode: string;
    daysLate: number;
    categoryIcon: string;
  }) => (
    <div data-testid="task-card" data-mode={mode} data-late={daysLate} data-icon={categoryIcon}>
      {title}
    </div>
  ),
}));

import { OverduePanel } from "./overdue-panel";
import type { ComponentProps } from "react";

type Item = ComponentProps<typeof OverduePanel>["reviews"][number];

function makeItem(id: string, scheduledDate: string, iconName = "book"): Item {
  return {
    review: { id, scheduledDate },
    task: {
      id: `t-${id}`,
      categoryId: "c1",
      strategyId: "s1",
      studyDate: "2026-05-01",
      title: `task-${id}`,
      easinessFactor: 2.5,
      interval: 1,
      repetitions: 0,
    },
    category: { id: "c1", name: "수학", iconName, colorHex: "ff0000" },
    strategy: { id: "s1", name: "에빙하우스", type: "fixed" },
  };
}

describe("OverduePanel", () => {
  const handlers = { onContinue: vi.fn(), onReset: vi.fn(), onDelete: vi.fn() };

  // [Happy] overdue 모드 + daysLate 계산 (scheduledDate → today)
  it("[Happy] overdue 모드 TaskCard + daysLate=daysBetween(scheduled, today)", () => {
    render(<OverduePanel reviews={[makeItem("r1", "2026-05-10")]} {...handlers} />);
    const card = screen.getByTestId("task-card");
    expect(card.getAttribute("data-mode")).toBe("overdue");
    // 2026-05-10 → 2026-05-15 = 5일
    expect(card.getAttribute("data-late")).toBe("5");
    const section = screen.getByTestId("section");
    expect(section.getAttribute("data-count")).toBe("1");
    // CollapsibleSection title prop 검증 ("밀린 복습")
    expect(section.getAttribute("data-title")).toBe("밀린 복습");
  });

  // [Boundary] iconName falsy → "book" fallback
  it("[Boundary] iconName null이면 'book' fallback", () => {
    const item = makeItem("r1", "2026-05-12");
    (item.category as { iconName: string | null }).iconName = null;
    render(<OverduePanel reviews={[item]} {...handlers} />);
    expect(screen.getByTestId("task-card").getAttribute("data-icon")).toBe("book");
  });

  // [Boundary] 빈 배열 → null 렌더 (early return)
  it("[Boundary] reviews 비었으면 null 렌더", () => {
    const { container } = render(<OverduePanel reviews={[]} {...handlers} />);
    expect(container.firstChild).toBeNull();
  });

  // 순수 매핑 컴포넌트 — [Error] 자연 부재 (외부 IO 없음).
});
