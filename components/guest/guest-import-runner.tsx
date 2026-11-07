"use client";

import { useEffect, useRef } from "react";
import { mutate } from "swr";
import { toast } from "sonner";
import { clearGuestData, hasGuestRecords, peekGuestData, writeGuestData } from "@/lib/guest/store";
import type { GuestData } from "@/lib/guest/types";
import { toImportPayload } from "@/lib/guest/payload";

// 로그인한 상태로 화면이 열릴 때, 이 기기에 남은 게스트 기록을 계정으로 옮긴다(화면 없음).
// 지우는 시점: 서버가 성공을 응답한 뒤에만. 실패하면 남겨 두어 다음에 화면을 열 때 다시 시도한다.
/**
 * 서버 성공 뒤 이 기기의 기록을 정리한다. 요청 본문은 시작 시점 snapshot이라, 그 뒤 다른 탭이 추가한 과제가 있으면
 * 함께 지우지 않고 그 과제와 딸린 일정만 새 guestId로 남긴다(다음 로드에 새로 가져온다).
 * 카테고리와 전략은 그대로 둔다(서버가 이름·간격으로 맞추므로 중복되지 않는다).
 * 알려진 한계: snapshot 이후 이미 보낸 과제·일정을 다른 탭에서 수정한 내용은 보존하지 않는다.
 * 보존하려면 서버에 있는 과제를 다시 보내야 해 중복이 생기기 때문이다.
 */
function clearImported(sent: GuestData) {
  const current = peekGuestData();
  if (current === null) return;
  const sentIds = new Set(sent.tasks.map((t) => t.id));
  const newTasks = current.tasks.filter((t) => !sentIds.has(t.id));
  if (newTasks.length === 0) {
    clearGuestData();
    return;
  }
  const newIds = new Set(newTasks.map((t) => t.id));
  writeGuestData({
    ...current,
    guestId: crypto.randomUUID(),
    tasks: newTasks,
    reviews: current.reviews.filter((r) => newIds.has(r.taskId)),
  });
}

export function GuestImportRunner() {
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const data = peekGuestData();
    if (data === null) return;
    if (!hasGuestRecords(data)) {
      clearGuestData();
      return;
    }

    void (async () => {
      try {
        const res = await fetch("/api/guest/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(toImportPayload(data)),
        });
        if (!res.ok) throw new Error(`가져오기 실패: ${res.status}`);
        const result = (await res.json()) as { status: "imported" | "already_imported"; taskCount: number };
        clearImported(data);
        if (result.status === "imported") {
          toast(`${result.taskCount}개 기록을 계정으로 옮겼어요.`);
        }
        void mutate(() => true);
      } catch {
        toast.error("기록을 계정으로 옮기지 못했어요. 화면을 다시 열면 다시 시도해요.");
      }
    })();
  }, []);

  return null;
}
