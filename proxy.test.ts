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

// 소셜 가입 대기 세션({ user: {}, pendingSocialSignup: true })과 정식 세션을 만든다.
// 대기 세션은 user.id가 없지만 req.auth는 truthy다.
function makeSessionReq(path: string, session: "none" | "pending" | "full"): ProxyReq {
  const auth =
    session === "none"
      ? null
      : session === "pending"
        ? { user: {}, pendingSocialSignup: true }
        : { user: { id: "u1" }, pendingSocialSignup: false };
  return { auth, nextUrl: new URL(`http://localhost${path}`) };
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

  // [Happy] 비로그인 + 메인 경로 → 게스트 체험을 위해 통과
  it("비로그인 사용자가 메인 경로(/, /statistics 등)에 접근하면 통과한다", () => {
    for (const path of ["/", "/statistics", "/settings"]) {
      expect(run(makeReq(path, false))).toBeUndefined();
    }
  });

  // [Happy] 로그인 + /join → / 리다이렉트 (이미 계정이 있다)
  it("로그인한 사용자가 /join에 접근하면 /로 이동한다", () => {
    const result = run(makeReq("/join", true));
    expect(result?.headers.get("location")).toBe("http://localhost/");
  });

  // [Happy] 비로그인 + /join → 통과
  it("비로그인 사용자는 /join에 접근할 수 있다", () => {
    expect(run(makeReq("/join", false))).toBeUndefined();
  });

  // 세션 상태 x 경로 9칸 (대기 상태를 가장 먼저 검사한다)
  describe("소셜 가입 대기 세션 라우팅 (3 x 3)", () => {
    // [Error] 세션 없음 + /signup/social → /login
    it("[Error] 세션 없음 + /signup/social → /login 리다이렉트", () => {
      const result = run(makeSessionReq("/signup/social", "none"));
      expect(result?.headers.get("location")).toBe("http://localhost/login");
    });

    // [Boundary] 세션 없음 + 로그인·가입 화면 → 통과
    it("[Boundary] 세션 없음 + /login·/signup·/signup/verify → 통과", () => {
      for (const path of ["/login", "/signup", "/signup/verify"]) {
        expect(run(makeSessionReq(path, "none"))).toBeUndefined();
      }
    });

    // [Boundary] 세션 없음 + 메인 경로 → 게스트로 통과
    it("[Boundary] 세션 없음 + / · /settings → 통과 (게스트)", () => {
      for (const path of ["/", "/settings"]) {
        expect(run(makeSessionReq(path, "none"))).toBeUndefined();
      }
    });

    // [Boundary] 대기 + /signup/social → 통과 (무한 redirect 방지)
    it("[Boundary] 대기 + /signup/social → 통과 (무한 redirect 방지)", () => {
      expect(run(makeSessionReq("/signup/social", "pending"))).toBeUndefined();
    });

    // [Boundary] 대기 + 로그인·가입 화면 → /signup/social
    it("[Boundary] 대기 + /login·/signup·/signup/verify → /signup/social 리다이렉트", () => {
      for (const path of ["/login", "/signup", "/signup/verify"]) {
        const result = run(makeSessionReq(path, "pending"));
        expect(result?.headers.get("location")).toBe("http://localhost/signup/social");
      }
    });

    // [Boundary] 대기 + 보호 페이지 → /signup/social
    it("[Boundary] 대기 + / · /settings → /signup/social 리다이렉트", () => {
      for (const path of ["/", "/settings"]) {
        const result = run(makeSessionReq(path, "pending"));
        expect(result?.headers.get("location")).toBe("http://localhost/signup/social");
      }
    });

    // [Boundary] 정식 + /signup/social → /
    it("[Boundary] 정식 + /signup/social → / 리다이렉트", () => {
      const result = run(makeSessionReq("/signup/social", "full"));
      expect(result?.headers.get("location")).toBe("http://localhost/");
    });

    // [Boundary] 정식 + 로그인·가입 화면 → /
    it("[Boundary] 정식 + /login·/signup·/signup/verify → / 리다이렉트", () => {
      for (const path of ["/login", "/signup", "/signup/verify"]) {
        const result = run(makeSessionReq(path, "full"));
        expect(result?.headers.get("location")).toBe("http://localhost/");
      }
    });

    // [Happy] 정식 + 보호 페이지 → 통과
    it("[Happy] 정식 + / · /settings → 통과", () => {
      for (const path of ["/", "/settings"]) {
        expect(run(makeSessionReq(path, "full"))).toBeUndefined();
      }
    });
  });

  // [Boundary] config.matcher는 behavior로 검증: 패턴을 RegExp로 컴파일해
  // 미들웨어가 어떤 경로에 매칭/제외되는지 직접 확인 (snapshot 하드코딩 대신).
  describe("config.matcher (behavior)", () => {
    // matcher는 anchor 없는 path 패턴 → 전체 일치를 위해 ^...$ 로 감싸 RegExp 컴파일.
    const matcher = config.matcher[0];
    const re = new RegExp(`^${matcher}$`);

    // [Boundary] 보호 경로/루트는 매칭됨 → 미들웨어가 실행되어 auth 가드 적용
    it("[Boundary] '/'·보호 경로는 매칭된다 (미들웨어 적용 대상)", () => {
      expect(re.test("/")).toBe(true);
      expect(re.test("/settings")).toBe(true);
      expect(re.test("/login")).toBe(true);
    });

    // [Boundary] api·정적 자원은 제외됨 → 미들웨어가 실행되지 않음
    it("[Boundary] '/api/...'·정적 자원·favicon은 제외된다 (미들웨어 미적용)", () => {
      expect(re.test("/api/foo")).toBe(false);
      expect(re.test("/_next/static/chunk.js")).toBe(false);
      expect(re.test("/_next/image")).toBe(false);
      expect(re.test("/favicon.ico")).toBe(false);
    });
  });
});
