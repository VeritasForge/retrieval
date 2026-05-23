import { vi } from "vitest";

/**
 * route 핸들러는 `@/lib/auth-utils`의 `getAuthUserId`로 세션 사용자 ID를 얻는다.
 * 테스트에서 이 의존성을 mock으로 대체하기 위한 재사용 헬퍼 (rule of three —
 * categories/strategies/signup 등 다수 route 테스트가 동일 mock을 반복하므로 추출).
 *
 * ## vi.mock hoisting 제약과 해결
 *
 * `vi.mock(path, factory)`는 파일 최상단으로 hoisting되어 일반 `import`보다 먼저
 * 실행된다. 따라서 factory가 일반 import 바인딩(예: 이 헬퍼를 그냥 import한 값)을
 * 참조하면 "Cannot access before initialization"이 난다.
 *
 * `vi.hoisted(fn)`의 반환값은 hoisting된 factory보다 먼저 평가되므로 factory가
 * 안전하게 참조할 수 있다. 단, hoisted 콜백 자체도 일반 import보다 먼저 실행되므로
 * 이 헬퍼를 콜백 안에서 **동적 import**로 가져와야 한다 (정적 import 바인딩은 아직
 * 초기화 전):
 *
 * ```ts
 * // 1) hoisted 블록에서 mock 컨트롤러 생성 (헬퍼는 동적 import)
 * const auth = await vi.hoisted(async () => {
 *   const { createAuthMock } = await import("@/test/auth");
 *   return createAuthMock();
 * });
 *
 * // 2) factory로 모듈 대체
 * vi.mock("@/lib/auth-utils", () => auth.module);
 *
 * // 3) 테스트별 반환값 주입
 * beforeEach(() => auth.reset());
 * it(..., () => { auth.setUserId("user-1"); ... });
 * it("[Error] 미인증", () => { auth.setUserId(null); ... });
 * ```
 */
export function createAuthMock() {
  const getAuthUserId = vi.fn<() => Promise<string | null>>();
  return {
    /** `vi.mock("@/lib/auth-utils", () => auth.module)` 형태로 그대로 반환. */
    module: {
      getAuthUserId,
      unauthorized: () =>
        new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
    },
    /** 다음 핸들러 호출이 반환할 인증 사용자 ID (`null`이면 미인증). */
    setUserId(userId: string | null) {
      getAuthUserId.mockResolvedValue(userId);
    },
    /** mock 호출 기록 초기화 (beforeEach 용). */
    reset() {
      getAuthUserId.mockReset();
    },
  };
}
