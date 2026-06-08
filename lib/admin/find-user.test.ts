// @vitest-environment node
import { describe, it, expect, beforeEach } from "vitest";
import { makeTestDb, type TestDb } from "@/test/db";
import { users } from "@/db/schema";
import type { Db } from "@/db";
import { findUserByEmail, findUserWithKeyFallback } from "./find-user";

describe("findUserByEmail", () => {
  let db: TestDb;
  beforeEach(async () => {
    const made = await makeTestDb();
    db = made.db;
    await db.insert(users).values({
      email: "exist@example.com",
      name: "기존유저",
      passwordHash: "hashed-secret-do-not-leak",
    });
  });

  // seed-defaults.test.ts:165 선례 — pglite db를 코어의 Db|Tx로 캐스트 주입
  const find = (email: string) => findUserByEmail(db as unknown as Db, email);

  // [Happy] 존재 → view 반환 + passwordHash 미포함
  it("[Happy] 존재 → view 반환, passwordHash 절대 미포함", async () => {
    const v = await find("exist@example.com");
    expect(v).not.toBeNull();
    expect(v?.email).toBe("exist@example.com");
    expect(v?.name).toBe("기존유저");
    expect(typeof v?.id).toBe("string");
    expect(v).not.toHaveProperty("passwordHash");
    expect(JSON.stringify(v)).not.toContain("hashed-secret-do-not-leak");
  });

  // [Boundary] 대소문자/공백 변종 → storage 정규화 후 매칭
  it("[Boundary] 대소문자·공백 변종 → 정규화 매칭", async () => {
    const v = await find("  EXIST@Example.COM  ");
    expect(v?.email).toBe("exist@example.com");
  });

  // [Boundary] 없는 이메일 → null
  it("[Boundary] 없음 → null", async () => {
    expect(await find("nobody@example.com")).toBeNull();
  });

  // [Error] DB 에러 → 전파(삼키지 않음)
  it("[Error] db 에러 → 전파", async () => {
    const brokenDb = {
      select: () => ({
        from: () => ({
          where: () => ({ limit: () => Promise.reject(new Error("db down")) }),
        }),
      }),
    } as unknown as Db;
    await expect(findUserByEmail(brokenDb, "x@e.com")).rejects.toThrow("db down");
  });
});

describe("findUserWithKeyFallback", () => {
  let db: TestDb;
  beforeEach(async () => {
    const made = await makeTestDb();
    db = made.db;
    await db.insert(users).values([
      { email: "exist@example.com", name: "기존", passwordHash: "h1" },
      // gmail key-canonical 형태로 저장된 계정 (점/별칭 없는 정규형)
      { email: "foobar@gmail.com", name: "지메일", passwordHash: "h2" },
    ]);
  });
  const f = (email: string) => findUserWithKeyFallback(db as unknown as Db, email);

  // [Happy] storage exact 매칭 → {exact, hint:null}
  it("[Happy] exact 매칭 → exact 반환, hint 없음", async () => {
    const r = await f("exist@example.com");
    expect(r.exact?.email).toBe("exist@example.com");
    expect(r.hint).toBeNull();
  });

  // [Boundary] storage 미스 + gmail 변종 → key-form 2차 조회로 hint
  it("[Boundary] gmail 점/별칭 변종 입력 → key-form hint", async () => {
    const r = await f("Foo.Bar+tag@gmail.com"); // storage "foo.bar+tag@gmail.com" 미스 → key "foobar@gmail.com" 히트
    expect(r.exact).toBeNull();
    expect(r.hint?.email).toBe("foobar@gmail.com");
  });

  // [Boundary] non-gmail 미스 (keyForm==storageForm) → 2차 조회 없음, 둘 다 null
  it("[Boundary] non-gmail 미스 → exact·hint 모두 null", async () => {
    const r = await f("nobody@example.com");
    expect(r.exact).toBeNull();
    expect(r.hint).toBeNull();
  });

  // [Boundary] gmail 변종이지만 key-form도 미스 → 둘 다 null
  it("[Boundary] gmail 변종 + key-form도 미스 → 둘 다 null", async () => {
    const r = await f("Ghost.X+z@gmail.com");
    expect(r.exact).toBeNull();
    expect(r.hint).toBeNull();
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
    await expect(findUserWithKeyFallback(brokenDb, "x@e.com")).rejects.toThrow("db down");
  });
});
