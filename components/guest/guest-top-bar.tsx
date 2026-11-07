"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { isGuestStorageAvailable } from "@/lib/guest/store";

const subscribe = () => () => {};
const getStorageUnavailable = () => !isGuestStorageAvailable();
// 서버 렌더와 첫 hydration 렌더는 저장소를 읽지 않으므로 항상 문구를 숨긴다.
const getServerStorageUnavailable = () => false;

export function GuestTopBar() {
  const storageUnavailable = useSyncExternalStore(
    subscribe,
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
      <Link href="/login" className={buttonVariants({ size: "sm", variant: "outline" })}>
        로그인
      </Link>
      <Link href="/signup" className={buttonVariants({ size: "sm" })}>
        가입
      </Link>
    </div>
  );
}
