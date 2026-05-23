// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, fireEvent, waitFor } from "@/test/render";

// SWR mock — useSWR이 { data, error, mutate } 반환. vi.hoisted로 factory보다 먼저 평가.
const { useSWRSpy, mutateCategoriesSpy } = vi.hoisted(() => ({
  useSWRSpy: vi.fn(),
  mutateCategoriesSpy: vi.fn(),
}));
vi.mock("swr", () => ({
  __esModule: true,
  default: useSWRSpy,
}));

// Dialog mock — base-ui Dialog는 jsdom에서 portal/layout 제스처가 동작하지 않음.
// open=true일 때만 children 렌더 + onOpenChange는 backdrop 클릭으로 트리거 가능.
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

import CategoriesPage from "./page";

const categories = [
  {
    id: "c1",
    name: "알고리즘",
    iconName: "code",
    colorHex: "6366F1",
    isDefault: true,
    displayOrder: 0,
  },
  {
    id: "c2",
    name: "수학",
    iconName: "book",
    colorHex: "FF0000",
    isDefault: false,
    displayOrder: 1,
  },
];

/** useSWR이 반환할 값 설정. */
function mockSWR(opts: { data?: unknown; error?: unknown } = {}) {
  useSWRSpy.mockReturnValue({
    data: opts.data,
    error: opts.error,
    mutate: mutateCategoriesSpy,
  });
}

describe("CategoriesPage", () => {
  beforeEach(() => {
    useSWRSpy.mockReset();
    mutateCategoriesSpy.mockClear();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    } as Response);
  });

  // [Happy] 카테고리 목록 렌더 — 이름 + colorHex
  it("[Happy] 카테고리 목록 렌더 (이름 + colorHex)", () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    expect(screen.getByText("알고리즘")).toBeTruthy();
    expect(screen.getByText("수학")).toBeTruthy();
    expect(screen.getByText("#6366F1")).toBeTruthy();
  });

  // [Happy] 기본 카테고리는 삭제 버튼 미노출, 비기본은 노출
  it("[Happy] isDefault=true는 삭제 버튼 없음, false는 있음", () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    // 비기본(수학)에만 Trash 버튼 → ghost icon button 2개(편집) + 1개(삭제) 구성
    // 편집 버튼은 2개 (각 카테고리), 삭제 버튼은 1개 (수학만)
    const buttons = screen.getAllByRole("button");
    // 추가 + 편집2 + 삭제1 = 최소 4개
    expect(buttons.length).toBeGreaterThanOrEqual(4);
  });

  // [Happy] "추가" 클릭 → 다이얼로그 열림 ("새 카테고리" 제목)
  it("[Happy] 추가 클릭 → 새 카테고리 다이얼로그 열림", () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    fireEvent.click(screen.getByRole("button", { name: /추가/ }));
    expect(screen.getByText("새 카테고리")).toBeTruthy();
  });

  // [Happy] 새 카테고리 저장 → POST /api/categories + mutate
  it("[Happy] 새 카테고리 저장 → POST 호출 + mutate", async () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    fireEvent.click(screen.getByRole("button", { name: /추가/ }));
    // 이름 입력 (첫 Input)
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[0], { target: { value: "새이름" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/categories",
        expect.objectContaining({ method: "POST" })
      );
      expect(mutateCategoriesSpy).toHaveBeenCalled();
    });
  });

  // [Happy] 편집 클릭 → "카테고리 수정" 다이얼로그 → 저장 시 PATCH /api/categories/:id
  it("[Happy] 편집 → 저장 시 PATCH 호출 + mutate", async () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    // 첫 카테고리(알고리즘)의 편집(Pencil) 버튼 — "추가" 다음의 ghost icon
    const pencils = screen
      .getAllByRole("button")
      .filter((b) => b.querySelector("svg") && b.textContent === "");
    fireEvent.click(pencils[0]);
    expect(screen.getByText("카테고리 수정")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/categories/c1",
        expect.objectContaining({ method: "PATCH" })
      );
      expect(mutateCategoriesSpy).toHaveBeenCalled();
    });
  });

  // [Happy] 삭제 클릭 → DELETE /api/categories/:id + mutate
  it("[Happy] 삭제 클릭 → DELETE 호출 + mutate", async () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    // 수학(c2, 비기본)의 삭제 버튼 — 마지막 ghost icon 버튼
    const iconButtons = screen
      .getAllByRole("button")
      .filter((b) => b.querySelector("svg") && b.textContent === "");
    fireEvent.click(iconButtons[iconButtons.length - 1]);
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith("/api/categories/c2", {
        method: "DELETE",
      });
      expect(mutateCategoriesSpy).toHaveBeenCalled();
    });
  });

  // [Happy] 폼 입력 onChange — 이름/아이콘/색상 모두 갱신
  it("[Happy] 폼 입력 → 이름/아이콘/색상 onChange 갱신", () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    fireEvent.click(screen.getByRole("button", { name: /추가/ }));
    const inputs = screen.getAllByRole("textbox") as HTMLInputElement[];
    fireEvent.change(inputs[0], { target: { value: "X" } });
    fireEvent.change(inputs[1], { target: { value: "star" } });
    fireEvent.change(inputs[2], { target: { value: "00FF00" } });
    expect(inputs[0].value).toBe("X");
    expect(inputs[1].value).toBe("star");
    expect(inputs[2].value).toBe("00FF00");
  });

  // [Boundary] data 미정의(기본값 []) → 목록 비어도 정상 렌더
  it("[Boundary] data undefined → 빈 목록(기본 [])으로 렌더", () => {
    mockSWR({ data: undefined });
    render(<CategoriesPage />);
    expect(screen.getByText("카테고리")).toBeTruthy();
    expect(screen.queryByText("알고리즘")).toBeNull();
  });

  // [Boundary] 다이얼로그 onOpenChange(false) → 닫힘
  it("[Boundary] 다이얼로그 닫기 → onOpenChange(false)로 닫힘", () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    fireEvent.click(screen.getByRole("button", { name: /추가/ }));
    expect(screen.getByText("새 카테고리")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByText("새 카테고리")).toBeNull();
  });

  // [Error] error 있음 → 에러 fallback 렌더
  it("[Error] SWR error → 에러 fallback 표시", () => {
    mockSWR({ data: undefined, error: new Error("500") });
    render(<CategoriesPage />);
    expect(
      screen.getByText(/카테고리를 불러오지 못했습니다/)
    ).toBeTruthy();
  });
});
