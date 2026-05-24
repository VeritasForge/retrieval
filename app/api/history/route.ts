import { NextResponse } from "next/server";
import { db } from "@/db";
import { reviewSchedules, tasks, categories, strategies } from "@/db/schema";
import { and, eq, desc, sql } from "drizzle-orm";
import { getAuthUserId, unauthorized } from "@/lib/auth-utils";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const userId = await getAuthUserId();
  if (!userId) return unauthorized();

  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get("page") ?? "1", 10);
  const dateParam = searchParams.get("date");
  const limit = 20;
  const offset = (page - 1) * limit;

  const conditions = [
    eq(reviewSchedules.userId, userId),
    eq(reviewSchedules.status, "completed"),
  ];
  if (dateParam && DATE_RE.test(dateParam)) {
    // completedAt은 timestamp WITHOUT time zone(tz-naive)이고 drizzle/pg는 JS Date를
    // UTC 벽시계로 naive 저장한다. 따라서 먼저 `AT TIME ZONE 'UTC'`로 그 naive 값을
    // "UTC 순간"으로 올바르게 확정(timestamptz)한 뒤, `AT TIME ZONE 'Asia/Seoul'`로
    // KST 벽시계로 변환해 date를 취한다. 단일 변환(`naive AT TIME ZONE 'Asia/Seoul'`)은
    // naive를 Seoul 로컬로 *오해석*하고 이후 date()가 DB 세션 TZ에 의존해 잘못된 날짜로
    // 버킷된다(운영 UTC 세션에서 KST 경계 오류). 이중 변환은 세션 TZ와 무관하게 KST 날짜를 준다.
    conditions.push(
      sql`date((${reviewSchedules.completedAt} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Seoul') = ${dateParam}`
    );
  }

  const result = await db
    .select({
      review: reviewSchedules,
      task: tasks,
      category: categories,
      strategy: strategies,
    })
    .from(reviewSchedules)
    .innerJoin(tasks, eq(reviewSchedules.taskId, tasks.id))
    .innerJoin(categories, eq(tasks.categoryId, categories.id))
    .innerJoin(strategies, eq(tasks.strategyId, strategies.id))
    .where(and(...conditions))
    .orderBy(desc(reviewSchedules.completedAt))
    .limit(limit)
    .offset(offset);

  return NextResponse.json(result);
}
