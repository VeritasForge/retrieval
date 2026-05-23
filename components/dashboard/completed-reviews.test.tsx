// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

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
  TaskCard: ({ title, mode, categoryIcon }: { title: string; mode: string; categoryIcon: string }) => (
    <div data-testid="task-card" data-mode={mode} data-icon={categoryIcon}>
      {title}
    </div>
  ),
}));

import { CompletedReviews } from "./completed-reviews";
import type { ComponentProps } from "react";

type Item = ComponentProps<typeof CompletedReviews>["reviews"][number];

function makeItem(id: string, title: string, iconName: string): Item {
  return {
    review: { id },
    task: {
      id: `t-${id}`,
      categoryId: "c1",
      strategyId: "s1",
      studyDate: "2026-05-10",
      title,
      easinessFactor: 2.5,
      interval: 1,
      repetitions: 0,
    },
    category: { id: "c1", name: "수학", iconName, colorHex: "ff0000" },
    strategy: { id: "s1", name: "에빙하우스", type: "fixed" },
  };
}

describe("CompletedReviews", () => {
  // [Happy] 항목들 → completed 모드 TaskCard
  it("[Happy] 완료 항목을 completed 모드 TaskCard로 렌더", () => {
    render(
      <CompletedReviews
        reviews={[makeItem("r1", "A", "book"), makeItem("r2", "B", "code")]}
        onDelete={vi.fn()}
      />
    );
    const cards = screen.getAllByTestId("task-card");
    expect(cards).toHaveLength(2);
    expect(cards[0].getAttribute("data-mode")).toBe("completed");
    const section = screen.getByTestId("section");
    expect(section.getAttribute("data-count")).toBe("2");
    // CollapsibleSection title prop 검증 ("완료")
    expect(section.getAttribute("data-title")).toBe("완료");
  });

  // [Boundary] iconName 빈 문자열/falsy → "book" fallback (?? 분기)
  it("[Boundary] iconName falsy면 'book' fallback", () => {
    const item = makeItem("r1", "A", "");
    // iconName을 null로 강제해 nullish fallback 분기 유발
    (item.category as { iconName: string | null }).iconName = null;
    render(<CompletedReviews reviews={[item]} onDelete={vi.fn()} />);
    expect(screen.getByTestId("task-card").getAttribute("data-icon")).toBe("book");
  });

  // [Boundary] 빈 배열 → null 렌더 (early return, section 없음)
  it("[Boundary] reviews 비었으면 null 렌더 (section 미표시)", () => {
    const { container } = render(<CompletedReviews reviews={[]} onDelete={vi.fn()} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId("section")).toBeNull();
  });

  // 순수 매핑 컴포넌트 — [Error] 자연 부재 (외부 IO 없음).
});
