// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

// lib/utils의 today/formatDate만 override — 고정 날짜로 결정론적 렌더 검증.
// whole-module mock은 cn 등 다른 export를 드롭해 fragile하므로(다른 UI가 cn 의존),
// importOriginal 스프레드로 나머지 export는 원본 보존.
vi.mock("@/lib/utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/utils")>();
  return { ...actual, today: () => "2026-05-15", formatDate: (d: string) => `포맷:${d}` };
});

import { DashboardHeader } from "./dashboard-header";

// 순수 프레젠테이션 — 외부 호출/IO 없음 (lib 유틸만 사용, 위 mock으로 결정론화).
// [Error] 카테고리 자연 부재.
describe("DashboardHeader", () => {
  // [Happy] 정적 타이틀 + 포맷된 오늘 날짜 렌더
  it("[Happy] Garden 타이틀 + formatDate(today()) 결과 렌더", () => {
    render(<DashboardHeader />);
    expect(screen.getByRole("heading", { name: "Garden" })).toBeTruthy();
    expect(screen.getByText("▸ session // garden")).toBeTruthy();
    // formatDate(today()) → "포맷:2026-05-15"
    expect(screen.getByText("포맷:2026-05-15")).toBeTruthy();
  });
});
