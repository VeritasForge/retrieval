// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";

// zustand persist 미들웨어는 기본적으로 `window.localStorage`를 사용한다
// (createJSONStorage(() => window.localStorage)). node 환경엔 window가 없으므로,
// import보다 먼저(vi.hoisted) window.localStorage 인메모리 스텁을 설치해 persist
// 쓰기(→ partialize 호출)가 실제로 동작하도록 한다.
const { memStore } = vi.hoisted(() => {
  const memStore = new Map<string, string>();
  const stub = {
    getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
    setItem: (k: string, v: string) => void memStore.set(k, v),
    removeItem: (k: string) => void memStore.delete(k),
    clear: () => memStore.clear(),
    key: (i: number) => Array.from(memStore.keys())[i] ?? null,
    get length() {
      return memStore.size;
    },
  } as Storage;
  globalThis.localStorage = stub;
  // zustand persist 기본 storage는 window.localStorage를 참조 → window도 설치
  (globalThis as { window?: { localStorage: Storage } }).window = { localStorage: stub };
  return { memStore };
});

import { useUiStore } from "./ui-store";

// zustand store는 모듈 싱글톤 → 각 테스트 전에 초기 상태로 리셋.
const initialState = useUiStore.getState();

describe("useUiStore", () => {
  beforeEach(() => {
    memStore.clear();
    useUiStore.setState({
      sidebarCollapsed: false,
      addTaskModalOpen: false,
      editTaskTarget: null,
      collapsedSections: { today: false, completed: false, upcoming: false, overdue: false },
    });
  });

  // [Happy] 액션들이 노출되어 있고 초기값이 올바름
  it("[Happy] 초기 상태 + 액션 노출", () => {
    const s = useUiStore.getState();
    expect(s.sidebarCollapsed).toBe(false);
    expect(s.addTaskModalOpen).toBe(false);
    expect(s.editTaskTarget).toBeNull();
    expect(typeof s.toggleSidebar).toBe("function");
    expect(typeof initialState.toggleSection).toBe("function");
  });

  it("[Happy] toggleSidebar → sidebarCollapsed 반전", () => {
    useUiStore.getState().toggleSidebar();
    expect(useUiStore.getState().sidebarCollapsed).toBe(true);
    useUiStore.getState().toggleSidebar();
    expect(useUiStore.getState().sidebarCollapsed).toBe(false);
  });

  it("[Happy] openAddTaskModal / closeAddTaskModal", () => {
    useUiStore.getState().openAddTaskModal();
    expect(useUiStore.getState().addTaskModalOpen).toBe(true);
    useUiStore.getState().closeAddTaskModal();
    expect(useUiStore.getState().addTaskModalOpen).toBe(false);
  });

  it("[Happy] openEditTaskModal(target) → editTaskTarget 설정, close → null", () => {
    const target = {
      taskId: "t1",
      categoryId: "c1",
      strategyId: "s1",
      studyDate: "2026-05-10",
      title: "제목",
    };
    useUiStore.getState().openEditTaskModal(target);
    expect(useUiStore.getState().editTaskTarget).toEqual(target);
    useUiStore.getState().closeEditTaskModal();
    expect(useUiStore.getState().editTaskTarget).toBeNull();
  });

  // [Boundary] toggleSection — 한 섹션만 토글되고 나머지는 보존
  it("[Boundary] toggleSection은 해당 key만 반전, 나머지 보존", () => {
    useUiStore.getState().toggleSection("today");
    expect(useUiStore.getState().collapsedSections).toEqual({
      today: true,
      completed: false,
      upcoming: false,
      overdue: false,
    });

    useUiStore.getState().toggleSection("overdue");
    expect(useUiStore.getState().collapsedSections).toEqual({
      today: true,
      completed: false,
      upcoming: false,
      overdue: true,
    });

    // 다시 today 토글 → false로 복귀 (idempotent 반전)
    useUiStore.getState().toggleSection("today");
    expect(useUiStore.getState().collapsedSections.today).toBe(false);
  });

  // [Boundary] persist partialize — collapsedSections만 저장 (sidebarCollapsed 등은 제외)
  it("[Boundary] persist는 partialize로 collapsedSections만 직렬화", () => {
    useUiStore.getState().toggleSidebar(); // sidebarCollapsed=true (persist 대상 아님)
    useUiStore.getState().toggleSection("upcoming"); // collapsedSections 변경 → persist write

    const raw = memStore.get("retrieval-ui");
    expect(raw).toBeDefined();
    const persisted = JSON.parse(raw!);
    // partialize 결과: collapsedSections만 state에 포함
    expect(persisted.state).toHaveProperty("collapsedSections");
    expect(persisted.state.collapsedSections.upcoming).toBe(true);
    expect(persisted.state).not.toHaveProperty("sidebarCollapsed");
  });

  // [Error] 예외 케이스 자연 부재 (CLAUDE.md 예외 조항):
  // 모든 액션은 외부 호출/IO가 없는 순수 in-memory 상태 변형이고, toggleSection의
  // key는 SectionKey 유니언 타입으로 컴파일 타임에 invalid 값이 차단되어 런타임
  // 에러 경로가 존재하지 않는다. persist 직렬화도 실패 시 zustand가 내부에서
  // 흡수하므로 store 액션 레벨에서 잡는 예외 타입이 없다.
});

describe("useUiStore 직전 선택 기억", () => {
  beforeEach(() => {
    memStore.clear();
    useUiStore.setState({ lastCategoryId: null, lastStrategyId: null });
  });

  // beforeEach가 null로 되돌리므로, import 시점에 잡아 둔 초기 상태로 확인한다.
  it("초기값은 둘 다 null", () => {
    expect(initialState.lastCategoryId).toBeNull();
    expect(initialState.lastStrategyId).toBeNull();
  });

  it("rememberTaskChoice는 카테고리와 전략을 함께 기록하고 브라우저 저장소에 남긴다", () => {
    useUiStore.getState().rememberTaskChoice("c2", "s2");
    expect(useUiStore.getState().lastCategoryId).toBe("c2");
    expect(useUiStore.getState().lastStrategyId).toBe("s2");
    const persisted = JSON.parse(memStore.get("retrieval-ui")!);
    expect(persisted.state.lastCategoryId).toBe("c2");
    expect(persisted.state.lastStrategyId).toBe("s2");
    expect(persisted.state).not.toHaveProperty("addTaskModalOpen");
  });

  it("새 항목이 없는 예전 저장 데이터를 읽으면 기억값은 null이고 접힘 상태는 복원된다", async () => {
    memStore.set(
      "retrieval-ui",
      JSON.stringify({
        state: { collapsedSections: { today: true, completed: false, upcoming: false, overdue: false } },
        version: 0,
      })
    );
    await useUiStore.persist.rehydrate();
    expect(useUiStore.getState().lastCategoryId).toBeNull();
    expect(useUiStore.getState().lastStrategyId).toBeNull();
    expect(useUiStore.getState().collapsedSections.today).toBe(true);
  });
});
