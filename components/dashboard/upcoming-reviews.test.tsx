// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

// lib/utils mock — today/daysBetween 결정론화 (그룹핑·정렬·라벨 분기 검증)
vi.mock("@/lib/utils", () => ({
  today: () => "2026-05-15",
  daysBetween: (from: string, to: string) => {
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
  TaskCard: ({ title, mode }: { title: string; mode: string }) => (
    <div data-testid="task-card" data-mode={mode}>
      {title}
    </div>
  ),
}));

import { UpcomingReviews } from "./upcoming-reviews";
import type { ComponentProps } from "react";

type Item = ComponentProps<typeof UpcomingReviews>["reviews"][number];

function makeItem(id: string, scheduledDate: string): Item {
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
    category: { id: "c1", name: "수학", iconName: "book", colorHex: "ff0000" },
    strategy: { id: "s1", name: "에빙하우스", type: "fixed" },
  };
}

describe("UpcomingReviews", () => {
  // [Happy] 여러 날짜로 그룹핑 + "내일"/"N일 후" 라벨 + 오름차순 정렬
  it("[Happy] scheduledDate별 그룹핑 + '내일'/'N일 후' 라벨 + 정렬", () => {
    render(
      <UpcomingReviews
        reviews={[
          makeItem("r1", "2026-05-18"), // +3일
          makeItem("r2", "2026-05-16"), // +1일 → "내일"
          makeItem("r3", "2026-05-18"), // +3일 (같은 그룹)
        ]}
        onDelete={vi.fn()}
      />
    );
    // 그룹 라벨
    expect(screen.getByText("내일")).toBeTruthy();
    expect(screen.getByText("3일 후")).toBeTruthy();
    // 전체 카드 3개
    expect(screen.getAllByTestId("task-card")).toHaveLength(3);
    expect(screen.getByTestId("section").getAttribute("data-count")).toBe("3");
    // 정렬: "내일"(+1)이 "3일 후"(+3)보다 먼저
    const labels = screen.getAllByText(/내일|3일 후/);
    expect(labels[0].textContent).toBe("내일");
    expect(labels[1].textContent).toBe("3일 후");
  });

  // [Boundary] 단일 그룹 (days !== 1) → "N일 후" only
  it("[Boundary] days!==1 단일 그룹 — 'N일 후' 라벨", () => {
    render(<UpcomingReviews reviews={[makeItem("r1", "2026-05-20")]} onDelete={vi.fn()} />);
    expect(screen.getByText("5일 후")).toBeTruthy();
    expect(screen.queryByText("내일")).toBeNull();
  });

  // [Boundary] days===0 (scheduledDate === today) → '0일 후' 라벨 ('내일' 아님)
  // days===1만 "내일"이고, 0은 `${days}일 후` 분기 → "0일 후".
  it("[Boundary] days===0 (scheduledDate=today) — '0일 후' 라벨 ('내일' 아님)", () => {
    render(<UpcomingReviews reviews={[makeItem("r1", "2026-05-15")]} onDelete={vi.fn()} />);
    expect(screen.getByText("0일 후")).toBeTruthy();
    expect(screen.queryByText("내일")).toBeNull();
  });

  // [Boundary] 빈 배열 → null 렌더 (early return)
  it("[Boundary] reviews 비었으면 null 렌더", () => {
    const { container } = render(<UpcomingReviews reviews={[]} onDelete={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  // 순수 그룹핑 컴포넌트 — [Error] 자연 부재 (외부 IO 없음).
});
