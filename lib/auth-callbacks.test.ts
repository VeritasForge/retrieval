// @vitest-environment node
import { describe, it, expect } from "vitest";
import type { Session, User } from "next-auth";
import type { JWT } from "next-auth/jwt";
import { jwtCallback, sessionCallback } from "./auth-callbacks";

describe("jwtCallback", () => {
  // [Happy] 최초 로그인(user 존재) → token에 user.id 스탬프
  it("[Happy] user가 있으면 token.id에 user.id를 스탬프", () => {
    const token = {} as JWT;
    const user = { id: "user-42" } as User;

    const result = jwtCallback({ token, user });

    expect(result.id).toBe("user-42");
    // 동일 객체를 변형 후 반환 (NextAuth 인라인 콜백과 동일 동작)
    expect(result).toBe(token);
  });

  // [Boundary] user 부재(후속 요청) → token 그대로 통과, id 유지
  it("[Boundary] user가 없으면 기존 token을 변경 없이 반환", () => {
    const token = { id: "existing-id", sub: "abc" } as JWT;

    const result = jwtCallback({ token });

    expect(result.id).toBe("existing-id");
    expect(result).toBe(token);
  });

  // [Boundary] user가 null(falsy) → 스탬프 안 함, token 그대로
  it("[Boundary] user가 null이면 token을 변경하지 않음", () => {
    const token = {} as JWT;

    const result = jwtCallback({ token, user: null });

    expect(result.id).toBeUndefined();
    expect(result).toBe(token);
  });

  // [Error] 외부 호출/IO 부재로 예외 케이스 없음 (순수 객체 변형 함수) — CLAUDE.md 단순 Task 예외 조항
});

describe("sessionCallback", () => {
  // [Happy] token.id → session.user.id 매핑
  it("[Happy] token.id를 session.user.id로 매핑", () => {
    const session = { user: { id: "" } } as Session;
    const token = { id: "user-7" } as JWT;

    const result = sessionCallback({ session, token });

    expect(result.user.id).toBe("user-7");
    expect(result).toBe(session);
  });

  // [Boundary] token.id 부재 → session.user.id가 undefined로 매핑 (as string 캐스팅, 런타임 그대로 통과)
  it("[Boundary] token.id가 없으면 session.user.id는 undefined", () => {
    const session = { user: { id: "old" } } as Session;
    const token = {} as JWT;

    const result = sessionCallback({ session, token });

    expect(result.user.id).toBeUndefined();
    expect(result).toBe(session);
  });

  // [Happy] 소셜 가입 대기 토큰 → 대기 플래그만 노출, 회원번호는 session에 넣지 않는다
  it("[Happy] pendingSocial 있는 토큰 → pendingSocialSignup true, user.id undefined, session에 providerAccountId 문자열이 어디에도 없음(JSON.stringify 검사)", () => {
    const session = { user: { id: "" }, expires: "2099-01-01" } as Session;
    const token = {
      sub: "4123",
      pendingSocial: { provider: "kakao", providerAccountId: "4123" },
    } as JWT;

    const result = sessionCallback({ session, token });

    expect(result.pendingSocialSignup).toBe(true);
    expect(result.user.id).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain("4123");
  });

  // [Boundary] 정식 토큰 → 대기 플래그 false
  it("[Boundary] 정식 토큰 → pendingSocialSignup false", () => {
    const session = { user: { id: "" }, expires: "2099-01-01" } as Session;
    const token = { sub: "user-7", id: "user-7" } as JWT;

    const result = sessionCallback({ session, token });

    expect(result.pendingSocialSignup).toBe(false);
    expect(result.user.id).toBe("user-7");
  });

  // [Error] 외부 호출/IO 부재로 예외 케이스 없음 (순수 객체 매핑 함수) — CLAUDE.md 단순 Task 예외 조항
});
