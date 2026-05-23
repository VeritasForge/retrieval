// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createContext, useContext, type ReactNode } from "react";
import { render, screen, fireEvent } from "@/test/render";

// @wrksz/themes/client useTheme mock — theme/setTheme 제어
const { setThemeSpy, themeHolder } = vi.hoisted(() => ({
  setThemeSpy: vi.fn(),
  themeHolder: { value: "system" as string },
}));
vi.mock("@wrksz/themes/client", () => ({
  useTheme: () => ({ theme: themeHolder.value, setTheme: setThemeSpy }),
}));

// @/components/ui/select mock — base-ui Select는 jsdom에서 pointer/layout 제스처가
// 동작하지 않아 onValueChange를 신뢰성 있게 트리거할 수 없음.
// add-task-modal.test.tsx와 동일 패턴:
//   - SelectValue: children 함수를 현재 value로 호출 (여기선 children 없음 → placeholder)
//   - SelectItem: 클릭 시 onValueChange(value) 호출
//   - SelectTrigger: data-clear 버튼으로 onValueChange(null) → "v &&" falsy 분기 커버
type SelectCtxValue = { value: string; onValueChange: (v: string) => void };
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
          {/* base-ui deselect → onValueChange(null) → "v &&" falsy 분기 */}
          <button type="button" data-clear onClick={() => onValueChange(null as unknown as string)} />
        </div>
      );
    },
    SelectValue: ({
      children,
    }: {
      children?: ReactNode | ((v: string | null) => ReactNode);
    }) => {
      const { value } = useContext(Ctx);
      return <span data-testid="select-value">{typeof children === "function" ? children(value || null) : value}</span>;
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

import { ThemeSelector } from "./theme-selector";

describe("ThemeSelector", () => {
  beforeEach(() => {
    setThemeSpy.mockClear();
    themeHolder.value = "system";
  });

  // [Happy] 옵션 3개(라이트/다크/시스템) 렌더 + 현재 theme value 전파
  // 주의: select-value textContent는 mock이 raw value(useTheme의 theme)를 그대로 반영한 것.
  // 실제 base-ui Select.Value는 SelectItem의 label("시스템")을 표시하지만,
  // 표시 라벨 fidelity는 mock 범위 밖(jsdom에서 base-ui pointer/layout 미동작).
  // 따라서 이 테스트는 "useTheme의 theme이 Select value prop으로 전파된다"는
  // 값 전파 계약(value propagation contract)을 검증한다.
  it("[Happy] 옵션 렌더 + theme(system)이 Select value로 전파", () => {
    render(<ThemeSelector />);
    expect(screen.getByRole("option", { name: "라이트" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "다크" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "시스템" })).toBeTruthy();
    // useTheme.theme="system" → Select value="system"으로 전파됨(mock이 value 노출).
    expect(screen.getByTestId("select-value").textContent).toBe("system");
  });

  // [Happy] 옵션 선택 → onValueChange(value) → setTheme(value) (truthy 분기)
  it("[Happy] 다크 선택 → setTheme('dark') 호출", () => {
    render(<ThemeSelector />);
    fireEvent.click(screen.getByRole("option", { name: "다크" }));
    expect(setThemeSpy).toHaveBeenCalledWith("dark");
  });

  it("[Happy] 라이트 선택 → setTheme('light') 호출", () => {
    render(<ThemeSelector />);
    fireEvent.click(screen.getByRole("option", { name: "라이트" }));
    expect(setThemeSpy).toHaveBeenCalledWith("light");
  });

  // [Boundary] onValueChange(null) → "v &&" falsy → setTheme 미호출
  it("[Boundary] deselect(null) → v falsy → setTheme 미호출", () => {
    render(<ThemeSelector />);
    const clear = document.querySelector("[data-clear]") as HTMLButtonElement;
    fireEvent.click(clear);
    expect(setThemeSpy).not.toHaveBeenCalled();
  });

  // [Boundary] theme이 다른 값(light)일 때도 value 전파 (라벨 fidelity 아님 — mock 범위 밖)
  it("[Boundary] theme=light → Select value=light로 전파", () => {
    themeHolder.value = "light";
    render(<ThemeSelector />);
    // useTheme.theme="light" → Select value="light"로 전파됨(라벨 "라이트"는 mock 범위 밖).
    expect(screen.getByTestId("select-value").textContent).toBe("light");
  });

  // [Error] 예외 케이스 자연 부재 사유:
  // useTheme 훅 값을 Select로 위임하는 출력 컴포넌트 — 자체 try-catch/IO/예외 정책 없음.
});
