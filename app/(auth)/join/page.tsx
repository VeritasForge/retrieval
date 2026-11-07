"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { peekGuestData } from "@/lib/guest/store";

const subscribe = () => () => {};
const getCount = () => peekGuestData()?.tasks.length ?? 0;
const getServerCount = () => 0;

export default function JoinPage() {
  const count = useSyncExternalStore(subscribe, getCount, getServerCount);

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
              <Button render={<Link href="/login" />} nativeButton={false}>
                로그인
              </Button>
              <Button variant="outline" render={<Link href="/signup" />} nativeButton={false}>
                가입
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
