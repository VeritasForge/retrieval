// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@/test/render";

// lib/sm2 previewSm2 mock — hover 시 표시되는 다음 복습 일수를 결정론화.
vi.mock("@/lib/sm2", () => ({
  previewSm2: () => ({ 0: 1, 1: 1, 2: 6, 3: 15 }),
}));

import { DifficultyRating } from "./difficulty-rating";

describe("DifficultyRating", () => {
  const baseProps = {
    easinessFactor: 2.5,
    interval: 1,
    repetitions: 2,
  };

  // [Happy] 4개 등급 버튼 + 취소 버튼 렌더
  it("[Happy] 4개 난이도 버튼 + 취소 버튼 렌더", () => {
    render(<DifficultyRating {...baseProps} onSelect={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText("이 복습은 어땠나요?")).toBeTruthy();
    expect(screen.getByText("까먹음")).toBeTruthy();
    expect(screen.getByText("어려움")).toBeTruthy();
    expect(screen.getByText("괜찮음")).toBeTruthy();
    expect(screen.getByText("쉬움")).toBeTruthy();
    expect(screen.getByRole("button", { name: "취소" })).toBeTruthy();
  });

  // [Happy] 등급 클릭 → onSelect(value)
  it("[Happy] '괜찮음' 클릭 → onSelect(2)", () => {
    const onSelect = vi.fn();
    render(<DifficultyRating {...baseProps} onSelect={onSelect} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByText("괜찮음").closest("button")!);
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  // [Happy] 취소 클릭 → onCancel
  it("[Happy] 취소 클릭 → onCancel", () => {
    const onCancel = vi.fn();
    render(<DifficultyRating {...baseProps} onSelect={vi.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(onCancel).toHaveBeenCalled();
  });

  // [Boundary] hover 전 → preview 미표시 (hovered === null)
  it("[Boundary] hover 전에는 다음 복습 미리보기 미표시", () => {
    render(<DifficultyRating {...baseProps} onSelect={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByText(/다음 복습:/)).toBeNull();
  });

  // [Boundary] hover → preview 표시, leave → 다시 숨김
  it("[Boundary] 등급 hover 시 다음 복습 일수 표시, leave 시 숨김", () => {
    render(<DifficultyRating {...baseProps} onSelect={vi.fn()} onCancel={vi.fn()} />);
    const easyBtn = screen.getByText("쉬움").closest("button")!;
    fireEvent.mouseEnter(easyBtn);
    // preview[3] = 15
    expect(screen.getByText("다음 복습: 15일 후")).toBeTruthy();
    fireEvent.mouseLeave(easyBtn);
    expect(screen.queryByText(/다음 복습:/)).toBeNull();
  });

  // 순수 UI 컴포넌트 — [Error] 자연 부재 (외부 IO 없음, 콜백 위임만).
});
