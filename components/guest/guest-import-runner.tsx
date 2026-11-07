"use client";

import { useEffect, useRef } from "react";
import { mutate } from "swr";
import { toast } from "sonner";
import { clearGuestData, hasGuestRecords, peekGuestData } from "@/lib/guest/store";
import { toImportPayload } from "@/lib/guest/payload";

// 로그인한 상태로 화면이 열릴 때, 이 기기에 남은 게스트 기록을 계정으로 옮긴다(화면 없음).
// 지우는 시점: 서버가 성공을 응답한 뒤에만. 실패하면 남겨 두어 다음에 화면을 열 때 다시 시도한다.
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
        clearGuestData();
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
