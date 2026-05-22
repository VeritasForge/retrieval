import { NextResponse } from "next/server";
import { db } from "@/db";
import { reviewSchedules, tasks, categories } from "@/db/schema";
import { and, eq, sql, gte, lte } from "drizzle-orm";
import { getAuthUserId, unauthorized } from "@/lib/auth-utils";
import { today, addDays, getKstDayOfWeek } from "@/lib/utils";
import { calculateCurrentStreak, buildCompletedDateSet } from "@/lib/streak";

export async function GET(request: Request) {
  const userId = await getAuthUserId();
  if (!userId) return unauthorized();

  const { searchParams } = new URL(request.url);
  const yearParam = searchParams.get("year");
  const todayStr = today();
  const twoWeeksAgo = addDays(todayStr, -14);
  // streak 계산은 최대 400일 lookback (unbounded query 회귀 방지를 위한 의도적 상한).
  // 동작: 401일째 데이터가 SQL `gte`로 필터링되어 Set에 미포함 → calculateCurrentStreak가
  // cursor 401일째에서 멈춤 → 표시 streak는 400으로 cap. 즉 사용자가 401일+ 연속이어도
  // UI는 400으로 멈춤. 1년+ 연속 사용자가 발생하면 상한을 늘리거나 SQL window function으로
  // 재구현 필요. (현재는 1년 이상 연속이 비현실적이라 P3 trade-off로 수용)
  const STREAK_LOOKBACK_DAYS = 400;
  const streakLookbackStart = addDays(todayStr, -STREAK_LOOKBACK_DAYS);

  let heatmapStart: string;
  let heatmapEnd: string;
  if (yearParam && /^\d{4}$/.test(yearParam)) {
    heatmapStart = `${yearParam}-01-01`;
    heatmapEnd = `${yearParam}-12-31`;
  } else {
    heatmapStart = addDays(todayStr, -365);
    heatmapEnd = todayStr;
  }

  // KST 기준 이번 주 시작일 (서버 TZ 독립)
  const weekStart = addDays(todayStr, -getKstDayOfWeek(todayStr));

  // 7개 독립 쿼리를 병렬 실행 (async-parallel 룰)
  const [
    dailyCounts,
    weekStatsRows,
    completedDateRows,
    heatmapRows,
    firstCompletedRows,
    categoryPerf,
    graduatedTasks,
  ] = await Promise.all([
    // 1) 일별 복습수 (최근 2주)
    db
      .select({
        date: reviewSchedules.scheduledDate,
        count: sql<number>`count(*)::int`,
      })
      .from(reviewSchedules)
      .where(
        and(
          eq(reviewSchedules.userId, userId),
          eq(reviewSchedules.status, "completed"),
          gte(reviewSchedules.scheduledDate, twoWeeksAgo)
        )
      )
      .groupBy(reviewSchedules.scheduledDate)
      .orderBy(reviewSchedules.scheduledDate),

    // 2) 이번 주 완료율
    db
      .select({
        total: sql<number>`count(*)::int`,
        completed: sql<number>`count(*) filter (where ${reviewSchedules.status} = 'completed')::int`,
      })
      .from(reviewSchedules)
      .where(
        and(
          eq(reviewSchedules.userId, userId),
          gte(reviewSchedules.scheduledDate, weekStart),
          sql`${reviewSchedules.scheduledDate} <= ${todayStr}`
        )
      ),

    // 3) 스트릭용 완료 날짜 (최대 400일 lookback)
    db
      .select({ date: reviewSchedules.scheduledDate })
      .from(reviewSchedules)
      .where(
        and(
          eq(reviewSchedules.userId, userId),
          eq(reviewSchedules.status, "completed"),
          gte(reviewSchedules.scheduledDate, streakLookbackStart)
        )
      )
      .groupBy(reviewSchedules.scheduledDate),

    // 4) 히트맵 (날짜 + 카테고리별 breakdown)
    db
      .select({
        date: reviewSchedules.scheduledDate,
        categoryName: categories.name,
        colorHex: categories.colorHex,
        count: sql<number>`count(*)::int`,
      })
      .from(reviewSchedules)
      .innerJoin(tasks, eq(reviewSchedules.taskId, tasks.id))
      .innerJoin(categories, eq(tasks.categoryId, categories.id))
      .where(
        and(
          eq(reviewSchedules.userId, userId),
          eq(reviewSchedules.status, "completed"),
          gte(reviewSchedules.scheduledDate, heatmapStart),
          lte(reviewSchedules.scheduledDate, heatmapEnd)
        )
      )
      .groupBy(
        reviewSchedules.scheduledDate,
        categories.name,
        categories.colorHex
      ),

    // 5) 사용 가능 연도 (가장 오래된 완료)
    db
      .select({
        date: sql<string | null>`min(${reviewSchedules.scheduledDate})`,
      })
      .from(reviewSchedules)
      .where(
        and(
          eq(reviewSchedules.userId, userId),
          eq(reviewSchedules.status, "completed")
        )
      ),

    // 6) 카테고리별 성과
    db
      .select({
        categoryId: tasks.categoryId,
        categoryName: categories.name,
        colorHex: categories.colorHex,
        total: sql<number>`count(${reviewSchedules.id})::int`,
        completed: sql<number>`count(*) filter (where ${reviewSchedules.status} = 'completed')::int`,
      })
      .from(reviewSchedules)
      .innerJoin(tasks, eq(reviewSchedules.taskId, tasks.id))
      .innerJoin(categories, eq(tasks.categoryId, categories.id))
      .where(eq(reviewSchedules.userId, userId))
      .groupBy(tasks.categoryId, categories.name, categories.colorHex),

    // 7) 졸업 현황
    db
      .select({
        id: tasks.id,
        categoryId: tasks.categoryId,
        graduatedAt: tasks.graduatedAt,
      })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), eq(tasks.graduated, true))),
  ]);

  // 스트릭 계산 (단일 쿼리 결과 + JS 연속성 검사)
  const completedDateSet = buildCompletedDateSet(completedDateRows);
  const currentStreak = calculateCurrentStreak(completedDateSet, todayStr);

  // 히트맵 가공
  type HeatmapDay = {
    date: string;
    count: number;
    byCategory: { name: string; color: string; count: number }[];
  };
  const heatmapMap = new Map<string, HeatmapDay>();
  for (const row of heatmapRows) {
    const existing = heatmapMap.get(row.date) ?? {
      date: row.date,
      count: 0,
      byCategory: [],
    };
    existing.count += row.count;
    existing.byCategory.push({
      name: row.categoryName,
      color: `#${row.colorHex}`,
      count: row.count,
    });
    heatmapMap.set(row.date, existing);
  }
  const heatmap: HeatmapDay[] = Array.from(heatmapMap.values());

  // 사용 가능 연도 목록
  const [firstCompleted] = firstCompletedRows;
  const currentYear = new Date().getFullYear();
  const firstYear = firstCompleted?.date
    ? parseInt(firstCompleted.date.slice(0, 4), 10)
    : currentYear;
  const availableYears: number[] = [];
  for (let y = currentYear; y >= firstYear; y--) {
    availableYears.push(y);
  }

  return NextResponse.json({
    dailyCounts,
    completionRate: {
      total: weekStatsRows[0]?.total ?? 0,
      completed: weekStatsRows[0]?.completed ?? 0,
    },
    streak: { current: currentStreak },
    heatmap,
    heatmapRange: { start: heatmapStart, end: heatmapEnd },
    availableYears,
    categoryPerformance: categoryPerf,
    graduation: {
      count: graduatedTasks.length,
      tasks: graduatedTasks,
    },
  });
}
