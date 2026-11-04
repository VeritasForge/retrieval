// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

// auth() 모킹 — next-auth 세션을 주입해 인증/미인증 분기를 제어한다.
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

import { getAuthUserId, unauthorized } from "./auth-utils";
import { auth } from "@/lib/auth";

const mockedAuth = vi.mocked(auth);

describe("getAuthUserId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ───────────────────────── [Happy] ─────────────────────────
  it("[Happy] 세션에 user.id가 있으면 그 id를 반환", async () => {
    // next-auth Session 타입을 충족하기 위한 최소 객체
    mockedAuth.mockResolvedValue({
      user: { id: "user-123" },
      expires: "2099-01-01",
    } as never);

    const result = await getAuthUserId();
    expect(result).toBe("user-123");
  });

  // ──────────────────────── [Boundary] ────────────────────────
  // session 자체가 null (미인증) → ?? null
  it("[Boundary] 세션이 null이면 null 반환", async () => {
    mockedAuth.mockResolvedValue(null as never);

    const result = await getAuthUserId();
    expect(result).toBeNull();
  });

  // session은 있으나 user가 없음 → session?.user?.id 옵셔널 체인 단락
  it("[Boundary] 세션은 있으나 user가 없으면 null 반환", async () => {
    mockedAuth.mockResolvedValue({ expires: "2099-01-01" } as never);

    const result = await getAuthUserId();
    expect(result).toBeNull();
  });

  // user는 있으나 id가 없음(undefined) → ?? null 폴백
  it("[Boundary] user는 있으나 id가 undefined면 null 반환", async () => {
    mockedAuth.mockResolvedValue({
      user: { name: "이름만 있음" },
      expires: "2099-01-01",
    } as never);

    const result = await getAuthUserId();
    expect(result).toBeNull();
  });

  // ───────────────────────── [Error] ─────────────────────────
  // auth()가 throw하면 getAuthUserId는 그대로 전파(별도 catch 없음)
  it("[Error] auth()가 throw하면 예외가 그대로 전파된다", async () => {
    mockedAuth.mockRejectedValue(new Error("auth backend down") as never);

    await expect(getAuthUserId()).rejects.toThrow("auth backend down");
  });

  // 소셜 가입 대기 세션은 아직 계정이 없으므로 인증된 사용자로 취급하지 않는다
  it("[Error] 대기 세션(user.id 없음, pendingSocialSignup true) → getAuthUserId() null", async () => {
    mockedAuth.mockResolvedValue({
      user: {},
      pendingSocialSignup: true,
      expires: "2099-01-01",
    } as never);

    const result = await getAuthUserId();
    expect(result).toBeNull();
  });
});

describe("unauthorized", () => {
  // [Happy] 401 + { error: "Unauthorized" } 응답 반환
  it("[Happy] status 401과 Unauthorized 본문을 반환", async () => {
    const res = unauthorized();
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json).toEqual({ error: "Unauthorized" });
  });

  // [Error] 카테고리: unauthorized는 인자/외부 호출/IO 없이 고정 응답만
  // 생성하는 순수 출력 어댑터 — 예외 케이스가 자연 부재
  // (CLAUDE.md 단순 보관/순수 출력 어댑터 예외 조항).
});
