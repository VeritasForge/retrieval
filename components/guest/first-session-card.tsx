"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { XIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { markDismissed, peekGuestData } from "@/lib/guest/store";
import { useIsGuest } from "./guest-mode-provider";

const subscribe = () => () => {};
const getDismissed = () => peekGuestData()?.dismissed.firstSessionCard ?? false;
// 서버 렌더와 첫 hydration 렌더는 저장소를 읽지 않으므로 항상 숨긴다.
const getServerDismissed = () => true;

export function FirstSessionCard({ completedTodayCount }: { completedTodayCount: number }) {
  const isGuest = useIsGuest();
  const dismissed = useSyncExternalStore(subscribe, getDismissed, getServerDismissed);
  const [closed, setClosed] = useState(false);

  if (!isGuest || dismissed || closed) return null;

  function close() {
    markDismissed("firstSessionCard");
    setClosed(true);
  }

  return (
    <section
      aria-label="기록 저장 안내"
      className="relative mb-4 rounded-xl border bg-card p-4 pr-12 text-sm"
    >
      <p className="font-medium">
        오늘 복습한 {completedTodayCount}개를 계속 이어가려면 가입하세요.
      </p>
      <Link href="/join" className={buttonVariants({ size: "sm", className: "mt-3" })}>
        기록 저장하기
      </Link>
      <Button
        variant="ghost"
        size="icon-sm"
        className="absolute top-2 right-2"
        aria-label="안내 닫기"
        onClick={close}
      >
        <XIcon aria-hidden="true" />
      </Button>
    </section>
  );
}
