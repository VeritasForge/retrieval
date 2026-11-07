"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { mutate } from "swr";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  guestExpiryDay,
  hasGuestRecords,
  markDismissed,
  peekGuestData,
  purgeIfExpired,
  subscribeGuestStore,
  type GuestExpiryDay,
} from "@/lib/guest/store";

/** 기록이 있고 아직 닫지 않았으며 만료일(KST)이 오늘·내일이면 그 날, 아니면 null. 스냅샷이라 원시값만 돌려준다. */
const getExpiryDay = (): GuestExpiryDay | null => {
  const data = peekGuestData();
  if (data === null || data.dismissed.expiryModal || !hasGuestRecords(data)) return null;
  return guestExpiryDay(data);
};
const getTaskCount = () => peekGuestData()?.tasks.length ?? 0;
// 서버 렌더와 첫 hydration 렌더는 저장소를 읽지 않으므로 모달이 없다.
const getServerExpiryDay = () => null;
const getServerTaskCount = () => 0;

// 앱을 열 때 만료 여부를 한 번 검사하고, 만료일(KST)이 오늘이나 내일이면 모달을 보여 준다.
export function GuestLifecycle() {
  const expiryDay = useSyncExternalStore(subscribeGuestStore, getExpiryDay, getServerExpiryDay);
  const taskCount = useSyncExternalStore(subscribeGuestStore, getTaskCount, getServerTaskCount);
  const [closed, setClosed] = useState(false);
  // 닫으면 dismissed 저장으로 스냅샷이 바뀌지만, 닫힘 애니메이션 동안에는 열려 있던 때의 날짜·개수를 계속 보여 준다.
  const [shown, setShown] = useState<{ day: GuestExpiryDay; taskCount: number }>({
    day: "tomorrow",
    taskCount: 0,
  });
  if (expiryDay !== null && !closed && (shown.day !== expiryDay || shown.taskCount !== taskCount)) {
    setShown({ day: expiryDay, taskCount });
  }

  useEffect(() => {
    if (purgeIfExpired() === "expired") {
      toast("체험 기간(7일)이 끝나 기록이 삭제되었어요");
      // 비워진 저장소로 화면을 다시 그리도록 모든 SWR 캐시를 다시 불러온다.
      void mutate(() => true);
    }
  }, []);

  // 모달은 스스로 열리지 않으므로 onOpenChange는 닫힐 때만 불린다.
  function close() {
    markDismissed("expiryModal");
    setClosed(true);
  }

  return (
    <Dialog open={expiryDay !== null && !closed} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {shown.day === "today" ? "오늘 체험 기간이 끝나요" : "내일이면 체험 기간이 끝나요"}
          </DialogTitle>
          <DialogDescription>
            기록 {shown.taskCount}개가 곧 삭제돼요. 가입하면 기록을 계정으로 옮겨 계속 쓸 수 있어요.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            닫기
          </Button>
          <Link href="/join" onClick={close} className={buttonVariants()}>
            기록 저장하기
          </Link>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
