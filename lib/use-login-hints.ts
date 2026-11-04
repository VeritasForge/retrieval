"use client";

import { useSyncExternalStore } from "react";
import { parseLastLoginMethod, type LoginMethod } from "@/lib/last-login";

// 쿠키와 쿼리스트링은 페이지가 열려 있는 동안 바뀌지 않는다(로그인은 전체 페이지 이동으로 끝난다).
// 구독할 이벤트가 없으므로 아무것도 하지 않는 subscribe를 모듈 상수로 둔다.
const subscribe = () => () => {};

// snapshot은 원시값(string | boolean)이라 매 렌더 같은 값이 비교된다 → 무한 렌더 없음.
// 서버/하이드레이션 snapshot은 "힌트 없음"이고, 하이드레이션 직후 클라이언트 값으로 한 번 갱신된다.
function getLastMethodSnapshot(): LoginMethod | "" {
  return parseLastLoginMethod(document.cookie) ?? "";
}
const getServerLastMethodSnapshot = (): LoginMethod | "" => "";

function getAuthErrorSnapshot(): boolean {
  return Boolean(new URLSearchParams(window.location.search).get("error"));
}
const getServerAuthErrorSnapshot = () => false;

export function useLoginHints(): { lastMethod: LoginMethod | null; hasAuthError: boolean } {
  const lastMethod = useSyncExternalStore(
    subscribe,
    getLastMethodSnapshot,
    getServerLastMethodSnapshot
  );
  const hasAuthError = useSyncExternalStore(
    subscribe,
    getAuthErrorSnapshot,
    getServerAuthErrorSnapshot
  );
  return { lastMethod: lastMethod || null, hasAuthError };
}
