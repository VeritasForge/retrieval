// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

// CollapsibleSection / TaskCard mock — TodayReviews의 매핑·빈 상태 분기만 검증.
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
  TaskCard: ({ title, mode }: { title: string; mode: string }) => (
    <div data-testid="task-card" data-mode={mode}>
      {title}
    </div>
  ),
}));

import { TodayReviews } from "./today-reviews";
import type { ComponentProps } from "react";

type Item = ComponentProps<typeof TodayReviews>["reviews"][number];

function makeItem(id: string, title: string): Item {
  return {
    review: { id, reviewOrder: 1, status: "pending" },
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
    category: { id: "c1", name: "수학", iconName: "book", colorHex: "ff0000" },
    strategy: { id: "s1", name: "에빙하우스", type: "fixed" },
  };
}

describe("TodayReviews", () => {
  // [Happy] 다수 항목 → TaskCard 매핑 (mode=today)
  it("[Happy] 항목들을 today 모드 TaskCard로 렌더 + count 전달", () => {
    render(
      <TodayReviews
        reviews={[makeItem("r1", "알고리즘"), makeItem("r2", "자료구조")]}
        onComplete={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    const cards = screen.getAllByTestId("task-card");
    expect(cards).toHaveLength(2);
    expect(cards[0].getAttribute("data-mode")).toBe("today");
    expect(screen.getByText("알고리즘")).toBeTruthy();
    const section = screen.getByTestId("section");
    expect(section.getAttribute("data-count")).toBe("2");
    // CollapsibleSection title prop 검증 ("오늘 복습할 것")
    expect(section.getAttribute("data-title")).toBe("오늘 복습할 것");
  });

  // [Boundary] 빈 배열 → 빈 상태 메시지 + TaskCard 없음
  it("[Boundary] reviews 비었으면 빈 상태 메시지 렌더 (TaskCard 없음)", () => {
    render(<TodayReviews reviews={[]} onComplete={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText("오늘 복습할 항목이 없습니다")).toBeTruthy();
    expect(screen.queryByTestId("task-card")).toBeNull();
    expect(screen.getByTestId("section").getAttribute("data-count")).toBe("0");
  });

  // [Boundary] 단일 항목 → 빈 상태 메시지 없음
  it("[Boundary] 단일 항목 — 빈 상태 메시지 미표시", () => {
    render(
      <TodayReviews reviews={[makeItem("r1", "단일")]} onComplete={vi.fn()} onDelete={vi.fn()} />
    );
    expect(screen.getAllByTestId("task-card")).toHaveLength(1);
    expect(screen.queryByText("오늘 복습할 항목이 없습니다")).toBeNull();
  });

  // 순수 매핑 컴포넌트 — [Error] 자연 부재 (외부 IO 없음).
});
