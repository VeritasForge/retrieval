import { NextResponse } from "next/server";
import { db } from "@/db";
import { reviewSchedules, tasks, categories, strategies } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { getAuthUserId, unauthorized } from "@/lib/auth-utils";
import { today } from "@/lib/utils";

export async function GET() {
  const userId = await getAuthUserId();
  if (!userId) return unauthorized();
  const todayStr = today();

  const result = await db
    .select({ review: reviewSchedules, task: tasks, category: categories, strategy: strategies })
    .from(reviewSchedules)
    .innerJoin(tasks, eq(reviewSchedules.taskId, tasks.id))
    .innerJoin(categories, eq(tasks.categoryId, categories.id))
    .innerJoin(strategies, eq(tasks.strategyId, strategies.id))
    .where(and(
      eq(reviewSchedules.userId, userId),
      eq(tasks.graduated, false),
      // scheduledDate는 `date` 타입(시각/TZ 성분 없음)이라 KST 날짜 문자열 todayStr과의
      // 비교는 순수 달력 날짜 비교 → KST 의미 그대로(세션 TZ 무관). 반면 completedAt은
      // timestamp WITHOUT time zone(tz-naive)이고 drizzle/pg는 JS Date를 UTC 벽시계로 naive
      // 저장한다. `completedAt::date`는 그 naive 값의 *UTC* 날짜를 주므로 KST 날짜인 todayStr과
      // 어긋난다(예: KST 05-03 08:30=05-02 23:30Z → ::date 05-02 ≠ KST 05-03, 누락; 역으로
      // 05-03 15:00Z=KST 05-04 00:00이 ::date 05-03로 오포함). 먼저 `AT TIME ZONE 'UTC'`로
      // UTC 순간을 확정한 뒤 `AT TIME ZONE 'Asia/Seoul'`로 KST 벽시계 변환해 date를 취하면
      // 세션 TZ와 무관하게 올바른 KST 날짜로 버킷된다 (history route와 동일 패턴).
      sql`(
        (${reviewSchedules.status} = 'pending' AND ${reviewSchedules.scheduledDate} <= ${todayStr})
        OR
        (${reviewSchedules.status} = 'completed' AND date((${reviewSchedules.completedAt} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Seoul') = ${todayStr})
      )`
    ));

  const todayReviews = result.filter((r) => r.review.status === "pending" && r.review.scheduledDate === todayStr);
  const overdueReviews = result.filter((r) => r.review.status === "pending" && r.review.scheduledDate < todayStr);
  // 오늘 예정이었던 review만 "완료" 섹션에 표시. overdue catch-up은 제외.
  const completedToday = result.filter((r) => r.review.status === "completed" && r.review.scheduledDate === todayStr);

  const upcomingResult = await db
    .select({ review: reviewSchedules, task: tasks, category: categories, strategy: strategies })
    .from(reviewSchedules)
    .innerJoin(tasks, eq(reviewSchedules.taskId, tasks.id))
    .innerJoin(categories, eq(tasks.categoryId, categories.id))
    .innerJoin(strategies, eq(tasks.strategyId, strategies.id))
    .where(and(
      eq(reviewSchedules.userId, userId),
      eq(tasks.graduated, false),
      eq(reviewSchedules.status, "pending"),
      sql`${reviewSchedules.scheduledDate} > ${todayStr}`,
      sql`${reviewSchedules.scheduledDate} <= ${todayStr}::date + interval '7 days'`
    ));

  return NextResponse.json({ today: todayReviews, overdue: overdueReviews, completed: completedToday, upcoming: upcomingResult });
}
