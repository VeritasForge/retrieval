// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { renderHook } from "@testing-library/react";
import { useLoginHints } from "./use-login-hints";

/** 테스트 간 누수를 막기 위해 쿠키와 쿼리스트링을 초기화한다. */
function resetBrowserState() {
  document.cookie = "last-login-method=; max-age=0; path=/";
  window.history.replaceState(null, "", "/");
}

describe("useLoginHints", () => {
  afterEach(resetBrowserState);

  // [Happy] 쿠키 last-login-method=kakao → lastMethod "kakao"
  it("[Happy] 쿠키 kakao → lastMethod kakao, 오류 없음", () => {
    document.cookie = "last-login-method=kakao; path=/";
    const { result } = renderHook(() => useLoginHints());
    expect(result.current).toEqual({ lastMethod: "kakao", hasAuthError: false });
  });

  // [Happy] 쿠키 값 email → lastMethod "email"
  it("[Happy] 쿠키 email → lastMethod email", () => {
    document.cookie = "last-login-method=email; path=/";
    const { result } = renderHook(() => useLoginHints());
    expect(result.current.lastMethod).toBe("email");
  });

  // [Boundary] 쿠키 없음 → null
  it("[Boundary] 쿠키 없음 → lastMethod null", () => {
    const { result } = renderHook(() => useLoginHints());
    expect(result.current).toEqual({ lastMethod: null, hasAuthError: false });
  });

  // [Boundary] 알 수 없는 쿠키 값 → null (조작된 값은 배지를 띄우지 않는다)
  it("[Boundary] 알 수 없는 쿠키 값 → lastMethod null", () => {
    document.cookie = "last-login-method=google; path=/";
    const { result } = renderHook(() => useLoginHints());
    expect(result.current.lastMethod).toBeNull();
  });

  // [Happy] ?error=OAuthCallbackError → hasAuthError true
  it("[Happy] ?error=OAuthCallbackError → hasAuthError true", () => {
    window.history.replaceState(null, "", "/login?error=OAuthCallbackError");
    const { result } = renderHook(() => useLoginHints());
    expect(result.current.hasAuthError).toBe(true);
  });

  // [Boundary] error 외 파라미터만 있으면 오류 아님
  it("[Boundary] error 파라미터 없음 → hasAuthError false", () => {
    window.history.replaceState(null, "", "/login?foo=bar");
    const { result } = renderHook(() => useLoginHints());
    expect(result.current.hasAuthError).toBe(false);
  });

  // [Boundary] 빈 error 값(?error=)도 오류 아님 — 실패 문구는 실제 코드가 있을 때만
  it("[Boundary] ?error= (빈 값) → hasAuthError false", () => {
    window.history.replaceState(null, "", "/login?error=");
    const { result } = renderHook(() => useLoginHints());
    expect(result.current.hasAuthError).toBe(false);
  });

  // [Boundary] 같은 입력으로 리렌더해도 같은 값을 돌려준다 (snapshot 안정성 → 무한 렌더 방지)
  it("[Boundary] 리렌더 시 값이 유지된다", () => {
    document.cookie = "last-login-method=kakao; path=/";
    const { result, rerender } = renderHook(() => useLoginHints());
    rerender();
    expect(result.current.lastMethod).toBe("kakao");
  });

  // [Boundary] 서버 렌더/하이드레이션 snapshot — 쿠키·쿼리가 있어도 "힌트 없음"으로 시작한다
  it("[Boundary] 서버 렌더에서는 쿠키·error가 있어도 힌트 없음", () => {
    document.cookie = "last-login-method=kakao; path=/";
    window.history.replaceState(null, "", "/login?error=OAuthCallbackError");
    function Probe() {
      const { lastMethod, hasAuthError } = useLoginHints();
      return createElement("span", null, `${lastMethod}|${hasAuthError}`);
    }
    expect(renderToString(createElement(Probe))).toContain("null|false");
  });
});
