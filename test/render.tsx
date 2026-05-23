// @vitest-environment jsdom
/**
 * 공통 RTL 테스트 헬퍼 (Phase 3 UI 컴포넌트).
 *
 * rule of three: 2개 이상의 컴포넌트가 동일하게 의존하는 provider/store mock 패턴을
 * 여기에 추출한다.
 *  - ui-store (zustand): collapsible-section, sidebar, add/edit modal 등
 *  - next/navigation (usePathname/useRouter): mobile-nav, sidebar, contribution-graph 등
 *
 * 각 테스트 파일은 자신이 필요한 헬퍼만 import 해서 vi.mock factory에 전달한다.
 * (vi.mock은 호이스팅되므로, 테스트 파일에서 vi.mock("...", () => ...) 안에서 호출.)
 */
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// RTL은 jsdom 환경에서 테스트마다 DOM이 누적되지 않도록 cleanup 한다.
// (이 모듈을 import 하는 모든 테스트 파일에 자동 적용)
afterEach(() => {
  cleanup();
});

export * from "@testing-library/react";

/* ──────────────────────────────────────────────────────────
 * ui-store (zustand) mock factory
 *  - useUiStore(selector?) 형태와 useUiStore() 전체 구조분해 형태 둘 다 지원.
 *  - CollapsibleSection: useUiStore((s) => s.collapsedSections[key]) + (s) => s.toggleSection
 *  - Sidebar: const { sidebarCollapsed, toggleSidebar } = useUiStore()
 *  - AddTaskModal: const { addTaskModalOpen, closeAddTaskModal } = useUiStore()
 *  - EditTaskModal: const { editTaskTarget, closeEditTaskModal } = useUiStore()
 * ────────────────────────────────────────────────────────── */

export type EditTaskTarget = {
  taskId: string;
  categoryId: string;
  strategyId: string;
  studyDate: string;
  title: string;
} | null;

export type UiStoreState = {
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  addTaskModalOpen: boolean;
  openAddTaskModal: () => void;
  closeAddTaskModal: () => void;
  editTaskTarget: EditTaskTarget;
  openEditTaskModal: (t: NonNullable<EditTaskTarget>) => void;
  closeEditTaskModal: () => void;
  collapsedSections: Record<"today" | "completed" | "upcoming" | "overdue", boolean>;
  toggleSection: (key: string) => void;
};

/**
 * 부분 override를 받아 완전한 ui-store state를 만든다.
 * 모든 액션은 vi.fn 대신 noop default (테스트에서 override해 spy 주입).
 */
export function makeUiStoreState(overrides: Partial<UiStoreState> = {}): UiStoreState {
  return {
    sidebarCollapsed: false,
    toggleSidebar: () => {},
    addTaskModalOpen: false,
    openAddTaskModal: () => {},
    closeAddTaskModal: () => {},
    editTaskTarget: null,
    openEditTaskModal: () => {},
    closeEditTaskModal: () => {},
    collapsedSections: { today: false, completed: false, upcoming: false, overdue: false },
    toggleSection: () => {},
    ...overrides,
  };
}

/**
 * useUiStore mock 구현. selector를 받으면 적용, 없으면 전체 state 반환.
 * 사용 예 (테스트 파일 안에서):
 *   const state = makeUiStoreState({ ... });
 *   vi.mock("@/stores/ui-store", () => ({ useUiStore: makeUseUiStore(() => state) }));
 */
export function makeUseUiStore(getState: () => UiStoreState) {
  return <T,>(selector?: (s: UiStoreState) => T): T | UiStoreState => {
    const s = getState();
    return selector ? selector(s) : s;
  };
}
