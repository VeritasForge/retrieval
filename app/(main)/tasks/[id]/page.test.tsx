// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@/test/render";

// next/navigation mock — useRouter(push/back) + useParams(id)
const { pushSpy, backSpy, paramsHolder } = vi.hoisted(() => ({
  pushSpy: vi.fn(),
  backSpy: vi.fn(),
  paramsHolder: { id: "task-1" as string },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushSpy, back: backSpy }),
  useParams: () => paramsHolder,
}));

import TaskDetailPage from "./page";

const baseTask = {
  id: "task-1",
  categoryId: "c1",
  strategyId: "s1",
  title: "이진 탐색",
  studyDate: "2026-05-10",
  level: 3,
  easinessFactor: 2.5,
  interval: 7,
  repetitions: 4,
  graduated: false,
  createdAt: "2026-05-01T00:00:00Z",
};

/** fetch가 task를 반환하도록 설정. */
function mockFetchTask(task: unknown) {
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve(task),
  } as Response);
}

describe("TaskDetailPage", () => {
  beforeEach(() => {
    pushSpy.mockClear();
    backSpy.mockClear();
    paramsHolder.id = "task-1";
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // [Happy] task fetch 후 상세 렌더 — 제목/날짜/레벨/EF
  it("[Happy] task fetch 후 상세 정보 렌더", async () => {
    mockFetchTask(baseTask);
    render(<TaskDetailPage />);

    expect(await screen.findByText("이진 탐색")).toBeTruthy();
    // useParams.id로 fetch URL 구성
    expect(global.fetch).toHaveBeenCalledWith("/api/tasks/task-1");
    expect(screen.getByText("Level 3")).toBeTruthy();
    // easinessFactor.toFixed(2) / interval / repetitions
    expect(screen.getByText(/2\.50 \/ 7일 \/ 4회/)).toBeTruthy();
  });

  // [Happy] graduated=true → 졸업 Badge 표시
  it("[Happy] graduated=true → 졸업 Badge 표시", async () => {
    mockFetchTask({ ...baseTask, graduated: true });
    render(<TaskDetailPage />);
    expect(await screen.findByText("졸업")).toBeTruthy();
  });

  // [Happy] 뒤로 버튼 → router.back()
  it("[Happy] 뒤로 클릭 → router.back()", async () => {
    mockFetchTask(baseTask);
    render(<TaskDetailPage />);
    await screen.findByText("이진 탐색");
    fireEvent.click(screen.getByRole("button", { name: /뒤로/ }));
    expect(backSpy).toHaveBeenCalled();
  });

  // [Happy] 삭제 + confirm=true → DELETE + router.push("/")
  it("[Happy] 삭제 confirm=true → DELETE 호출 + push('/')", async () => {
    mockFetchTask(baseTask);
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<TaskDetailPage />);
    await screen.findByText("이진 탐색");

    fireEvent.click(screen.getByRole("button", { name: /태스크 삭제/ }));
    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalled();
      expect(global.fetch).toHaveBeenCalledWith("/api/tasks/task-1", {
        method: "DELETE",
      });
      expect(pushSpy).toHaveBeenCalledWith("/");
    });
  });

  // [Boundary] 삭제 + confirm=false → early return (DELETE/push 미호출)
  it("[Boundary] 삭제 confirm=false → DELETE/push 미호출", async () => {
    mockFetchTask(baseTask);
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<TaskDetailPage />);
    await screen.findByText("이진 탐색");

    fireEvent.click(screen.getByRole("button", { name: /태스크 삭제/ }));
    // DELETE는 fetch 두 번째 호출이 되어야 하는데 일어나지 않아야 함
    await waitFor(() => {
      expect(pushSpy).not.toHaveBeenCalled();
    });
    // fetch는 최초 GET 1회만
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  // [Boundary] title 빈 문자열 → "태스크 상세" fallback (|| 분기)
  it("[Boundary] title 빈 문자열 → '태스크 상세' fallback", async () => {
    mockFetchTask({ ...baseTask, title: "" });
    render(<TaskDetailPage />);
    expect(await screen.findByText("태스크 상세")).toBeTruthy();
  });

  // [Boundary] task=null(미수신) → 로딩 상태 ("로딩 중...")
  it("[Boundary] fetch가 null 반환 → 로딩 상태 유지", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(null),
    } as Response);
    render(<TaskDetailPage />);
    // null이면 setTask(null) → 계속 로딩 표시
    expect(screen.getByText("로딩 중...")).toBeTruthy();
    // 비동기 setState 후에도 여전히 로딩 (null이므로)
    await waitFor(() => {
      expect(screen.getByText("로딩 중...")).toBeTruthy();
    });
  });

  // [Error] 예외 케이스 자연 부재 사유:
  // page.tsx L31-35 useEffect의 fetch().then(res.json).then(setTask)는 try-catch나 .catch가
  // 없음 → fetch 실패나 JSON 파싱 오류는 컴포넌트가 잡지 않고 그대로 reject되어 Next.js
  // error boundary로 전파됨. 에러 처리는 컴포넌트 책임이 아니라 상위 boundary 책임이므로
  // 컴포넌트 단위 [Error] 케이스가 자연스럽게 부재함.
});
