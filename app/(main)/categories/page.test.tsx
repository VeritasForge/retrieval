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
const { toastErrorSpy } = vi.hoisted(() => ({ toastErrorSpy: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: toastErrorSpy } }));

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
import { SAVE_FAILED_MESSAGE } from "@/lib/dashboard-mutations";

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

  // [Happy] 카테고리 목록 렌더 — 이름만. 색은 점으로만 보이고 hex 글자는 없다.
  it("[Happy] 카테고리 목록 렌더 (이름만, hex 글자 없음)", () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    expect(screen.getByText("알고리즘")).toBeTruthy();
    expect(screen.getByText("수학")).toBeTruthy();
    expect(screen.queryByText("#6366F1")).toBeNull();
  });

  // [Happy] 기본 카테고리는 삭제 버튼 미노출, 비기본은 노출
  // page.tsx L101 편집(Pencil)은 항상, L104 `{!cat.isDefault && ...Trash2}` 삭제는 비기본만.
  // 약한 ">= 4" 대신 정확 카운트 + 음성 assertion으로 guard 회귀 차단:
  //   c1(default): 편집만, c2(!default): 편집+삭제 → ghost icon 3개 (편집2 + 삭제1).
  //   guard가 제거되면 삭제 2개가 되어 icon 버튼이 4개로 늘어 이 테스트가 실패함.
  it("[Happy] isDefault=true는 삭제 버튼 없음, false는 있음", () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    const iconButtons = screen
      .getAllByRole("button")
      .filter((b) => b.querySelector("svg") && b.textContent === "");
    // 편집2(c1,c2) + 삭제1(c2만) = 3개. guard 제거 시 4개가 되어 실패.
    expect(iconButtons.length).toBe(3);
    // 삭제 버튼(Trash2 onClick=handleDelete)을 클릭하면 c2만 DELETE 호출.
    // 삭제 버튼은 마지막 icon 버튼(c2 행의 두 번째 ghost icon).
    fireEvent.click(iconButtons[iconButtons.length - 1]);
    expect(global.fetch).toHaveBeenCalledWith("/api/categories/c2", {
      method: "DELETE",
    });
    // 음성 assertion: 기본 카테고리(c1)의 삭제는 존재하지 않음 → 어떤 호출도 c1 DELETE 아님.
    expect(global.fetch).not.toHaveBeenCalledWith("/api/categories/c1", {
      method: "DELETE",
    });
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
      // handleSave가 보내는 form shape 검증 (page.tsx L40 openCreate 기본값 + name 수정).
      // openCreate: { name:"", iconName:"menu_book", colorHex:"6366F1" } → name만 "새이름"으로.
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/categories",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            name: "새이름",
            iconName: "menu_book",
            colorHex: "6366F1",
          }),
        })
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
      // openEdit(c1)이 form을 c1 값으로 프리필 → 수정 없이 저장하면 그대로 PATCH body.
      // c1: { name:"알고리즘", iconName:"code", colorHex:"6366F1" }.
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/categories/c1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            name: "알고리즘",
            iconName: "code",
            colorHex: "6366F1",
          }),
        })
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
    expect(inputs[0].value).toBe("X");
    expect(inputs[1].value).toBe("star");
    expect(inputs).toHaveLength(2); // hex 글자 입력칸이 없어졌다
    fireEvent.click(screen.getByRole("button", { name: "초록" }));
    expect(screen.getByRole("button", { name: "초록" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("[Happy] 견본을 고르고 저장 → 그 색으로 POST", async () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    fireEvent.click(screen.getByRole("button", { name: /추가/ }));
    fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "새이름" } });
    fireEvent.click(screen.getByRole("button", { name: "초록" }));
    // 견본을 누른 것만으로는 요청이 나가지 않고 창도 닫히지 않는다.
    expect(global.fetch).not.toHaveBeenCalled();
    expect(screen.getByText("새 카테고리")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/categories",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ name: "새이름", iconName: "menu_book", colorHex: "10B981" }),
        })
      )
    );
  });

  it("[Happy] 색 선택기에서 고르고 저장 → '#' 없는 대문자로 POST", async () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    fireEvent.click(screen.getByRole("button", { name: /추가/ }));
    fireEvent.change(screen.getByLabelText("다른 색 고르기"), { target: { value: "#00ff00" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/categories",
        expect.objectContaining({
          body: JSON.stringify({ name: "", iconName: "menu_book", colorHex: "00FF00" }),
        })
      )
    );
  });

  it("[Boundary] 견본에 없는 색의 카테고리를 그대로 저장 → 색이 바뀌지 않는다", async () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    const pencils = screen
      .getAllByRole("button")
      .filter((b) => b.querySelector("svg") && b.textContent === "");
    fireEvent.click(pencils[1]); // c2(수학, FF0000)의 편집 버튼
    expect(screen.getByTestId("custom-color").hasAttribute("data-selected")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/categories/c2",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ name: "수학", iconName: "book", colorHex: "FF0000" }),
        })
      )
    );
  });

  it("[Boundary] 직접 고른 색 상태에서 견본을 누르면 견본만 선택된다", () => {
    mockSWR({ data: categories });
    render(<CategoriesPage />);
    const pencils = screen
      .getAllByRole("button")
      .filter((b) => b.querySelector("svg") && b.textContent === "");
    fireEvent.click(pencils[1]); // c2(수학, FF0000)의 편집 버튼
    fireEvent.click(screen.getByRole("button", { name: "초록" }));
    expect(screen.getByTestId("custom-color").hasAttribute("data-selected")).toBe(false);
    expect(screen.getByRole("button", { name: "초록" }).getAttribute("aria-pressed")).toBe("true");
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

  // 삭제는 서버 응답을 기다리지 않고 목록에서 먼저 뺀다. 실패하면 되돌리고 안내한다.
  describe("삭제: 먼저 반영 후 저장", () => {
    function clickDeleteOnC2() {
      toastErrorSpy.mockClear();
      mockSWR({ data: categories });
      render(<CategoriesPage />);
      const iconButtons = screen
        .getAllByRole("button")
        .filter((b) => b.querySelector("svg") && b.textContent === "");
      fireEvent.click(iconButtons[iconButtons.length - 1]);
    }

    it("요청 전에 삭제 대상이 빠진 목록으로 먼저 바꾼다", async () => {
      clickDeleteOnC2();
      await waitFor(() => expect(global.fetch).toHaveBeenCalled());

      expect(mutateCategoriesSpy.mock.calls[0]).toEqual([[categories[0]], { revalidate: false }]);
      expect(mutateCategoriesSpy.mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(global.fetch).mock.invocationCallOrder[0]
      );
      await waitFor(() => expect(mutateCategoriesSpy).toHaveBeenLastCalledWith());
      expect(toastErrorSpy).not.toHaveBeenCalled();
    });

    it("응답이 실패 상태(409)면 원래 목록으로 되돌리고 안내한다", async () => {
      global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 409 } as Response);
      clickDeleteOnC2();

      await waitFor(() => expect(toastErrorSpy).toHaveBeenCalledWith(SAVE_FAILED_MESSAGE));
      expect(mutateCategoriesSpy).toHaveBeenCalledWith(categories, { revalidate: false });
      await waitFor(() => expect(mutateCategoriesSpy).toHaveBeenLastCalledWith());
    });

    // 서버에 닿지 못했는데 다시 받으면 그것도 실패해 화면 전체가 "불러오지 못했습니다"로 바뀐다.
    it("요청이 서버에 닿지 못하면(오프라인) 되돌리고 안내하되 다시 받지는 않는다", async () => {
      global.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      clickDeleteOnC2();

      await waitFor(() => expect(toastErrorSpy).toHaveBeenCalledWith(SAVE_FAILED_MESSAGE));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mutateCategoriesSpy.mock.calls).toEqual([
        [[categories[0]], { revalidate: false }],
        [categories, { revalidate: false }],
      ]);
    });
  });
});
