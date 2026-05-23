// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@/test/render";

// ui-store mock — collapsed 상태 + toggleSection spy를 hoisted holder로 제어.
const { storeState } = vi.hoisted(() => ({
  storeState: {
    collapsedSections: { today: false, completed: false, upcoming: false, overdue: false } as Record<string, boolean>,
    toggleSection: vi.fn(),
  },
}));

vi.mock("@/stores/ui-store", () => ({
  useUiStore: <T,>(selector: (s: typeof storeState) => T): T => selector(storeState),
}));

import { CollapsibleSection } from "./collapsible-section";

describe("CollapsibleSection", () => {
  beforeEach(() => {
    storeState.collapsedSections = { today: false, completed: false, upcoming: false, overdue: false };
    storeState.toggleSection.mockClear();
  });

  // [Happy] 펼친 상태 — 제목 + count + children 렌더, ChevronDown
  it("[Happy] collapsed=false — 제목/count/children 모두 렌더", () => {
    render(
      <CollapsibleSection title="오늘" count={3} sectionKey="today">
        <div data-testid="child">내용</div>
      </CollapsibleSection>
    );
    expect(screen.getByText("오늘 (3)")).toBeTruthy();
    expect(screen.getByTestId("child")).toBeTruthy();
  });

  // [Happy] 헤더 클릭 → toggleSection(sectionKey) 호출
  it("[Happy] 헤더 버튼 클릭 시 toggleSection을 sectionKey로 호출", () => {
    render(
      <CollapsibleSection title="완료" count={1} sectionKey="completed">
        <div>x</div>
      </CollapsibleSection>
    );
    fireEvent.click(screen.getByRole("button"));
    expect(storeState.toggleSection).toHaveBeenCalledWith("completed");
  });

  // [Boundary] collapsed=true → children 숨김
  it("[Boundary] collapsed=true — children 미렌더 (제목은 유지)", () => {
    storeState.collapsedSections.upcoming = true;
    render(
      <CollapsibleSection title="예정" count={2} sectionKey="upcoming">
        <div data-testid="child">내용</div>
      </CollapsibleSection>
    );
    expect(screen.getByText("예정 (2)")).toBeTruthy();
    expect(screen.queryByTestId("child")).toBeNull();
  });

  // [Boundary] count=0 — "(0)" 렌더
  it("[Boundary] count=0 — 제목에 (0) 표시", () => {
    render(
      <CollapsibleSection title="밀린" count={0} sectionKey="overdue">
        <div>x</div>
      </CollapsibleSection>
    );
    expect(screen.getByText("밀린 (0)")).toBeTruthy();
  });

  // 순수 프레젠테이션 + store 위임 — [Error] 자연 부재 (외부 IO 없음).
});
