// @vitest-environment node
import { describe, it, expect, vi } from "vitest";

// next-auth `auth(callback)`는 callback을 미들웨어로 감싼다. 테스트에서는 callback을
// 그대로 반환하도록 mock해 라우팅 분기 로직을 직접 호출한다.
vi.mock("@/lib/auth", () => ({
  auth: <T>(handler: T) => handler,
}));

import { proxy, config } from "./proxy";

type ProxyReq = {
  auth: unknown;
  nextUrl: URL;
};

function makeReq(path: string, loggedIn: boolean): ProxyReq {
  return {
    auth: loggedIn ? { user: { id: "u1" } } : null,
    nextUrl: new URL(`http://localhost${path}`),
  };
}

// proxy는 NextAuth가 주입하는 req 형태(auth + nextUrl)만 사용 → 최소 객체로 호출.
const run = (req: ProxyReq) => (proxy as unknown as (r: ProxyReq) => Response | undefined)(req);

describe("proxy (auth middleware)", () => {
  // [Happy] 로그인 상태로 보호된 페이지 접근 → 통과 (undefined 반환 = 다음으로 진행)
  it("[Happy] 로그인 + 보호 페이지 → undefined (통과)", () => {
    const result = run(makeReq("/", true));
    expect(result).toBeUndefined();
  });

  // [Happy] 로그인 상태로 /login 접근 → / 로 리다이렉트
  it("[Happy] 로그인 + /login → / 리다이렉트", () => {
    const result = run(makeReq("/login", true));
    expect(result).toBeInstanceOf(Response);
    expect(result?.headers.get("location")).toBe("http://localhost/");
  });

  // [Boundary] 비로그인 + /signup (auth 페이지) → 통과 (undefined)
  it("[Boundary] 비로그인 + /signup → undefined (통과)", () => {
    const result = run(makeReq("/signup", false));
    expect(result).toBeUndefined();
  });

  // [Boundary] 비로그인 + /login → 통과 (undefined)
  it("[Boundary] 비로그인 + /login → undefined (통과)", () => {
    const result = run(makeReq("/login", false));
    expect(result).toBeUndefined();
  });

  // [Error] 비로그인 + 보호 페이지 → /login 리다이렉트
  it("[Error] 비로그인 + 보호 페이지 → /login 리다이렉트", () => {
    const result = run(makeReq("/settings", false));
    expect(result).toBeInstanceOf(Response);
    expect(result?.headers.get("location")).toBe("http://localhost/login");
  });

  // [Boundary] config matcher export 검증 (api/_next/static 등 제외 패턴)
  it("[Boundary] config.matcher가 정적 자원/ api 제외 패턴을 포함", () => {
    expect(config.matcher).toEqual([
      "/((?!api|_next/static|_next/image|favicon.ico).*)",
    ]);
  });
});
