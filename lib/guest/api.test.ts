// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { today } from "@/lib/utils";
import { GUEST_SM2_PLACEHOLDER_ID, handleGuestRequest } from "./api";
import { clearGuestData, readGuestData } from "./store";

beforeEach(() => {
  localStorage.clear();
  clearGuestData();
});

const FORBIDDEN = { status: 403, body: { error: "게스트는 사용할 수 없습니다" } };
const NOT_FOUND = { status: 404, body: { error: "Not found" } };

function taskBody(over: Record<string, unknown> = {}) {
  const d = readGuestData();
  return { categoryId: d.categories[0].id, strategyId: d.strategies[0].id, studyDate: today(), title: "t", ...over };
}

function addTask() {
  const res = handleGuestRequest("POST", "/api/tasks", taskBody());
  expect(res.status).toBe(201);
  return res.body as { id: string };
}

describe("GET", () => {
  it("GET /api/strategies는 고정 전략 3개와 잠긴 SM-2 항목 1개를 돌려준다", () => {
    const res = handleGuestRequest("GET", "/api/strategies", undefined);
    const list = res.body as { id: string; type: string; intervals: unknown }[];
    expect(res.status).toBe(200);
    expect(list).toHaveLength(4);
    expect(list.slice(0, 3).every((s) => s.type === "fixed")).toBe(true);
    expect(list[3]).toMatchObject({ id: GUEST_SM2_PLACEHOLDER_ID, type: "sm2", intervals: null });
    expect(GUEST_SM2_PLACEHOLDER_ID).toBe("guest-locked-sm2");
    expect(readGuestData().strategies).toHaveLength(3);
  });

  it("reviews, history, statistics를 저장소에서 계산한다", () => {
    const t = addTask();
    handleGuestRequest("GET", "/api/reviews", undefined);
    const reviews = handleGuestRequest("GET", "/api/reviews", undefined);
    expect(reviews.body).toMatchObject({ today: [], overdue: [], completed: [] });

    const review = readGuestData().reviews[0];
    handleGuestRequest("POST", `/api/reviews/${review.id}/complete`, { rating: 3 });
    const history = handleGuestRequest("GET", "/api/history?page=1", undefined);
    expect(history.status).toBe(200);
    expect(history.body).toHaveLength(1);
    expect(handleGuestRequest("GET", "/api/history", undefined).body).toHaveLength(1);
    expect(handleGuestRequest("GET", "/api/history?page=abc&date=2000-01-01", undefined).body).toEqual([]);

    const stats = handleGuestRequest("GET", `/api/statistics?year=${new Date().getFullYear()}`, undefined);
    expect(stats.status).toBe(200);
    expect(stats.body).toHaveProperty("streak");
    expect(handleGuestRequest("GET", "/api/statistics", undefined).status).toBe(200);
    expect(t.id).toBeTruthy();
  });

  it("카테고리는 displayOrder 순으로, 과제는 목록과 단건으로 돌려준다", () => {
    const first = readGuestData().categories[0].id;
    handleGuestRequest("POST", "/api/categories/reorder", {
      orderedIds: [...readGuestData().categories.map((c) => c.id)].reverse(),
    });
    const cats = handleGuestRequest("GET", "/api/categories", undefined).body as { id: string }[];
    expect(cats[cats.length - 1].id).toBe(first);

    const t = addTask();
    expect(handleGuestRequest("GET", "/api/tasks", undefined).body).toHaveLength(1);
    expect(handleGuestRequest("GET", `/api/tasks/${t.id}`, undefined).status).toBe(200);
    expect(handleGuestRequest("GET", "/api/tasks/none", undefined)).toEqual(NOT_FOUND);
  });
});

describe("변경 요청 분기", () => {
  it("과제 생성·수정·삭제와 복습 완료·되돌리기가 연결된다", () => {
    const t = addTask();
    expect(handleGuestRequest("PATCH", `/api/tasks/${t.id}`, { title: "바뀜" }).status).toBe(200);
    const review = readGuestData().reviews[0];
    expect(handleGuestRequest("POST", `/api/reviews/${review.id}/complete`, {})).toEqual({
      status: 200, body: { success: true },
    });
    const next = readGuestData().reviews.find((r) => r.status === "pending")!;
    expect(handleGuestRequest("POST", `/api/reviews/${next.id}/reset`, undefined).status).toBe(200);
    expect(handleGuestRequest("DELETE", `/api/tasks/${t.id}`, undefined)).toEqual({
      status: 200, body: { success: true },
    });
    expect(readGuestData().reviews).toHaveLength(0);
  });

  it("카테고리 생성·수정·삭제가 연결되고 메서드는 대소문자를 가리지 않는다", () => {
    const res = handleGuestRequest("post", "/api/categories", { name: "n", iconName: "i", colorHex: "AABBCC" });
    expect(res.status).toBe(201);
    const id = (res.body as { id: string }).id;
    expect(handleGuestRequest("PATCH", `/api/categories/${id}`, { name: "m" }).status).toBe(200);
    expect(handleGuestRequest("DELETE", `/api/categories/${id}`, undefined).status).toBe(200);
  });

  it("절대 URL도 경로로 처리한다", () => {
    expect(handleGuestRequest("GET", "http://localhost:3000/api/tasks", undefined).status).toBe(200);
  });
});

describe("차단과 404", () => {
  it("전략 생성·수정·삭제, url-metadata, 잠긴 SM-2 id 과제 생성은 403이다", () => {
    expect(handleGuestRequest("POST", "/api/strategies", { name: "a", intervals: [1] })).toEqual(FORBIDDEN);
    expect(handleGuestRequest("PATCH", "/api/strategies/abc", {})).toEqual(FORBIDDEN);
    expect(handleGuestRequest("DELETE", "/api/strategies/abc", undefined)).toEqual(FORBIDDEN);
    expect(handleGuestRequest("GET", "/api/url-metadata?url=https://a.com", undefined)).toEqual(FORBIDDEN);
    expect(handleGuestRequest("POST", "/api/tasks", taskBody({ strategyId: GUEST_SM2_PLACEHOLDER_ID }))).toEqual(FORBIDDEN);
    expect(readGuestData().tasks).toHaveLength(0);
  });

  it("잠긴 SM-2 id로 과제를 수정하는 것도 403이다", () => {
    const t = addTask();
    expect(
      handleGuestRequest("PATCH", `/api/tasks/${t.id}`, { strategyId: GUEST_SM2_PLACEHOLDER_ID }),
    ).toEqual(FORBIDDEN);
  });

  it("본문이 객체가 아니어도 SM-2 검사에서 오류가 나지 않는다", () => {
    expect(handleGuestRequest("POST", "/api/tasks", null).status).toBe(400);
    expect(handleGuestRequest("POST", "/api/tasks", "x").status).toBe(400);
  });

  it("알 수 없는 경로는 404", () => {
    for (const [m, u] of [
      ["GET", "/other/tasks"],
      ["GET", "/api/unknown"],
      ["GET", "/api"],
      ["GET", "/api/tasks/a/b/c"],
      ["PUT", "/api/tasks/a"],
      ["PATCH", "/api/tasks"],
      ["POST", "/api/reviews"],
      ["GET", "/api/reviews/a/complete"],
      ["POST", "/api/reviews/a/other"],
      ["POST", "/api/history"],
      ["GET", "/api/history/1"],
      ["POST", "/api/statistics"],
      ["GET", "/api/statistics/1"],
      ["PATCH", "/api/categories"],
      ["GET", "/api/categories/x"],
      ["POST", "/api/categories/x/y"],
      ["GET", "/api/categories/reorder"],
      ["GET", "/api/strategies/x"],
      ["PUT", "/api/strategies"],
      ["GET", "/api/strategies/a/b"],
      ["GET", "/api/tasks/a/b"],
    ] as const) {
      expect(handleGuestRequest(m, u, undefined), `${m} ${u}`).toEqual(NOT_FOUND);
    }
  });
});
