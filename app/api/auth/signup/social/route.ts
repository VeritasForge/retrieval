import { NextResponse } from "next/server";
import { db } from "@/db";
import { socialSignupSchema } from "@/lib/validators";
import { readPendingSocial, createSessionForUser } from "@/lib/auth-session";
import { createSocialUser } from "@/lib/social-users";
import { recordLastLoginMethod } from "@/lib/last-login-server";
import { assertSameOriginJsonRequest, SameOriginGuardError } from "@/lib/utils";

/**
 * 소셜 첫 로그인 후 이름 입력 → 계정 생성 + 정식 세션 발급.
 * 회원번호는 암호화된 세션 쿠키(가입 대기 토큰)에서만 읽고, body에서는 name만 받는다.
 */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    assertSameOriginJsonRequest(req);
  } catch (e) {
    if (e instanceof SameOriginGuardError) {
      return NextResponse.json({ ok: false }, { status: 403 });
    }
    throw e;
  }

  const pending = await readPendingSocial();
  if (!pending) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = socialSignupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const { name } = parsed.data;

  // 계정 생성 후 세션 발급이 실패해도 대기 쿠키가 남는다. 재제출하면 createSocialUser가
  // 기존 계정 id를 돌려주므로(같은 회원번호) 새 계정 없이 로그인된다.
  try {
    const id = await createSocialUser(db, { ...pending, name });
    await createSessionForUser({ id, email: null, name });
  } catch (err) {
    console.error("[signup/social] failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ ok: false }, { status: 500 });
  }

  await recordLastLoginMethod(pending.provider);
  return NextResponse.json({ ok: true });
}
