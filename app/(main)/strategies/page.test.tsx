// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, fireEvent, waitFor } from "@/test/render";

// SWR mock
const { useSWRSpy, mutateStrategiesSpy } = vi.hoisted(() => ({
  useSWRSpy: vi.fn(),
  mutateStrategiesSpy: vi.fn(),
}));
vi.mock("swr", () => ({
  __esModule: true,
  default: useSWRSpy,
}));

// Dialog mock (base-ui — jsdom 미동작)
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    open,
    onOpenChange,
    children,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    children: ReactNode;
  }) =>
    open ? (
      <div role="dialog">
        <button data-close onClick={() => onOpenChange(false)} aria-label="닫기" />
        {children}
      </div>
    ) : null,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}));

import StrategiesPage from "./page";

const strategies = [
  {
    id: "s1",
    name: "에빙하우스",
    type: "fixed" as const,
    intervals: [1, 3, 7],
    isDefault: true,
  },
  {
    id: "s2",
    name: "SM-2",
    type: "sm2" as const,
    intervals: null,
    isDefault: true,
  },
  {
    id: "s3",
    name: "커스텀",
    type: "fixed" as const,
    intervals: [2, 5],
    isDefault: false,
  },
];

function mockSWR(opts: { data?: unknown; error?: unknown } = {}) {
  useSWRSpy.mockReturnValue({
    data: opts.data,
    error: opts.error,
    mutate: mutateStrategiesSpy,
  });
}

describe("StrategiesPage", () => {
  beforeEach(() => {
    useSWRSpy.mockReset();
    mutateStrategiesSpy.mockClear();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    } as Response);
  });

  // [Happy] 전략 목록 렌더 — fixed는 간격 표시, sm2는 자동 설명, 기본 Badge
  it("[Happy] fixed 간격 / sm2 설명 / 기본 Badge 렌더", () => {
    mockSWR({ data: strategies });
    render(<StrategiesPage />);
    expect(screen.getByText("에빙하우스")).toBeTruthy();
    // fixed: intervals join " → " + "일"
    expect(screen.getByText("1 → 3 → 7일")).toBeTruthy();
    // sm2: 자동 설명
    expect(screen.getByText(/난이도 기반 자동 간격 조절/)).toBeTruthy();
    // 기본 Badge 2개 (s1, s2)
    expect(screen.getAllByText("기본").length).toBe(2);
  });

  // [Happy] sm2 전략은 편집 버튼 없음, fixed는 있음
  it("[Happy] sm2는 편집 버튼 없음, fixed는 있음", () => {
    mockSWR({ data: strategies });
    render(<StrategiesPage />);
    const iconButtons = screen
      .getAllByRole("button")
      .filter((b) => b.querySelector("svg") && b.textContent === "");
    // s1(fixed,default): 편집만. s2(sm2,default): 없음. s3(fixed,!default): 편집+삭제
    // → 편집 2 + 삭제 1 = 3개
    expect(iconButtons.length).toBe(3);
  });

  // [Happy] 추가 → 새 전략 다이얼로그 → 저장 시 POST + intervals 파싱
  it("[Happy] 새 전략 저장 → POST + intervals 파싱 + mutate", async () => {
    mockSWR({ data: strategies });
    render(<StrategiesPage />);
    fireEvent.click(screen.getByRole("button", { name: /추가/ }));
    const inputs = screen.getAllByRole("textbox") as HTMLInputElement[];
    fireEvent.change(inputs[0], { target: { value: "신규" } });
    fireEvent.change(inputs[1], { target: { value: "1, 3, abc, -5, 10" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/strategies",
        expect.objectContaining({
          method: "POST",
          // intervals: NaN/음수 제거 → [1,3,10]
          body: JSON.stringify({ name: "신규", intervals: [1, 3, 10] }),
        })
      );
      expect(mutateStrategiesSpy).toHaveBeenCalled();
    });
  });

  // [Happy] 편집 → PATCH /api/strategies/:id (intervals join 프리필)
  it("[Happy] 편집 저장 → PATCH 호출 + mutate", async () => {
    mockSWR({ data: strategies });
    render(<StrategiesPage />);
    const iconButtons = screen
      .getAllByRole("button")
      .filter((b) => b.querySelector("svg") && b.textContent === "");
    // 첫 번째 편집 버튼(s1 에빙하우스)
    fireEvent.click(iconButtons[0]);
    expect(screen.getByText("전략 수정")).toBeTruthy();
    // intervals 프리필 확인 (s1: [1,3,7] → "1, 3, 7")
    const intervalInput = (screen.getAllByRole("textbox") as HTMLInputElement[])[1];
    expect(intervalInput.value).toBe("1, 3, 7");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/strategies/s1",
        expect.objectContaining({ method: "PATCH" })
      );
      expect(mutateStrategiesSpy).toHaveBeenCalled();
    });
  });

  // [Happy] 삭제 → DELETE /api/strategies/:id + mutate
  it("[Happy] 삭제 → DELETE 호출 + mutate", async () => {
    mockSWR({ data: strategies });
    render(<StrategiesPage />);
    const iconButtons = screen
      .getAllByRole("button")
      .filter((b) => b.querySelector("svg") && b.textContent === "");
    // 마지막 버튼 = s3(커스텀)의 삭제
    fireEvent.click(iconButtons[iconButtons.length - 1]);
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith("/api/strategies/s3", {
        method: "DELETE",
      });
      expect(mutateStrategiesSpy).toHaveBeenCalled();
    });
  });

  // [Boundary] openEdit에서 intervals=null → "" 프리필 (?? 분기)
  it("[Boundary] intervals=null 전략은 편집 불가(sm2) — fixed null은 빈 프리필", () => {
    const withNullFixed = [
      {
        id: "sx",
        name: "널간격",
        type: "fixed" as const,
        intervals: null,
        isDefault: false,
      },
    ];
    mockSWR({ data: withNullFixed });
    render(<StrategiesPage />);
    const iconButtons = screen
      .getAllByRole("button")
      .filter((b) => b.querySelector("svg") && b.textContent === "");
    // fixed + !default → 편집 + 삭제. 첫 번째 = 편집
    fireEvent.click(iconButtons[0]);
    const intervalInput = (screen.getAllByRole("textbox") as HTMLInputElement[])[1];
    expect(intervalInput.value).toBe(""); // intervals?.join ?? "" → ""
  });

  // [Boundary] data undefined → 빈 목록 기본값
  it("[Boundary] data undefined → 빈 목록 렌더", () => {
    mockSWR({ data: undefined });
    render(<StrategiesPage />);
    expect(screen.getByText("전략")).toBeTruthy();
    expect(screen.queryByText("에빙하우스")).toBeNull();
  });

  // [Boundary] 다이얼로그 닫기
  it("[Boundary] 다이얼로그 닫기 → onOpenChange(false)", () => {
    mockSWR({ data: strategies });
    render(<StrategiesPage />);
    fireEvent.click(screen.getByRole("button", { name: /추가/ }));
    expect(screen.getByText("새 전략")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByText("새 전략")).toBeNull();
  });

  // [Boundary] 폼 입력 onChange — 이름/간격 갱신
  it("[Boundary] 폼 이름/간격 onChange 갱신", () => {
    mockSWR({ data: strategies });
    render(<StrategiesPage />);
    fireEvent.click(screen.getByRole("button", { name: /추가/ }));
    const inputs = screen.getAllByRole("textbox") as HTMLInputElement[];
    fireEvent.change(inputs[0], { target: { value: "이름A" } });
    fireEvent.change(inputs[1], { target: { value: "9, 18" } });
    expect(inputs[0].value).toBe("이름A");
    expect(inputs[1].value).toBe("9, 18");
  });

  // [Error] SWR error → 에러 fallback
  it("[Error] SWR error → 에러 fallback 표시", () => {
    mockSWR({ data: undefined, error: new Error("500") });
    render(<StrategiesPage />);
    expect(screen.getByText(/전략을 불러오지 못했습니다/)).toBeTruthy();
  });
});
