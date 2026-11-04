// @vitest-environment node
import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { compare } from "bcryptjs";
import { makeTestDb, type TestDb } from "@/test/db";
import { users } from "@/db/schema";
import type { Db } from "@/db";
import { resetUserPassword, verifyUserPassword } from "./reset-password";

describe("resetUserPassword", () => {
  let db: TestDb;
  beforeEach(async () => {
    const made = await makeTestDb();
    db = made.db;
    await db.insert(users).values({
      email: "exist@example.com",
      name: "기존유저",
      passwordHash: "OLD-HASH-PLACEHOLDER",
    });
  });

  const reset = (email: string, pw: string) =>
    resetUserPassword(db as unknown as Db, email, pw);

  async function storedHash(email: string): Promise<string> {
    const [u] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return u.passwordHash as string; // 스키마상 nullable이나 이 describe의 시드 행은 항상 값이 있다
  }

  // [Happy] 존재하는 계정 재설정 → {id,email} 반환 + 새 해시로 compare 성공 + 기존 해시 대체
  it("[Happy] 재설정 → {id,email} + 새 비번 compare 성공", async () => {
    const res = await reset("exist@example.com", "newSecret123");
    expect(res.email).toBe("exist@example.com");
    expect(typeof res.id).toBe("string");

    const h = await storedHash("exist@example.com");
    expect(h).not.toBe("OLD-HASH-PLACEHOLDER"); // 교체됨
    expect(await compare("newSecret123", h)).toBe(true); // 새 비번으로 로그인 가능
  });

  // [Security] 평문/해시 누출 없음 — 반환값에 해시·평문 없음 + 저장값은 평문이 아닌 해시
  it("[Security] 평문·해시 누출 없음", async () => {
    const res = await reset("exist@example.com", "topSecretPw99");
    // 반환값에 passwordHash 키·평문 미포함
    expect(res).not.toHaveProperty("passwordHash");
    expect(JSON.stringify(res)).not.toContain("topSecretPw99");
    // 저장값은 평문이 아니라 bcrypt 해시
    const h = await storedHash("exist@example.com");
    expect(h).not.toBe("topSecretPw99");
    expect(h).not.toContain("topSecretPw99");
    expect(h.startsWith("$2")).toBe(true); // bcrypt 해시 포맷
  });

  // [Boundary] 대소문자/공백 변종 → 정규화 후 올바른 계정 재설정
  it("[Boundary] 변종 이메일 → 정규화 매칭", async () => {
    const res = await reset("  EXIST@Example.COM  ", "anotherPw123");
    expect(res.email).toBe("exist@example.com");
    expect(await compare("anotherPw123", await storedHash("exist@example.com"))).toBe(true);
  });

  // [Error] 없는 계정 → throw (없는 계정 재설정 불가), 평문 미포함
  it("[Error] 없는 계정 → throw + 평문 미노출", async () => {
    await expect(reset("nobody@example.com", "whatever123")).rejects.toThrow(/계정을 찾을 수 없/);
    await expect(reset("nobody@example.com", "whatever123")).rejects.not.toThrow(/whatever123/);
  });

  // [Error] UPDATE 실패(조회는 성공) → 에러 전파 (find-user의 brokenDb 테스트와 대칭)
  it("[Error] UPDATE 실패 → 전파", async () => {
    const brokenUpdateDb = {
      select: () => ({
        from: () => ({
          where: () => ({ limit: () => Promise.resolve([{ id: "id-1", email: "exist@example.com" }]) }),
        }),
      }),
      update: () => ({
        set: () => ({ where: () => Promise.reject(new Error("update failed")) }),
      }),
    } as unknown as Db;
    await expect(
      resetUserPassword(brokenUpdateDb, "exist@example.com", "newpassword12"),
    ).rejects.toThrow("update failed");
  });
});

describe("verifyUserPassword", () => {
  let db: TestDb;
  beforeEach(async () => {
    const made = await makeTestDb();
    db = made.db;
    await db.insert(users).values({
      email: "exist@example.com",
      name: "기존",
      passwordHash: "OLD-HASH-PLACEHOLDER",
    });
  });
  const dbq = () => db as unknown as Db;

  // [Happy] 재설정한 비번으로 검증 → true (실제 bcrypt 해시 재조회+compare)
  it("[Happy] 올바른 비번 → true", async () => {
    await resetUserPassword(dbq(), "exist@example.com", "knownPw1234");
    expect(await verifyUserPassword(dbq(), "exist@example.com", "knownPw1234")).toBe(true);
  });

  // [Boundary] 틀린 비번 → false
  it("[Boundary] 틀린 비번 → false", async () => {
    await resetUserPassword(dbq(), "exist@example.com", "knownPw1234");
    expect(await verifyUserPassword(dbq(), "exist@example.com", "wrongPw9999")).toBe(false);
  });

  // [Boundary] 없는 계정 → false (throw 아님)
  it("[Boundary] 없는 계정 → false", async () => {
    expect(await verifyUserPassword(dbq(), "nobody@example.com", "anything12")).toBe(false);
  });

  // [Boundary] 대소문자/공백 변종 → 정규화 후 동일 계정 검증
  it("[Boundary] 변종 이메일 → 정규화 매칭", async () => {
    await resetUserPassword(dbq(), "exist@example.com", "knownPw1234");
    expect(await verifyUserPassword(dbq(), "  EXIST@Example.COM ", "knownPw1234")).toBe(true);
  });

  // [Error] db 에러 → 전파
  it("[Error] db 에러 → 전파", async () => {
    const brokenDb = {
      select: () => ({
        from: () => ({
          where: () => ({ limit: () => Promise.reject(new Error("db down")) }),
        }),
      }),
    } as unknown as Db;
    await expect(verifyUserPassword(brokenDb, "x@e.com", "pw")).rejects.toThrow("db down");
  });

  // [Error] password_hash가 NULL인 행(카카오 등 비밀번호 없는 계정) → compare 없이 false
  it("[Error] verifyUserPassword — 해시가 NULL이면 false", async () => {
    await db.insert(users).values({ email: "nohash@example.com", name: "해시없음" });
    expect(await verifyUserPassword(dbq(), "nohash@example.com", "anything12")).toBe(false);
  });
});
