import { mutate } from "swr";
import { toast } from "sonner";

/**
 * SWR 캐시 키 상수 — API 경로 변경 시 단일 변경 지점.
 */
export const REVIEWS_KEY = "/api/reviews";
export const STATISTICS_KEY = "/api/statistics";
export const CATEGORIES_KEY = "/api/categories";
export const STRATEGIES_KEY = "/api/strategies";

/**
 * Reviews만 재검증 — schedule 변경(add/edit/overdueReset)에 사용.
 * Statistics에 영향 없는 mutation에서 사용.
 */
export function revalidateReviewsOnly(): void {
  mutate(REVIEWS_KEY);
}

/**
 * Reviews + Statistics 둘 다 재검증 — 완료 상태 변경(complete/overdueContinue/delete)에 사용.
 * - complete/overdueContinue: streak / completionRate / heatmap 영향
 * - delete: cascade로 완료된 schedule도 제거될 수 있어 stats 영향 가능
 *
 * 새 mutation 핸들러 추가 시 stats에 영향 있다면 이 헬퍼를 사용해야 stale 회피.
 */
export function revalidateReviewsAndStats(): void {
  mutate(REVIEWS_KEY);
  mutate(STATISTICS_KEY);
}

export type ReviewEntry = { review: { id: string; status: string }; task: { id: string } };
export type ReviewLists<T extends ReviewEntry = ReviewEntry> = {
  today: T[];
  overdue: T[];
  completed: T[];
  upcoming: T[];
};

export const SAVE_FAILED_MESSAGE = "저장하지 못했어요. 다시 시도해 주세요.";

/**
 * 복습 완료를 화면 목록에 먼저 반영한다.
 * 오늘 항목은 완료 목록으로 옮기고, 밀린 항목은 빼기만 한다 —
 * 서버(/api/reviews)가 완료 목록에 오늘 예정이던 복습만 넣기 때문이다.
 */
export function applyComplete<T extends ReviewEntry>(
  data: ReviewLists<T>,
  reviewId: string,
): ReviewLists<T> {
  const done = data.today.find((e) => e.review.id === reviewId);
  return {
    ...data,
    today: data.today.filter((e) => e.review.id !== reviewId),
    overdue: data.overdue.filter((e) => e.review.id !== reviewId),
    completed: done
      ? [...data.completed, { ...done, review: { ...done.review, status: "completed" } }]
      : data.completed,
  };
}

/** 밀린 복습 초기화: 밀림 목록에서 뺀다. 새 일정은 서버가 계산하므로 재조회로 채운다. */
export function applyReset<T extends ReviewEntry>(
  data: ReviewLists<T>,
  reviewId: string,
): ReviewLists<T> {
  return { ...data, overdue: data.overdue.filter((e) => e.review.id !== reviewId) };
}

/** 작업 삭제: 그 작업의 복습을 네 목록 모두에서 뺀다. */
export function applyDeleteTask<T extends ReviewEntry>(
  data: ReviewLists<T>,
  taskId: string,
): ReviewLists<T> {
  const keep = (e: T) => e.task.id !== taskId;
  return {
    today: data.today.filter(keep),
    overdue: data.overdue.filter(keep),
    completed: data.completed.filter(keep),
    upcoming: data.upcoming.filter(keep),
  };
}

type ReviewsUpdate = (data: ReviewLists) => ReviewLists;

// 버튼을 연달아 누르면 저장 요청이 겹친다. 겹친 동안에는
//   화면 목록 = confirmed(서버에 반영된 것으로 아는 목록) + pending(아직 응답을 기다리는 변경들)
// 으로 다시 계산한다. 누르기 전 목록을 통째로 되돌리면 다른 변경까지 지워지기 때문이다.
let confirmed: ReviewLists | undefined;
const pending: ReviewsUpdate[] = [];
const revalidators = new Set<() => void>();

function showPending(): void {
  // 목록을 아직 받지 못했으면 바꿀 것이 없다. swr에 undefined를 쓰면 "다시 받기"로 해석된다.
  if (!confirmed) return;
  mutate(
    REVIEWS_KEY,
    pending.reduce((data, update) => update(data), confirmed),
    { revalidate: false },
  );
}

/**
 * 화면 목록을 먼저 바꾼 뒤 저장 요청을 보낸다.
 * - 요청이 실패하면 그 변경만 되돌리고 안내를 띄운다. 겹쳐서 진행 중인 다른 변경은 그대로 둔다.
 * - 서버와 다시 맞추는 revalidate는 겹친 요청이 모두 끝난 뒤에 한 번만 부른다.
 *   먼저 끝난 요청이 바로 다시 받으면, 서버가 나머지를 처리하기 전 목록이 와서 카드가 되살아난다.
 * - 요청이 서버에 닿지 못했으면(오프라인) revalidate를 부르지 않는다.
 *   다시 받기도 실패해 화면 전체가 "불러오지 못했습니다"로 바뀌기 때문이다.
 */
export async function mutateReviewsOptimistically({
  update,
  request,
  revalidate,
}: {
  update: ReviewsUpdate;
  request: () => Promise<Response>;
  revalidate: () => void;
}): Promise<void> {
  if (pending.length === 0) {
    // swr는 이 함수를 현재 목록으로 곧바로(동기) 부른다. 목록은 바꾸지 않고 읽기만 한다.
    mutate<ReviewLists>(
      REVIEWS_KEY,
      (current) => {
        confirmed = current;
        return current;
      },
      { revalidate: false },
    );
  }
  pending.push(update);
  revalidators.add(revalidate);
  showPending();

  let reachedServer = true;
  let saved = false;
  try {
    saved = (await request()).ok;
  } catch {
    reachedServer = false;
  }

  pending.splice(pending.indexOf(update), 1);
  if (saved) {
    if (confirmed) confirmed = update(confirmed);
  } else {
    showPending();
    toast.error(SAVE_FAILED_MESSAGE);
  }

  if (pending.length > 0) return;
  const settle = [...revalidators];
  revalidators.clear();
  if (reachedServer) settle.forEach((run) => run());
}
