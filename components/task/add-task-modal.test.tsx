// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createContext, useContext, type ReactNode } from "react";
import { render, screen, fireEvent } from "@/test/render";

// ui-store mock — addTaskModalOpen + closeAddTaskModal spy
const { storeState, clock } = vi.hoisted(() => ({
  storeState: {
    addTaskModalOpen: true,
    closeAddTaskModal: vi.fn(),
    lastCategoryId: null as string | null,
    lastStrategyId: null as string | null,
    rememberTaskChoice: vi.fn(),
  },
  // 테스트 도중 날짜가 넘어가는 상황을 만들 수 있게 값으로 둔다
  clock: { today: "2026-05-15" },
}));
vi.mock("@/stores/ui-store", () => ({
  useUiStore: () => storeState,
}));

// today()만 결정론화 — cn 등 나머지 export는 원본 유지 (UI 컴포넌트가 cn 사용)
vi.mock("@/lib/utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/utils")>();
  return { ...actual, today: () => clock.today };
});

// @/components/ui/select mock (base-ui Select은 jsdom에서 pointer/layout 제스처가
// 동작하지 않아 onValueChange를 신뢰성 있게 트리거할 수 없음).
// → 가벼운 mock으로 대체하되:
//   - SelectValue: children 함수를 현재 value로 호출 (modal의 표시 로직 분기 보존)
//   - SelectItem: 클릭 시 onValueChange(value) 호출 (modal의 onValueChange 분기 실행)
//   - role="combobox"/"option" 유지 → RTL 쿼리 동일
type SelectCtxValue = { value: string; onValueChange: (v: string) => void };

// @/components/ui/select mock (base-ui Select은 jsdom에서 pointer/layout 제스처가
// 동작하지 않아 onValueChange를 신뢰성 있게 트리거할 수 없음).
// → 가벼운 mock으로 대체하되:
//   - SelectValue: children 함수를 현재 value로 호출 (modal의 표시 로직 분기 보존)
//   - SelectItem: 클릭 시 onValueChange(value) 호출 (modal의 onValueChange 분기 실행)
//   - role="combobox"/"option" 유지 → RTL 쿼리 동일
vi.mock("@/components/ui/select", () => {
  // factory는 lazy 평가되므로 이 시점엔 top-level import(createContext)가 준비됨
  const Ctx = createContext<SelectCtxValue>({ value: "", onValueChange: () => {} });
  return {
    Select: ({
      value,
      onValueChange,
      children,
    }: {
      value: string;
      onValueChange: (v: string) => void;
      children: ReactNode;
    }) => <Ctx.Provider value={{ value, onValueChange }}>{children}</Ctx.Provider>,
    SelectTrigger: ({ children }: { children: ReactNode }) => {
      const { onValueChange } = useContext(Ctx);
      return (
        <div role="combobox" aria-controls="select-popup" aria-expanded={false}>
          {children}
          {/* base-ui는 deselect 시 onValueChange(null)을 줄 수 있음 → ?? "" 분기 커버용 */}
          <button type="button" data-clear onClick={() => onValueChange(null as unknown as string)} />
        </div>
      );
    },
    SelectValue: ({
      children,
      placeholder,
    }: {
      children?: ReactNode | ((v: string | null) => ReactNode);
      placeholder?: string;
    }) => {
      const { value } = useContext(Ctx);
      // base-ui와 동일하게 children 함수에 현재 value 전달
      return <span>{typeof children === "function" ? children(value || null) : placeholder}</span>;
    },
    SelectContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    SelectItem: ({ value, children }: { value: string; children: ReactNode }) => {
      const { onValueChange } = useContext(Ctx);
      return (
        <button type="button" role="option" aria-selected={false} onClick={() => onValueChange(value)}>
          {children}
        </button>
      );
    },
  };
});

import { AddTaskModal } from "./add-task-modal";

const categories = [
  { id: "c1", name: "알고리즘", iconName: "code", colorHex: "ff0000" },
  { id: "c2", name: "수학", iconName: "book", colorHex: "00ff00" },
];
const strategies = [
  { id: "s1", name: "에빙하우스 (표준)", type: "fixed", intervals: [1, 3, 7] },
  { id: "s2", name: "SM-2", type: "sm2", intervals: null },
];

describe("AddTaskModal", () => {
  beforeEach(() => {
    clock.today = "2026-05-15";
    storeState.addTaskModalOpen = true;
    storeState.closeAddTaskModal.mockClear();
    storeState.lastCategoryId = null;
    storeState.lastStrategyId = null;
    storeState.rememberTaskChoice.mockClear();
  });

  // [Happy] open=true → 다이얼로그 + 폼 필드 렌더 + 기본 카테고리/전략 표시
  it("[Happy] open 시 폼 렌더 + 기본 카테고리(알고리즘)/전략(에빙하우스) 표시", () => {
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={vi.fn()} />);
    expect(screen.getByText("새 학습 추가")).toBeTruthy();
    expect(screen.getByPlaceholderText("복습할 내용")).toBeTruthy();
    // SelectValue children 함수 — 기본값이 선택돼 라벨 텍스트 표시 (default useMemo 경로).
    // mock Select은 동일 라벨을 value 표시 + option 양쪽에 렌더하므로 getAllByText로 검증.
    expect(screen.getAllByText("알고리즘").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("에빙하우스 (표준)").length).toBeGreaterThanOrEqual(1);
  });

  // [Happy] 제목 입력 후 제출 → onAdd 호출 (기본 카테고리/전략 사용) + close + reset
  it("[Happy] 제목 입력 후 추가 → onAdd(기본값) + closeAddTaskModal", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), {
      target: { value: "  새 항목  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith({
      categoryId: "c1", // 알고리즘 기본
      strategyId: "s1", // 에빙하우스 기본
      studyDate: "2026-05-15",
      title: "새 항목", // trim 적용
    });
    expect(storeState.closeAddTaskModal).toHaveBeenCalled();
  });

  // [Boundary] 제목 공백만 → 제출 무시 (validation early return)
  it("[Boundary] 제목이 공백뿐이면 제출 무시 (onAdd 미호출)", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).not.toHaveBeenCalled();
  });

  // [Boundary] 취소 버튼 → closeAddTaskModal (onAdd 미호출)
  it("[Boundary] 취소 클릭 → closeAddTaskModal (onAdd 미호출)", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(storeState.closeAddTaskModal).toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();
  });

  // [Boundary] open=false → 다이얼로그 미렌더
  it("[Boundary] addTaskModalOpen=false → 폼 미렌더", () => {
    storeState.addTaskModalOpen = false;
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={vi.fn()} />);
    expect(screen.queryByText("새 학습 추가")).toBeNull();
  });

  // [Boundary] "알고리즘"/"에빙하우스 (표준)" 부재 → categories[0]/strategies[0] fallback
  it("[Boundary] 기본 이름 부재 시 첫 항목으로 fallback (default useMemo else)", () => {
    const noDefault = [{ id: "x1", name: "기타", iconName: "x", colorHex: "abcdef" }];
    const noDefaultStrat = [{ id: "y1", name: "커스텀", type: "fixed", intervals: null }];
    const onAdd = vi.fn();
    render(<AddTaskModal categories={noDefault} strategies={noDefaultStrat} onAdd={onAdd} />);
    // 첫 항목 라벨이 SelectValue에 표시 (value + option 양쪽 → getAllByText)
    expect(screen.getAllByText("기타").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("커스텀").length).toBeGreaterThanOrEqual(1);
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: "x1", strategyId: "y1", title: "t" })
    );
  });

  // [Error] categories/strategies 빈 배열 → 기본값 "" → 제출 시 early return (onAdd 미호출)
  it("[Error] categories/strategies 비어있으면 제출 무시 (effectiveId='')", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={[]} strategies={[]} onAdd={onAdd} />);
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).not.toHaveBeenCalled();
    // placeholder 텍스트가 SelectValue children 함수의 else 경로 (cat 미발견)
    expect(screen.getByText("카테고리 선택")).toBeTruthy();
    expect(screen.getByText("전략 선택")).toBeTruthy();
  });

  // [Boundary] 공부한 날 input 변경 → studyDate 상태 갱신 후 제출에 반영 (onChange 분기)
  it("[Boundary] 공부한 날 변경 → 제출 시 변경된 날짜 반영", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-06-01" } });
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ studyDate: "2026-06-01" }));
  });

  // [Boundary] 카테고리/전략 Select 변경 → onValueChange로 명시적 선택값 사용
  it("[Boundary] Select에서 다른 항목 선택 → 변경된 categoryId/strategyId 제출", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    // mock Select은 모든 option을 즉시 렌더 → 클릭 시 onValueChange(value) 실행
    fireEvent.click(screen.getByRole("option", { name: "수학" })); // c2
    fireEvent.click(screen.getByRole("option", { name: "SM-2" })); // s2

    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: "c2", strategyId: "s2" })
    );
  });


  // [Boundary] onValueChange(null) → "" fallback (?? 분기) → 그래도 default로 제출 성공
  // (early return 아님: categoryId state는 ""지만 effectiveCategoryId = "" || defaultCategoryId)
  it("[Boundary] Select deselect(null) → categoryId='' → defaultCategoryId fallback으로 제출 성공", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    // 카테고리 select의 clear 버튼 → onValueChange(null) → setCategoryId("")
    const clears = document.querySelectorAll("[data-clear]");
    fireEvent.click(clears[0]); // 카테고리 deselect → onValueChange(null) → categoryId=""
    fireEvent.click(clears[1]); // 전략 deselect → onValueChange(null) → strategyId=""
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    // categoryId/strategyId는 ""지만 effective* = "" || default* 로 채워진다 →
    // !effective* validation을 통과해 onAdd가 default id로 호출됨 (early return 아님).
    // ?? "" 분기(onValueChange(null))는 setCategoryId/setStrategyId 호출로 실행됨.
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: "c1", strategyId: "s1", title: "t" })
    );
  });

  // [Boundary] Dialog Escape → onOpenChange(false) → closeAddTaskModal (open 분기)
  //
  // jsdom 동작 확인(probe): base-ui Dialog는 jsdom에서도 전역 keydown 리스너로 Escape를
  // 받아 onOpenChange(false)를 실제로 호출한다 → closeAddTaskModal spy 호출됨(vacuous 아님).
  // 다만 open이 store(addTaskModalOpen)로 controlled이고 mock store는 갱신되지 않으므로,
  // Escape 직후 같은 렌더에서는 다이얼로그가 닫히지 않는다(제목 텍스트 잔존).
  // → 실제 닫힘은 store가 false로 바뀌어 re-render될 때 일어난다. 이 controlled-open
  //   계약을 fallback으로 검증한다(store=false → 제목 사라짐).
  it("[Boundary] Escape 키 → onOpenChange로 closeAddTaskModal 호출", () => {
    const { rerender } = render(
      <AddTaskModal categories={categories} strategies={strategies} onAdd={vi.fn()} />
    );
    expect(screen.getByText("새 학습 추가")).toBeTruthy();

    fireEvent.keyDown(document.body, { key: "Escape", code: "Escape" });
    expect(storeState.closeAddTaskModal).toHaveBeenCalled();

    // fallback: closeAddTaskModal이 store를 false로 만든다는 계약을 모사 → 실제 닫힘 확인
    storeState.addTaskModalOpen = false;
    rerender(<AddTaskModal categories={categories} strategies={strategies} onAdd={vi.fn()} />);
    expect(screen.queryByText("새 학습 추가")).toBeNull();
  });

  it("기억한 카테고리·전략이 있으면 미리 선택돼 그대로 제출된다", () => {
    storeState.lastCategoryId = "c2";
    storeState.lastStrategyId = "s2";
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ categoryId: "c2", strategyId: "s2" }));
  });

  it("추가하면 그때의 카테고리·전략을 기억한다", () => {
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={vi.fn()} />);
    fireEvent.click(screen.getByRole("option", { name: "수학" }));
    fireEvent.click(screen.getByRole("option", { name: "SM-2" }));
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(storeState.rememberTaskChoice).toHaveBeenCalledWith("c2", "s2");
  });

  it("기억한 값이 목록에 없으면 기본값을 쓴다", () => {
    storeState.lastCategoryId = "deleted-c";
    storeState.lastStrategyId = "deleted-s";
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ categoryId: "c1", strategyId: "s1" }));
  });

  it("취소로 닫으면 기억하지 않고 창 안의 선택도 버린다", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole("option", { name: "수학" }));
    fireEvent.click(screen.getByRole("option", { name: "SM-2" }));
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(storeState.rememberTaskChoice).not.toHaveBeenCalled();
    // 저장소 대역은 창을 닫지 않으므로 같은 화면에서 이어서 제출해 초기화 여부를 본다
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ categoryId: "c1", strategyId: "s1" }));
  });

  it("Escape로 닫아도 창 안의 선택을 버린다", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole("option", { name: "수학" }));
    fireEvent.keyDown(document.body, { key: "Escape", code: "Escape" });
    expect(storeState.rememberTaskChoice).not.toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ categoryId: "c1" }));
  });

  // 화면을 새로고침 없이 열어 둔 채 다음 날 추가하면, 공부한 날이 어제로 전송돼
  // 첫 복습이 추가한 당일로 잡혔다 (운영에서 발생).
  it("화면을 연 채 날짜가 바뀐 뒤 추가하면 공부한 날은 바뀐 오늘이다", () => {
    storeState.addTaskModalOpen = false;
    const onAdd = vi.fn();
    const { rerender } = render(
      <AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />
    );

    clock.today = "2026-05-16";
    storeState.addTaskModalOpen = true;
    rerender(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);

    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    expect(dateInput.value).toBe("2026-05-16");
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ studyDate: "2026-05-16" }));
  });

  it("날짜를 고른 뒤 취소로 닫으면 그 날짜를 버려, 다음 날 추가할 때 오늘이 들어간다", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-05-10" } });
    fireEvent.click(screen.getByRole("button", { name: "취소" }));

    clock.today = "2026-05-16";
    // 저장소 대역은 창을 닫지 않으므로 같은 화면에서 이어서 제출해 초기화 여부를 본다
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ studyDate: "2026-05-16" }));
  });

  it("추가한 뒤 창을 연 채 날짜가 바뀌면 다음 추가의 공부한 날은 바뀐 오늘이다", () => {
    const onAdd = vi.fn();
    render(<AddTaskModal categories={categories} strategies={strategies} onAdd={onAdd} />);
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "첫째" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenLastCalledWith(expect.objectContaining({ studyDate: "2026-05-15" }));

    clock.today = "2026-05-16";
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "둘째" } });
    fireEvent.click(screen.getByRole("button", { name: "추가하기" }));
    expect(onAdd).toHaveBeenLastCalledWith(expect.objectContaining({ studyDate: "2026-05-16" }));
  });
});
