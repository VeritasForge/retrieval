"use client";

import { createContext, useContext } from "react";
import { setGuestMode } from "@/lib/api-client";

const GuestModeContext = createContext(false);

export function GuestModeProvider({
  isGuest,
  children,
}: {
  isGuest: boolean;
  children: React.ReactNode;
}) {
  // 자식의 데이터 요청(effect)보다 먼저 모드가 정해지도록 렌더 중에 설정한다.
  setGuestMode(isGuest);
  return <GuestModeContext.Provider value={isGuest}>{children}</GuestModeContext.Provider>;
}

export function useIsGuest(): boolean {
  return useContext(GuestModeContext);
}
