import { addDays, getKstDayOfWeek, kstDateOf } from "@/lib/utils";
import { buildCompletedDateSet, calculateCurrentStreak } from "@/lib/streak";
import { buildAvailableYears } from "@/lib/available-years";
import type { GuestCategory, GuestData, GuestReview, GuestStrategy, GuestTask } from "./types";

/**
 * 서버 쿼리(app/api/reviews, history, statistics)를 GuestData 위에서 그대로 재현하는 순수 함수들.
 * 서버는 completedAt을 UTC 벽시계로 저장한 뒤 KST로 변환해 날짜를 버킷한다.
 * 게스트는 ISO 문자열(UTC 순간)로 저장하므로 kstDateOf(completedAt)이 같은 결과를 준다.
 */

export type GuestReviewRow = {
  review: GuestReview;
  task: GuestTask;
  category: GuestCategory;
  strategy: GuestStrategy;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HISTORY_PAGE_SIZE = 20;
// 서버 statistics route와 같은 streak 조회 상한(400일).
const STREAK_LOOKBACK_DAYS = 400;

/** 서버의 inner join(review → task → category, strategy)과 같이, 짝이 없는 행은 버린다. */
function joinRows(data: GuestData): GuestReviewRow[] {
  const tasks = new Map(data.tasks.map((t) => [t.id, t]));
  const categories = new Map(data.categories.map((c) => [c.id, c]));
  const strategies = new Map(data.strategies.map((s) => [s.id, s]));
  const rows: GuestReviewRow[] = [];
  for (const review of data.reviews) {
    const task = tasks.get(review.taskId);
    const category = task && categories.get(task.categoryId);
    const strategy = task && strategies.get(task.strategyId);
    if (task && category && strategy) rows.push({ review, task, category, strategy });
  }
  return rows;
}

export function buildReviewsResponse(data: GuestData, todayStr: string) {
  const rows = joinRows(data).filter((r) => !r.task.graduated);
  const weekLater = addDays(todayStr, 7);

  const today = rows.filter(
    (r) => r.review.status === "pending" && r.review.scheduledDate === todayStr,
  );
  const overdue = rows.filter(
    (r) => r.review.status === "pending" && r.review.scheduledDate < todayStr,
  );
  // 오늘 완료했고(KST) 오늘 예정이었던 일정만. overdue catch-up은 제외.
  const completed = rows.filter(
    (r) =>
      r.review.status === "completed" &&
      r.review.completedAt !== null &&
      kstDateOf(r.review.completedAt) === todayStr &&
      r.review.scheduledDate === todayStr,
  );
  const upcoming = rows.filter(
    (r) =>
      r.review.status === "pending" &&
      r.review.scheduledDate > todayStr &&
      r.review.scheduledDate <= weekLater,
  );
  return { today, overdue, completed, upcoming };
}

export function buildHistoryResponse(
  data: GuestData,
  page: number,
  date: string | null,
): GuestReviewRow[] {
  const dateFilter = date && DATE_RE.test(date) ? date : null;
  const rows = joinRows(data).filter(
    (r) =>
      r.review.status === "completed" &&
      (dateFilter === null ||
        (r.review.completedAt !== null && kstDateOf(r.review.completedAt) === dateFilter)),
  );
  const time = (r: GuestReviewRow) => Date.parse(r.review.completedAt ?? "");
  rows.sort((a, b) => time(b) - time(a));
  const offset = (Math.max(page, 1) - 1) * HISTORY_PAGE_SIZE;
  return rows.slice(offset, offset + HISTORY_PAGE_SIZE);
}

export function buildStatisticsResponse(
  data: GuestData,
  yearParam: string | null,
  todayStr: string,
  currentYear: number,
) {
  const twoWeeksAgo = addDays(todayStr, -14);
  const streakLookbackStart = addDays(todayStr, -STREAK_LOOKBACK_DAYS);
  const weekStart = addDays(todayStr, -getKstDayOfWeek(todayStr));

  let heatmapStart: string;
  let heatmapEnd: string;
  if (yearParam && /^\d{4}$/.test(yearParam)) {
    heatmapStart = `${yearParam}-01-01`;
    heatmapEnd = `${yearParam}-12-31`;
  } else {
    heatmapStart = addDays(todayStr, -365);
    heatmapEnd = todayStr;
  }

  const reviews = data.reviews;
  const completedReviews = reviews.filter((r) => r.status === "completed");

  // 1) 일별 복습수 (최근 2주, 예정일 기준)
  const dailyMap = new Map<string, number>();
  for (const r of completedReviews) {
    if (r.scheduledDate >= twoWeeksAgo) {
      dailyMap.set(r.scheduledDate, (dailyMap.get(r.scheduledDate) ?? 0) + 1);
    }
  }
  const dailyCounts = [...dailyMap]
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));

  // 2) 이번 주(일요일~오늘) 완료율
  const weekReviews = reviews.filter(
    (r) => r.scheduledDate >= weekStart && r.scheduledDate <= todayStr,
  );
  const completionRate = {
    total: weekReviews.length,
    completed: weekReviews.filter((r) => r.status === "completed").length,
  };

  // 3) 스트릭
  const completedDateSet = buildCompletedDateSet(
    completedReviews
      .filter((r) => r.scheduledDate >= streakLookbackStart)
      .map((r) => ({ date: r.scheduledDate })),
  );
  const streak = { current: calculateCurrentStreak(completedDateSet, todayStr) };

  const joined = joinRows(data);

  // 4) 히트맵 (날짜 + 카테고리별 breakdown)
  type HeatmapDay = {
    date: string;
    count: number;
    byCategory: { name: string; color: string; count: number }[];
  };
  const heatmapMap = new Map<string, HeatmapDay>();
  for (const { review, category } of joined) {
    if (
      review.status !== "completed" ||
      review.scheduledDate < heatmapStart ||
      review.scheduledDate > heatmapEnd
    ) {
      continue;
    }
    const day = heatmapMap.get(review.scheduledDate) ?? {
      date: review.scheduledDate,
      count: 0,
      byCategory: [],
    };
    const color = `#${category.colorHex}`;
    const entry = day.byCategory.find((c) => c.name === category.name && c.color === color);
    if (entry) {
      entry.count += 1;
    } else {
      day.byCategory.push({ name: category.name, color, count: 1 });
    }
    day.count += 1;
    heatmapMap.set(review.scheduledDate, day);
  }
  const heatmap = [...heatmapMap.values()];

  // 5) 사용 가능 연도 (가장 오래된 완료)
  const firstCompletedDate = completedReviews
    .map((r) => r.scheduledDate)
    .reduce<string | null>((min, d) => (min === null || d < min ? d : min), null);
  const availableYears = buildAvailableYears(firstCompletedDate, currentYear);

  // 6) 카테고리별 성과
  const perfMap = new Map<
    string,
    { categoryId: string; categoryName: string; colorHex: string; total: number; completed: number }
  >();
  for (const { review, task, category } of joined) {
    const perf = perfMap.get(task.categoryId) ?? {
      categoryId: task.categoryId,
      categoryName: category.name,
      colorHex: category.colorHex,
      total: 0,
      completed: 0,
    };
    perf.total += 1;
    if (review.status === "completed") perf.completed += 1;
    perfMap.set(task.categoryId, perf);
  }
  const categoryPerformance = [...perfMap.values()];

  // 7) 졸업 현황
  const graduatedTasks = data.tasks
    .filter((t) => t.graduated)
    .map((t) => ({ id: t.id, categoryId: t.categoryId, graduatedAt: t.graduatedAt }));

  return {
    dailyCounts,
    completionRate,
    streak,
    heatmap,
    heatmapRange: { start: heatmapStart, end: heatmapEnd },
    availableYears,
    categoryPerformance,
    graduation: { count: graduatedTasks.length, tasks: graduatedTasks },
  };
}
