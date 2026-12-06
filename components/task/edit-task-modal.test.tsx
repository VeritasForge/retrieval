// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createContext, useContext, type ReactNode } from "react";
import { render, screen, fireEvent } from "@/test/render";

// ui-store mock — editTaskTarget(열림 조건) + closeEditTaskModal spy
type EditTarget = {
  taskId: string;
  categoryId: string;
  strategyId: string;
  studyDate: string;
  title: string;
} | null;

const { storeState } = vi.hoisted(() => ({
  storeState: { editTaskTarget: null as EditTarget, closeEditTaskModal: vi.fn() },
}));
vi.mock("@/stores/ui-store", () => ({
  useUiStore: () => storeState,
}));

type SelectCtxValue = { value: string; onValueChange: (v: string) => void };

// @/components/ui/select mock — base-ui Select의 jsdom 제스처 한계 회피.
// SelectValue children 함수 호출 + SelectItem 클릭 → onValueChange, clear 버튼 → null.
vi.mock("@/components/ui/select", () => {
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

import { EditTaskModal } from "./edit-task-modal";

const categories = [
  { id: "c1", name: "알고리즘", iconName: "code", colorHex: "ff0000" },
  { id: "c2", name: "수학", iconName: "book", colorHex: "00ff00" },
];
const strategies = [
  { id: "s1", name: "에빙하우스", type: "fixed", intervals: [1, 3] },
  { id: "s2", name: "SM-2", type: "sm2", intervals: null },
];

const target = {
  taskId: "t1",
  categoryId: "c1",
  strategyId: "s1",
  studyDate: "2026-05-10",
  title: "기존 제목",
};

describe("EditTaskModal", () => {
  beforeEach(() => {
    storeState.editTaskTarget = { ...target };
    storeState.closeEditTaskModal.mockClear();
  });

  // [Happy] editTaskTarget 있으면 기존 값 채워 렌더
  it("[Happy] target 있을 때 기존 값으로 폼 prefill + 다이얼로그 렌더", () => {
    render(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={vi.fn()} onDelete={vi.fn()} />
    );
    expect(screen.getByText("학습 수정")).toBeTruthy();
    expect((screen.getByPlaceholderText("복습할 내용") as HTMLInputElement).value).toBe("기존 제목");
    // SelectValue children 함수 → 기존 categoryId/strategyId 라벨 표시
    expect(screen.getAllByText("알고리즘").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("에빙하우스").length).toBeGreaterThanOrEqual(1);
  });

  // [Happy] 열린 채로 편집 대상이 바뀌면 새 대상의 값으로 다시 채운다
  it("[Happy] 편집 대상이 바뀌면 입력값을 새 대상의 값으로 바꾼다", () => {
    const props = { categories, strategies, onEdit: vi.fn(), onDelete: vi.fn() };
    const { rerender } = render(<EditTaskModal {...props} />);
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "고치던 중" } });

    storeState.editTaskTarget = { ...target, taskId: "t2", title: "다른 항목", studyDate: "2026-05-11" };
    rerender(<EditTaskModal {...props} />);

    expect((screen.getByPlaceholderText("복습할 내용") as HTMLInputElement).value).toBe("다른 항목");
  });

  // [Edge] 닫히는 동안(대상이 null) 입력값을 비우지 않는다
  it("[Edge] 편집 대상이 null이 되어도 입력값 상태는 유지되어 다음 대상에서 새 값으로 채워진다", () => {
    const props = { categories, strategies, onEdit: vi.fn(), onDelete: vi.fn() };
    const { rerender } = render(<EditTaskModal {...props} />);

    storeState.editTaskTarget = null;
    rerender(<EditTaskModal {...props} />);
    storeState.editTaskTarget = { ...target, title: "다시 연 항목" };
    rerender(<EditTaskModal {...props} />);

    expect((screen.getByPlaceholderText("복습할 내용") as HTMLInputElement).value).toBe("다시 연 항목");
  });

  // [Happy] 값 수정 후 저장 → onEdit(taskId, data) + close
  it("[Happy] 제목 수정 후 저장 → onEdit(taskId, trimmed data) + close", () => {
    const onEdit = vi.fn();
    render(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={onEdit} onDelete={vi.fn()} />
    );
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "  수정됨  " } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onEdit).toHaveBeenCalledWith("t1", {
      categoryId: "c1",
      strategyId: "s1",
      studyDate: "2026-05-10",
      title: "수정됨",
    });
    expect(storeState.closeEditTaskModal).toHaveBeenCalled();
  });

  // [Happy] 삭제 버튼 → onDelete(taskId) + close
  it("[Happy] 삭제 클릭 → onDelete(taskId) + close", () => {
    const onDelete = vi.fn();
    render(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={vi.fn()} onDelete={onDelete} />
    );
    fireEvent.click(screen.getByRole("button", { name: /삭제/ }));
    expect(onDelete).toHaveBeenCalledWith("t1");
    expect(storeState.closeEditTaskModal).toHaveBeenCalled();
  });

  // [Happy] Select 변경 → onValueChange로 categoryId/strategyId 갱신 후 저장
  it("[Happy] 카테고리/전략 변경 후 저장 → 변경된 값 반영", () => {
    const onEdit = vi.fn();
    render(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={onEdit} onDelete={vi.fn()} />
    );
    fireEvent.click(screen.getByRole("option", { name: "수학" })); // c2
    fireEvent.click(screen.getByRole("option", { name: "SM-2" })); // s2
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onEdit).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ categoryId: "c2", strategyId: "s2" })
    );
  });

  // [Boundary] 제목 공백만 → 저장 무시 (validation early return)
  it("[Boundary] 제목 공백만이면 저장 무시 (onEdit 미호출)", () => {
    const onEdit = vi.fn();
    render(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={onEdit} onDelete={vi.fn()} />
    );
    fireEvent.change(screen.getByPlaceholderText("복습할 내용"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onEdit).not.toHaveBeenCalled();
  });

  // [Boundary] Select deselect(null) → categoryId="" → 저장 무시 (?? "" 분기 + validation)
  it("[Boundary] 카테고리 deselect(null) → categoryId='' → 저장 무시", () => {
    const onEdit = vi.fn();
    render(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={onEdit} onDelete={vi.fn()} />
    );
    const clears = document.querySelectorAll("[data-clear]");
    fireEvent.click(clears[0]); // 카테고리 → null → ""
    fireEvent.click(clears[1]); // 전략 → null → ""
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onEdit).not.toHaveBeenCalled();
  });

  // [Boundary] 취소 버튼 → close (onEdit 미호출)
  it("[Boundary] 취소 클릭 → close (onEdit 미호출)", () => {
    const onEdit = vi.fn();
    render(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={onEdit} onDelete={vi.fn()} />
    );
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(storeState.closeEditTaskModal).toHaveBeenCalled();
    expect(onEdit).not.toHaveBeenCalled();
  });

  // [Boundary] 공부한 날 변경 → 저장 시 반영
  it("[Boundary] 공부한 날 변경 → 저장 시 변경된 날짜 반영", () => {
    const onEdit = vi.fn();
    render(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={onEdit} onDelete={vi.fn()} />
    );
    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-06-15" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onEdit).toHaveBeenCalledWith("t1", expect.objectContaining({ studyDate: "2026-06-15" }));
  });

  // [Boundary] Dialog Escape → onOpenChange(false) → closeEditTaskModal (open 분기)
  //
  // jsdom 동작 확인(probe): base-ui Dialog는 jsdom에서도 전역 keydown 리스너로 Escape를
  // 받아 onOpenChange(false)를 실제로 호출한다 → closeEditTaskModal spy 호출됨(vacuous 아님).
  // 다만 open이 store(editTaskTarget !== null)로 controlled이고 mock store는 갱신되지
  // 않으므로, Escape 직후 같은 렌더에서는 다이얼로그가 닫히지 않는다(제목 텍스트 잔존).
  // → 실제 닫힘은 editTaskTarget이 null이 되어 re-render될 때 일어난다. 이 controlled-open
  //   계약을 fallback으로 검증한다(target=null → 제목 사라짐).
  it("[Boundary] Escape 키 → onOpenChange로 closeEditTaskModal 호출", () => {
    const { rerender } = render(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={vi.fn()} onDelete={vi.fn()} />
    );
    expect(screen.getByText("학습 수정")).toBeTruthy();

    fireEvent.keyDown(document.body, { key: "Escape", code: "Escape" });
    expect(storeState.closeEditTaskModal).toHaveBeenCalled();

    // fallback: closeEditTaskModal이 editTaskTarget을 null로 만든다는 계약을 모사 → 실제 닫힘 확인
    storeState.editTaskTarget = null;
    rerender(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={vi.fn()} onDelete={vi.fn()} />
    );
    expect(screen.queryByText("학습 수정")).toBeNull();
  });

  // [Error/Boundary] editTaskTarget=null → 다이얼로그 닫힘 (open=false)
  it("[Boundary] editTaskTarget=null → 다이얼로그 미렌더", () => {
    storeState.editTaskTarget = null;
    render(
      <EditTaskModal categories={categories} strategies={strategies} onEdit={vi.fn()} onDelete={vi.fn()} />
    );
    expect(screen.queryByText("학습 수정")).toBeNull();
  });

  // [Error] target=null 상태에서 submit/delete 핸들러 호출 시 early return (방어 코드)
  // 실제로는 target=null이면 다이얼로그가 안 열려 버튼이 없으므로,
  // handleSubmit/handleDelete의 !editTaskTarget 가드는 도달 불가에 가까움.
  // → null→값 전이 후 다시 null이 되는 레이스 방어용. 직접 호출 경로가 없어 자연 부재.
});
