// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@/test/render";

// next/navigation useRouter mock — push spy로 tile click 네비게이션 검증
const { pushSpy } = vi.hoisted(() => ({ pushSpy: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushSpy }),
}));

import { ContributionGraph } from "./contribution-graph";
import type { HeatmapDay } from "@/lib/heatmap-grid";

const todayISO = "2026-05-15";

const data: HeatmapDay[] = [
  {
    date: "2026-05-10",
    count: 5,
    byCategory: [
      { name: "수학", color: "#ff0000", count: 3 },
      { name: "영어", color: "#00ff00", count: 2 },
    ],
  },
  { date: "2026-05-11", count: 0, byCategory: [] },
];

describe("ContributionGraph", () => {
  beforeEach(() => {
    pushSpy.mockClear();
  });

  // [Happy] 총 건수 + 활동 타일 렌더
  it("[Happy] totalCount 합산 + 데이터 타일 aria-label 렌더", () => {
    render(
      <ContributionGraph data={data} availableYears={[2026]} todayISO={todayISO} />
    );
    // 헤더 + 총 건수 (5 + 0 = 5건)
    expect(screen.getByText("5건")).toBeTruthy();
    // count>0 타일은 aria-label "날짜: N건"
    expect(screen.getByLabelText("2026-05-10: 5건")).toBeTruthy();
    expect(screen.getByLabelText("2026-05-11: 0건")).toBeTruthy();
    // 범례
    expect(screen.getByText("Less")).toBeTruthy();
    expect(screen.getByText("More")).toBeTruthy();
  });

  // [Happy] 활동 있는 타일 클릭 → router.push (/history?date=...)
  it("[Happy] count>0 타일 클릭 시 /history 로 네비게이트", () => {
    render(
      <ContributionGraph data={data} availableYears={[2026]} todayISO={todayISO} />
    );
    fireEvent.click(screen.getByLabelText("2026-05-10: 5건"));
    expect(pushSpy).toHaveBeenCalledWith("/history?date=2026-05-10");
  });

  // [Boundary] count=0 타일 클릭 → push 호출 안 함 (early return)
  it("[Boundary] count=0 타일 클릭은 무시 (early return)", () => {
    render(
      <ContributionGraph data={data} availableYears={[2026]} todayISO={todayISO} />
    );
    fireEvent.click(screen.getByLabelText("2026-05-11: 0건"));
    expect(pushSpy).not.toHaveBeenCalled();
  });

  // [Happy] hover → 툴팁 렌더 + 카테고리 breakdown
  it("[Happy] count>0 타일 hover 시 툴팁 + 카테고리 breakdown 표시", () => {
    render(
      <ContributionGraph data={data} availableYears={[2026]} todayISO={todayISO} />
    );
    const tile = screen.getByLabelText("2026-05-10: 5건");
    // getBoundingClientRect mock (jsdom은 0 반환 → containerRect는 있으니 통과)
    fireEvent.mouseEnter(tile);
    expect(screen.getByRole("tooltip")).toBeTruthy();
    // 날짜 포맷 "2026년 5월 10일"
    expect(screen.getByText("2026년 5월 10일")).toBeTruthy();
    expect(screen.getByText("총 5건")).toBeTruthy();
    // breakdown: 0건 제외 + count 내림차순 → 수학(3), 영어(2)
    expect(screen.getByText(/수학 3건/)).toBeTruthy();
    expect(screen.getByText(/영어 2건/)).toBeTruthy();
    // mouseLeave → 툴팁 제거
    fireEvent.mouseLeave(tile);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  // [Boundary] availableYears.length>1 → 연도 select 렌더 + onChange
  it("[Boundary] 연도 2개 이상이면 select 렌더 + 변경 시 그리드 갱신", () => {
    render(
      <ContributionGraph
        data={data}
        availableYears={[2025, 2026]}
        initialYear={2026}
        todayISO={todayISO}
      />
    );
    const select = screen.getByLabelText("연도 선택") as HTMLSelectElement;
    expect(select).toBeTruthy();
    expect(select.value).toBe("2026");
    // 과거 연도로 변경 → 전체 연도 범위 그리드 (에러 없이 갱신)
    fireEvent.change(select, { target: { value: "2025" } });
    expect((screen.getByLabelText("연도 선택") as HTMLSelectElement).value).toBe("2025");
  });

  // [Boundary] availableYears.length<=1 → select 미렌더
  it("[Boundary] 연도 1개면 select 미렌더", () => {
    render(
      <ContributionGraph data={data} availableYears={[2026]} todayISO={todayISO} />
    );
    expect(screen.queryByLabelText("연도 선택")).toBeNull();
  });

  // [Boundary] 빈 데이터 → 총 0건, count>0 타일 없음
  it("[Boundary] 빈 데이터 → 0건 + 모든 타일 0건", () => {
    render(
      <ContributionGraph data={[]} availableYears={[2026]} todayISO={todayISO} />
    );
    expect(screen.getByText("0건")).toBeTruthy();
  });

  // [Boundary] initialYear 미지정 → todayISO 연도로 fallback
  it("[Boundary] initialYear 없으면 todayISO 연도 사용", () => {
    render(
      <ContributionGraph
        data={data}
        availableYears={[2025, 2026]}
        todayISO={todayISO}
      />
    );
    expect((screen.getByLabelText("연도 선택") as HTMLSelectElement).value).toBe("2026");
  });

  // [Boundary] containerRect가 없으면 hover 시 early return (툴팁 미표시)
  // jsdom은 기본적으로 DOMRect를 반환하므로 prototype을 임시 override해 undefined 강제.
  it("[Boundary] getBoundingClientRect가 undefined면 hover 무시 (containerRect 가드)", () => {
    const orig = Element.prototype.getBoundingClientRect;
    // @ts-expect-error — 의도적으로 undefined 반환해 !containerRect 분기 유발
    Element.prototype.getBoundingClientRect = () => undefined;
    try {
      render(
        <ContributionGraph data={data} availableYears={[2026]} todayISO={todayISO} />
      );
      fireEvent.mouseEnter(screen.getByLabelText("2026-05-10: 5건"));
      // containerRect undefined → setHover 호출 안 됨 → 툴팁 없음
      expect(screen.queryByRole("tooltip")).toBeNull();
    } finally {
      Element.prototype.getBoundingClientRect = orig;
    }
  });

  // [Regression] 0건 칸이 카드 배경(bg-muted와 같은 색)에 묻히지 않아야 한다
  it("[Regression] 0건 칸과 범례 첫 칸은 bg-foreground/10 을 쓴다", () => {
    render(
      <ContributionGraph data={data} availableYears={[2026]} todayISO={todayISO} />
    );
    const emptyTile = screen.getByLabelText("2026-05-11: 0건");
    expect(emptyTile.className).toContain("bg-foreground/10");
    expect(emptyTile.className).not.toContain("bg-muted");

    const legendFirst = screen.getByText("Less").nextElementSibling as HTMLElement;
    expect(legendFirst.className).toContain("bg-foreground/10");
  });

  it("눌러도 아무 일이 없는 0건 칸은 화살표 커서, 기록이 있는 칸은 손가락 커서다", () => {
    render(
      <ContributionGraph data={data} availableYears={[2026]} todayISO={todayISO} />
    );
    const emptyTile = screen.getByLabelText("2026-05-11: 0건");
    expect(emptyTile.className).toContain("cursor-default");
    expect(emptyTile.className).not.toContain("cursor-pointer");

    const filledTile = screen.getByLabelText("2026-05-10: 5건");
    expect(filledTile.className).toContain("cursor-pointer");
    expect(filledTile.className).not.toContain("cursor-default");
  });

  // 외부 호출은 router.push 뿐 (위에서 검증). [Error] 별도 자연 부재.
});
