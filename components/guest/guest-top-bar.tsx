"use client";

import { useSyncExternalStore } from "react";
import { buttonVariants } from "@/components/ui/button";
import { isGuestStorageAvailable, subscribeGuestStore } from "@/lib/guest/store";

const getStorageUnavailable = () => !isGuestStorageAvailable();
// 서버 렌더와 첫 hydration 렌더는 저장소를 읽지 않으므로 항상 문구를 숨긴다.
const getServerStorageUnavailable = () => false;

export function GuestTopBar() {
  const storageUnavailable = useSyncExternalStore(
    subscribeGuestStore,
    getStorageUnavailable,
    getServerStorageUnavailable,
  );

  return (
    <div className="mb-4 flex items-center justify-end gap-2">
      {storageUnavailable && (
        <p role="status" className="mr-auto text-xs text-muted-foreground">
          이 기기에 저장되지 않아요
        </p>
      )}
      {/* 로그인·가입은 Link 대신 일반 <a>로 전체 페이지 이동한다. 클라이언트 라우터 캐시의 게스트 레이아웃,
          api-client의 guestMode, SWR 캐시를 한 번에 비워 로그인 뒤 게스트 모드가 남지 않게 한다. */}
      <a href="/login" className={buttonVariants({ size: "sm", variant: "outline" })}>
        로그인
      </a>
      <a href="/signup" className={buttonVariants({ size: "sm" })}>
        가입
      </a>
    </div>
  );
}
