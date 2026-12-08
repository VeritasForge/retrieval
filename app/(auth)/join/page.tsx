"use client";

import { useSyncExternalStore } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { peekGuestData, subscribeGuestStore } from "@/lib/guest/store";

const getCount = () => peekGuestData()?.tasks.length ?? 0;
const getServerCount = () => 0;

export default function JoinPage() {
  const count = useSyncExternalStore(subscribeGuestStore, getCount, getServerCount);

  return (
    <div className="flex min-h-[100dvh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <h1 className="text-center text-3xl font-semibold tracking-tight">Retrieval</h1>
        <Card className="w-full">
          <CardHeader>
            <CardTitle className="text-center text-lg font-semibold">기록 저장하기</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {count > 0 && (
              <p className="text-sm text-muted-foreground">
                {`지금까지 복습한 ${count}개 기록이 계정으로 옮겨지고, 이 기기에 남은 임시 기록은 정리됩니다.`}
              </p>
            )}
            <div className="flex flex-col gap-2">
              {/* Link 대신 일반 <a>로 전체 페이지 이동한다. 클라이언트 라우터 캐시의 게스트 레이아웃,
                  api-client의 guestMode, SWR 캐시를 한 번에 비워 로그인 뒤 게스트 모드가 남지 않게 한다. */}
              <a href="/login" className={buttonVariants({ className: "w-full" })}>
                로그인
              </a>
              <a href="/signup" className={buttonVariants({ variant: "outline" })}>
                가입
              </a>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
