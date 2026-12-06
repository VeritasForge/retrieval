// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@/test/render";
import { CATEGORY_COLORS, CategoryColorPicker } from "./color-picker";

const EXPECTED = [
  ["EF4444", "빨강"], ["F97316", "주황"], ["F59E0B", "호박"], ["84CC16", "연두"],
  ["10B981", "초록"], ["14B8A6", "청록"], ["0EA5E9", "하늘"], ["3B82F6", "파랑"],
  ["6366F1", "남색"], ["8B5CF6", "보라"], ["EC4899", "분홍"], ["F43F5E", "장미"],
];

describe("CategoryColorPicker", () => {
  it("견본은 12개이고 순서와 값이 설계와 같다", () => {
    expect(CATEGORY_COLORS.map((c) => [c.hex, c.name])).toEqual(EXPECTED);
  });

  it("견본 12개를 '색상' 묶음 안의 색 이름이 붙은 선택지로 그린다", () => {
    render(<CategoryColorPicker value="6366F1" onChange={vi.fn()} />);
    const group = screen.getByRole("radiogroup", { name: "색상" });
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(12);
    for (const [, name] of EXPECTED) {
      const button = screen.getByRole("radio", { name });
      expect(button.getAttribute("type")).toBe("button");
    }
  });

  it("현재 색의 견본만 선택 표시가 된다", () => {
    render(<CategoryColorPicker value="6366F1" onChange={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "남색" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "빨강" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByTestId("custom-color").hasAttribute("data-selected")).toBe(false);
  });

  it("소문자로 저장된 색도 같은 견본으로 본다", () => {
    render(<CategoryColorPicker value="ef4444" onChange={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "빨강" }).getAttribute("aria-checked")).toBe("true");
  });

  it("견본을 누르면 그 색을 알린다", () => {
    const onChange = vi.fn();
    render(<CategoryColorPicker value="6366F1" onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: "초록" }));
    expect(onChange).toHaveBeenCalledWith("10B981");
  });

  it("견본에 없는 색이면 견본은 모두 선택 해제, '다른 색 고르기'에 그 색을 칠한다", () => {
    render(<CategoryColorPicker value="FF0000" onChange={vi.fn()} />);
    for (const [, name] of EXPECTED) {
      expect(screen.getByRole("radio", { name }).getAttribute("aria-checked")).toBe("false");
    }
    const custom = screen.getByTestId("custom-color");
    expect(custom.hasAttribute("data-selected")).toBe(true);
    expect(screen.getByTestId("custom-color-dot").style.backgroundColor).toBe("rgb(255, 0, 0)");
  });

  it("색 선택기에는 현재 색을 '#' 붙인 소문자로 넘긴다", () => {
    render(<CategoryColorPicker value="FF0000" onChange={vi.fn()} />);
    const input = screen.getByLabelText("다른 색 고르기") as HTMLInputElement;
    expect(input.type).toBe("color");
    expect(input.value).toBe("#ff0000");
  });

  it("색 선택기에서 고른 색은 '#'를 떼고 대문자로 알린다", () => {
    const onChange = vi.fn();
    render(<CategoryColorPicker value="6366F1" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("다른 색 고르기"), { target: { value: "#00ff00" } });
    expect(onChange).toHaveBeenCalledWith("00FF00");
  });

  it("Tab으로는 선택된 견본 하나에만 멈춘다", () => {
    render(<CategoryColorPicker value="6366F1" onChange={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "남색" }).tabIndex).toBe(0);
    expect(screen.getByRole("radio", { name: "빨강" }).tabIndex).toBe(-1);
  });

  it("견본에 없는 색이면 Tab은 첫 견본에 멈춘다", () => {
    render(<CategoryColorPicker value="FF0000" onChange={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "빨강" }).tabIndex).toBe(0);
    expect(screen.getByRole("radio", { name: "남색" }).tabIndex).toBe(-1);
  });

  it.each([["ArrowRight"], ["ArrowDown"]])("%s 키는 다음 견본으로 옮겨 가며 고른다", (key) => {
    const onChange = vi.fn();
    render(<CategoryColorPicker value="6366F1" onChange={onChange} />);
    const indigo = screen.getByRole("radio", { name: "남색" });
    indigo.focus();
    fireEvent.keyDown(indigo, { key });
    expect(onChange).toHaveBeenCalledWith("8B5CF6");
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "보라" }));
  });

  it.each([["ArrowLeft"], ["ArrowUp"]])("%s 키는 첫 견본에서 마지막 견본으로 넘어간다", (key) => {
    const onChange = vi.fn();
    render(<CategoryColorPicker value="EF4444" onChange={onChange} />);
    const red = screen.getByRole("radio", { name: "빨강" });
    red.focus();
    fireEvent.keyDown(red, { key });
    expect(onChange).toHaveBeenCalledWith("F43F5E");
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "장미" }));
  });

  it("마지막 견본에서 오른쪽 키는 첫 견본으로 넘어간다", () => {
    const onChange = vi.fn();
    render(<CategoryColorPicker value="F43F5E" onChange={onChange} />);
    const rose = screen.getByRole("radio", { name: "장미" });
    rose.focus();
    fireEvent.keyDown(rose, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("EF4444");
  });

  it("방향키가 아닌 키는 색을 바꾸지 않는다", () => {
    const onChange = vi.fn();
    render(<CategoryColorPicker value="6366F1" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole("radio", { name: "남색" }), { key: "a" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("견본에 없는 색이면 '다른 색 고르기'가 현재 선택된 색이라고 알린다", () => {
    render(<CategoryColorPicker value="FF0000" onChange={vi.fn()} />);
    const input = screen.getByLabelText("다른 색 고르기");
    const id = input.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    expect(document.getElementById(id!)?.textContent).toBe("현재 선택된 색");
  });

  it("견본 색이면 '다른 색 고르기'에 선택 안내가 없다", () => {
    render(<CategoryColorPicker value="6366F1" onChange={vi.fn()} />);
    expect(screen.getByLabelText("다른 색 고르기").hasAttribute("aria-describedby")).toBe(false);
    expect(screen.queryByText("현재 선택된 색")).toBeNull();
  });
});
