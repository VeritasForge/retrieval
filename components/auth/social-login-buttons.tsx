"use client";

import { signIn } from "next-auth/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SOCIAL_PROVIDERS } from "@/lib/social-providers";
import type { LoginMethod } from "@/lib/last-login";

// 카카오 디자인 가이드: 배경 #FEE500, 심볼 #000000(말풍선), 레이블 #000000 85%, 모서리 반경 12px.
// 심볼은 임시 말풍선이다(추후 공식 심볼로 교체). 장식이므로 접근성 이름에서 제외(aria-hidden).
function KakaoSymbol() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <path
        fill="#000000"
        d="M9 1.5C4.58 1.5 1 4.31 1 7.78c0 2.24 1.5 4.2 3.76 5.31l-.96 3.5a.3.3 0 0 0 .46.33l4.1-2.72c.2.02.4.03.64.03 4.42 0 8-2.81 8-6.45S13.42 1.5 9 1.5z"
      />
    </svg>
  );
}

export function SocialLoginButtons({ lastMethod }: { lastMethod?: LoginMethod | null }) {
  return (
    <div className="space-y-2">
      {SOCIAL_PROVIDERS.map(({ id, label }) => (
        // 배지는 버튼 밖 형제로 둔다 — 버튼 안에 두면 접근성 이름이 "카카오 로그인 최근 사용"이 된다.
        <div key={id} className="relative">
          <Button
            type="button"
            className="h-10 w-full gap-2 rounded-[12px] bg-[#FEE500] text-sm normal-case tracking-normal text-[rgba(0,0,0,0.85)] shadow-none hover:bg-[#FEE500] hover:brightness-95"
            onClick={() => signIn(id, { redirectTo: "/" })}
          >
            <KakaoSymbol />
            {label}
          </Button>
          {lastMethod === id && (
            <Badge className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2">
              최근 사용
            </Badge>
          )}
        </div>
      ))}
    </div>
  );
}

export function OrDivider() {
  return (
    <div className="flex items-center gap-3">
      <Separator className="flex-1" />
      <span className="text-xs uppercase tracking-widest text-muted-foreground">또는</span>
      <Separator className="flex-1" />
    </div>
  );
}
