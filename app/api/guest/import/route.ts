import { NextResponse } from "next/server";
import { db } from "@/db";
import { getAuthUserId, unauthorized } from "@/lib/auth-utils";
import { guestImportSchema } from "@/lib/guest/import-schema";
import { importGuestData } from "@/lib/guest/import";

/**
 * 게스트 기록을 로그인한 계정으로 가져온다.
 * 사용자 번호는 세션에서만 얻고, 본문의 userId는 검증 단계에서 버려진다.
 * 가져오기 전체가 한 트랜잭션이라 도중에 실패하면 이력(guest_imports)까지 함께 되돌려진다.
 */
export async function POST(request: Request) {
  const userId = await getAuthUserId();
  if (!userId) return unauthorized();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "본문이 올바른 JSON이 아닙니다" }, { status: 400 });
  }
  const parsed = guestImportSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const result = await db.transaction((tx) => importGuestData(tx, userId, parsed.data));
  return NextResponse.json(result);
}
