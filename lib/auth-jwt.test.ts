// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Account, User } from "next-auth";
import type { JWT } from "next-auth/jwt";

// db: 실제 연결을 막는다. 조회 결과는 findUserByIdentity 모킹으로 제어한다.
vi.mock("@/db", () => ({ db: {} }));

vi.mock("@/lib/social-users", () => ({
  findUserByIdentity: vi.fn(),
}));

// 쿠키 쓰기(next/headers)는 요청 컨텍스트가 필요하므로 모킹한다.
vi.mock("@/lib/last-login-server", () => ({
  recordLastLoginMethod: vi.fn(),
}));

import { authJwtCallback } from "./auth-jwt";
import { findUserByIdentity } from "@/lib/social-users";
import { recordLastLoginMethod } from "@/lib/last-login-server";

const mockedFind = vi.mocked(findUserByIdentity);
const mockedRecord = vi.mocked(recordLastLoginMethod);

// Auth.js가 OAuth 로그인 직후 넘기는 기본 토큰(카카오 프로필 매핑 결과)
function kakaoDefaultToken(): JWT {
  return {
    name: "카카오닉네임",
    email: "kakao@example.com",
    picture: "https://example.com/p.png",
    sub: "auth-js-generated",
  } as JWT;
}

function kakaoAccount(providerAccountId = "4123"): Account {
  return {
    type: "oauth",
    provider: "kakao",
    providerAccountId,
  } as Account;
}

const kakaoUser = { id: "auth-js-generated", name: "카카오닉네임" } as User;

describe("authJwtCallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ───────────────────────── [Happy] ─────────────────────────
  it("[Happy] 카카오 재방문 → { sub: uid, id: uid, name: DB 이름 }이고 카카오 프로필(email·picture·닉네임)이 없다", async () => {
    mockedFind.mockResolvedValue({ id: "uid-1", name: "철수" });

    const result = await authJwtCallback({
      token: kakaoDefaultToken(),
      user: kakaoUser,
      account: kakaoAccount(),
    });

    // name은 우리 DB에 사용자가 입력한 이름("철수")이고 카카오 닉네임이 아니다
    expect(result).toEqual({ sub: "uid-1", id: "uid-1", name: "철수" });
    expect(result.name).not.toBe("카카오닉네임");
    expect(result).not.toHaveProperty("email");
    expect(result).not.toHaveProperty("picture");
    expect(mockedFind).toHaveBeenCalledWith(expect.anything(), {
      provider: "kakao",
      providerAccountId: "4123",
    });
  });

  it("[Happy] 카카오 첫 방문 → id 없음, pendingSocial = { provider: \"kakao\", providerAccountId: \"4123\" }, sub = \"4123\"", async () => {
    mockedFind.mockResolvedValue(null);

    const result = await authJwtCallback({
      token: kakaoDefaultToken(),
      user: kakaoUser,
      account: kakaoAccount("4123"),
    });

    expect(result).toEqual({
      sub: "4123",
      pendingSocial: { provider: "kakao", providerAccountId: "4123" },
    });
    expect(result).not.toHaveProperty("id");
    expect(result).not.toHaveProperty("name");
    expect(result).not.toHaveProperty("email");
    expect(result).not.toHaveProperty("picture");
  });

  it("[Happy] 카카오 로그인 → recordLastLoginMethod(\"kakao\") 1회", async () => {
    mockedFind.mockResolvedValue({ id: "uid-1", name: "철수" });

    await authJwtCallback({
      token: kakaoDefaultToken(),
      user: kakaoUser,
      account: kakaoAccount(),
    });

    expect(mockedRecord).toHaveBeenCalledTimes(1);
    expect(mockedRecord).toHaveBeenCalledWith("kakao");
  });

  it("[Happy] 이메일 로그인(account.provider \"credentials\", type \"credentials\") → token.id = user.id, recordLastLoginMethod(\"email\") 1회", async () => {
    const result = await authJwtCallback({
      token: {} as JWT,
      user: { id: "user-42" } as User,
      account: {
        type: "credentials",
        provider: "credentials",
        providerAccountId: "user-42",
      } as Account,
    });

    expect(result.id).toBe("user-42");
    expect(mockedRecord).toHaveBeenCalledTimes(1);
    expect(mockedRecord).toHaveBeenCalledWith("email");
    expect(mockedFind).not.toHaveBeenCalled();
  });

  // ──────────────────────── [Boundary] ────────────────────────
  it("[Boundary] user 없음(세션 읽기) → 입력 token 그대로, recordLastLoginMethod 호출 없음", async () => {
    const token = { sub: "uid-1", id: "uid-1" } as JWT;

    const result = await authJwtCallback({ token });

    expect(result).toBe(token);
    expect(result).toEqual({ sub: "uid-1", id: "uid-1" });
    expect(mockedRecord).not.toHaveBeenCalled();
    expect(mockedFind).not.toHaveBeenCalled();
  });

  // ───────────────────────── [Error] ─────────────────────────
  it("[Error] oauth인데 목록에 없는 provider(\"google\") → throw", async () => {
    await expect(
      authJwtCallback({
        token: kakaoDefaultToken(),
        user: kakaoUser,
        account: {
          type: "oauth",
          provider: "google",
          providerAccountId: "g-1",
        } as Account,
      }),
    ).rejects.toThrow();
    expect(mockedRecord).not.toHaveBeenCalled();
    expect(mockedFind).not.toHaveBeenCalled();
  });
  it("[Boundary] account.type이 \"oidc\"인 kakao도 소셜 분기 → 가입 대기 토큰 (이메일 분기로 새지 않는다)", async () => {
    mockedFind.mockResolvedValue(null);

    const result = await authJwtCallback({
      token: kakaoDefaultToken(),
      user: kakaoUser,
      account: { type: "oidc", provider: "kakao", providerAccountId: "4123" } as Account,
    });

    expect(result).toEqual({
      sub: "4123",
      pendingSocial: { provider: "kakao", providerAccountId: "4123" },
    });
    expect(mockedRecord).toHaveBeenCalledWith("kakao");
    expect(mockedRecord).not.toHaveBeenCalledWith("email");
  });

  it("[Error] account.type이 \"oidc\"인데 목록에 없는 provider(\"google\") → throw (이메일 세션을 만들지 않는다)", async () => {
    await expect(
      authJwtCallback({
        token: kakaoDefaultToken(),
        user: kakaoUser,
        account: { type: "oidc", provider: "google", providerAccountId: "g-1" } as Account,
      }),
    ).rejects.toThrow();
    expect(mockedRecord).not.toHaveBeenCalled();
    expect(mockedFind).not.toHaveBeenCalled();
  });

  it("[Security] findUserByIdentity가 params 포함 오류를 던지면 회원번호·params 없는 오류로 다시 던진다", async () => {
    const leaky = Object.assign(
      new Error('Failed query: select ... params: kakao,MEMBER-9981234'),
      { name: "DrizzleQueryError", cause: { code: "57P01" }, params: ["kakao", "MEMBER-9981234"] },
    );
    mockedFind.mockRejectedValue(leaky);

    const err = await authJwtCallback({
      token: kakaoDefaultToken(),
      user: kakaoUser,
      account: kakaoAccount("MEMBER-9981234"),
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(Error);
    const e = err as Error;
    expect(e.message).toContain("DrizzleQueryError");
    expect(e.message).toContain("57P01");
    const dump = e.message + JSON.stringify(e) + String(e.stack) + String(e.cause);
    expect(dump).not.toContain("MEMBER-9981234");
    expect(dump).not.toContain("params");
    expect(e.cause).toBeUndefined();
  });

  it("[Security] findUserByIdentity가 code 없는 오류를 던져도 코드 없이 정리된 오류로 던진다", async () => {
    mockedFind.mockRejectedValue(new Error("boom MEMBER-1"));

    const err = (await authJwtCallback({
      token: kakaoDefaultToken(),
      user: kakaoUser,
      account: kakaoAccount("MEMBER-1"),
    }).catch((e: unknown) => e)) as Error;

    expect(err.message).not.toContain("MEMBER-1");
    expect(err.message).not.toContain("code");
  });
});
