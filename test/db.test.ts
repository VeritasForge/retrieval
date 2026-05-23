import { describe, it, expect } from "vitest";
import { makeTestDb } from "./db";
import { users } from "@/db/schema";

describe("makeTestDb (PGLite 테스트 인프라)", () => {
  // [Happy] 마이그레이션 적용 후 insert/select 동작
  it("[Happy] 스키마 마이그레이션 후 insert/select가 동작한다", async () => {
    const { db } = await makeTestDb();
    await db.insert(users).values({
      email: "a@test.com",
      name: "테스터",
      passwordHash: "x",
    });
    const rows = await db.select().from(users);
    expect(rows).toHaveLength(1);
    expect(rows[0].email).toBe("a@test.com");
  });

  // [Boundary] 서로 다른 인스턴스는 데이터가 격리됨 (병렬 안전성)
  it("[Boundary] 인스턴스 간 데이터가 격리된다", async () => {
    const a = await makeTestDb();
    const b = await makeTestDb();
    await a.db.insert(users).values({
      email: "a@test.com",
      name: "A",
      passwordHash: "x",
    });
    const bRows = await b.db.select().from(users);
    expect(bRows).toHaveLength(0);
  });

  // [Error] unique 제약 위반 시 throw (PGLite가 진짜 pg 제약을 강제)
  it("[Error] 중복 email insert 시 unique 제약으로 throw", async () => {
    const { db } = await makeTestDb();
    const row = { email: "dup@test.com", name: "D", passwordHash: "x" };
    await db.insert(users).values(row);
    await expect(db.insert(users).values(row)).rejects.toThrow();
  });
});
