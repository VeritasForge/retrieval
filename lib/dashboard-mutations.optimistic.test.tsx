// @vitest-environment jsdom
// mutateReviewsOptimistically를 mock 없는 실제 swr로 검증한다.
// 화면이 쓰는 것과 같이 useSWR 훅을 띄워 두고, 훅이 보는 목록이 어떻게 바뀌는지 본다.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import useSWR, { mutate } from "swr";

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import {
  REVIEWS_KEY,
  SAVE_FAILED_MESSAGE,
  applyComplete,
  mutateReviewsOptimistically,
  type ReviewLists,
} from "./dashboard-mutations";

const entry = (id: string) => ({ review: { id, status: "pending" }, task: { id: `task-${id}` } });
const initial = (): ReviewLists => ({
  today: [entry("r1"), entry("r2")],
  overdue: [],
  completed: [],
  upcoming: [],
});
const ids = (d: ReviewLists | undefined) =>
  d && { today: d.today.map((e) => e.review.id), completed: d.completed.map((e) => e.review.id) };

function deferred() {
  let resolve!: (r: Response) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const ok = () => new Response("{}", { status: 200 });
const notFound = () => new Response("{}", { status: 404 });

/** 서버가 돌려줄 목록. 테스트가 바꿔 가며 "다시 받기"의 결과를 정한다. */
let serverLists: ReviewLists | undefined;
const fetcher = vi.fn(async () => serverLists);

function mountList() {
  return renderHook(() =>
    useSWR<ReviewLists | undefined>(REVIEWS_KEY, fetcher, {
      // 뜰 때 자동으로 받지 않게 한다 — 그 응답이 테스트 도중에 도착하면 결과가 실행마다 달라진다.
      revalidateOnMount: false,
      dedupingInterval: 0,
      revalidateOnFocus: false,
      errorRetryCount: 0,
    })
  );
}

async function mountLoadedList() {
  const hook = mountList();
  await waitFor(() => expect(hook.result.current.data).toBeTruthy());
  return hook;
}

const complete = (id: string, request: () => Promise<Response>, revalidate = vi.fn()) =>
  mutateReviewsOptimistically({ update: (d) => applyComplete(d, id), request, revalidate });

describe("mutateReviewsOptimistically (실제 swr)", () => {
  beforeEach(async () => {
    toastError.mockClear();
    fetcher.mockClear();
    serverLists = initial();
    await mutate(REVIEWS_KEY, initial(), { revalidate: false });
  });

  it("응답을 기다리지 않고 목록을 먼저 바꾸고, 성공하면 다시 받기를 한 번 부른다", async () => {
    const hook = await mountLoadedList();
    const req = deferred();
    const revalidate = vi.fn();

    let done!: Promise<void>;
    await act(async () => {
      done = complete("r1", () => req.promise, revalidate);
    });
    expect(ids(hook.result.current.data)).toEqual({ today: ["r2"], completed: ["r1"] });
    expect(revalidate).not.toHaveBeenCalled();

    await act(async () => {
      req.resolve(ok());
      await done;
    });
    expect(ids(hook.result.current.data)).toEqual({ today: ["r2"], completed: ["r1"] });
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(toastError).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("서버가 실패 상태(404)로 답하면 누르기 전 목록으로 되돌리고 안내한 뒤 다시 받는다", async () => {
    const hook = await mountLoadedList();
    const revalidate = vi.fn();

    await act(async () => {
      await complete("r1", async () => notFound(), revalidate);
    });

    expect(ids(hook.result.current.data)).toEqual({ today: ["r1", "r2"], completed: [] });
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith(SAVE_FAILED_MESSAGE);
    expect(revalidate).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("요청이 서버에 닿지 못하면(오프라인) 되돌리고 안내하되 다시 받지는 않는다 — 다시 받기도 실패해 화면이 오류로 바뀌는 것을 막는다", async () => {
    const hook = await mountLoadedList();
    const revalidate = vi.fn();

    await act(async () => {
      await complete("r1", () => Promise.reject(new TypeError("Failed to fetch")), revalidate);
    });

    expect(ids(hook.result.current.data)).toEqual({ today: ["r1", "r2"], completed: [] });
    expect(hook.result.current.error).toBeUndefined();
    expect(toastError).toHaveBeenCalledWith(SAVE_FAILED_MESSAGE);
    expect(revalidate).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("연속으로 눌렀을 때 먼저 누른 것이 성공해도, 나중 것이 끝날 때까지 다시 받지 않는다", async () => {
    const hook = await mountLoadedList();
    const first = deferred();
    const second = deferred();
    const revalidateFirst = vi.fn();
    const revalidateSecond = vi.fn();

    let doneFirst!: Promise<void>;
    let doneSecond!: Promise<void>;
    await act(async () => {
      doneFirst = complete("r1", () => first.promise, revalidateFirst);
      doneSecond = complete("r2", () => second.promise, revalidateSecond);
    });
    expect(ids(hook.result.current.data)).toEqual({ today: [], completed: ["r1", "r2"] });

    await act(async () => {
      first.resolve(ok());
      await doneFirst;
    });
    // 여기서 다시 받으면 서버가 아직 r2를 처리하기 전 목록을 돌려줘 r2 카드가 되살아난다.
    expect(revalidateFirst).not.toHaveBeenCalled();
    expect(ids(hook.result.current.data)).toEqual({ today: [], completed: ["r1", "r2"] });

    await act(async () => {
      second.resolve(ok());
      await doneSecond;
    });
    expect(revalidateFirst).toHaveBeenCalledTimes(1);
    expect(revalidateSecond).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("같은 다시 받기 함수를 쓰는 동작이 겹치면 끝난 뒤 한 번만 부른다", async () => {
    const hook = await mountLoadedList();
    const revalidate = vi.fn();

    await act(async () => {
      await Promise.all([
        complete("r1", async () => ok(), revalidate),
        complete("r2", async () => ok(), revalidate),
      ]);
    });

    expect(revalidate).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("연속으로 눌렀을 때 먼저 누른 것만 실패하면 그것만 되돌리고 나중 것은 그대로 둔다", async () => {
    const hook = await mountLoadedList();
    const first = deferred();
    const second = deferred();

    let doneFirst!: Promise<void>;
    let doneSecond!: Promise<void>;
    await act(async () => {
      doneFirst = complete("r1", () => first.promise);
      doneSecond = complete("r2", () => second.promise);
    });

    await act(async () => {
      first.resolve(notFound());
      await doneFirst;
    });
    expect(ids(hook.result.current.data)).toEqual({ today: ["r1"], completed: ["r2"] });
    expect(toastError).toHaveBeenCalledTimes(1);

    await act(async () => {
      second.resolve(ok());
      await doneSecond;
    });
    expect(ids(hook.result.current.data)).toEqual({ today: ["r1"], completed: ["r2"] });
    hook.unmount();
  });

  it("먼저 누른 것이 성공한 뒤 나중 것이 실패하면, 성공한 것은 완료로 남는다", async () => {
    const hook = await mountLoadedList();
    const second = deferred();

    let doneSecond!: Promise<void>;
    await act(async () => {
      const doneFirst = complete("r1", async () => ok());
      doneSecond = complete("r2", () => second.promise);
      await doneFirst;
    });

    await act(async () => {
      second.resolve(notFound());
      await doneSecond;
    });
    expect(ids(hook.result.current.data)).toEqual({ today: ["r2"], completed: ["r1"] });
    hook.unmount();
  });

  it("목록을 아직 받지 못한 상태에서도 오류 없이 저장 요청을 보내고, 실패해도 목록을 만들어 내지 않는다", async () => {
    // 목록을 끝내 돌려주지 않는 서버 — 훅의 data는 undefined로 남는다.
    await mutate(REVIEWS_KEY, undefined, { revalidate: false });
    serverLists = undefined;
    const hook = mountList();
    const request = vi.fn(async () => notFound());

    await act(async () => {
      await complete("r1", request);
    });

    expect(request).toHaveBeenCalledTimes(1);
    expect(hook.result.current.data).toBeUndefined();
    expect(toastError).toHaveBeenCalledWith(SAVE_FAILED_MESSAGE);
    hook.unmount();
  });
});
