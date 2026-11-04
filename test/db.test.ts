import { describe, it, expect } from "vitest";
import { makeTestDb } from "./db";
import { users, userIdentities } from "@/db/schema";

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

  // [Happy] 서로 다른 인스턴스는 데이터가 격리된다 (A엔 1행 / B엔 0행 — 양쪽 모두 검증)
  it("[Happy] 인스턴스 간 데이터가 격리된다", async () => {
    const a = await makeTestDb();
    const b = await makeTestDb();
    await a.db.insert(users).values({
      email: "a@test.com",
      name: "A",
      passwordHash: "x",
    });
    const aRows = await a.db.select().from(users);
    const bRows = await b.db.select().from(users);
    expect(aRows).toHaveLength(1); // A는 자기 insert를 본다 (insert가 실제로 기록됨)
    expect(bRows).toHaveLength(0); // B는 A의 데이터를 못 본다 (격리)
  });

  // [Boundary] insert 전 빈 테이블 select는 빈 배열을 반환한다 (zero-row 경계)
  it("[Boundary] insert 전 빈 테이블 select는 []를 반환한다", async () => {
    const { db } = await makeTestDb();
    const rows = await db.select().from(users);
    expect(rows).toEqual([]);
  });

  // [Error] unique 제약 위반 시 throw (PGLite가 진짜 pg 제약을 강제)
  // drizzle은 원본 pg 에러를 "Failed query…"로 래핑하므로 메시지 매칭 대신
  // "중복이 실제로 막혀 1행만 남는다"는 결과 상태로 unique 제약 작동을 검증한다.
  it("[Error] 중복 email insert 시 unique 제약으로 throw하고 중복이 막힌다", async () => {
    const { db } = await makeTestDb();
    const row = { email: "dup@test.com", name: "D", passwordHash: "x" };
    await db.insert(users).values(row); // 첫 insert는 성공
    await expect(db.insert(users).values(row)).rejects.toThrow(); // 재삽입은 throw
    const rows = await db.select().from(users);
    expect(rows).toHaveLength(1); // unique 제약이 중복을 막아 1행만 남음
  });

  // [Happy] 카카오 사용자: email·passwordHash 없이 생성. email NULL끼리는 unique 충돌이 없다.
  it("[Happy] email·passwordHash 없이 사용자를 만들 수 있다 (카카오 사용자)", async () => {
    const { db } = await makeTestDb();
    await db.insert(users).values({ name: "카카오1" });
    await db.insert(users).values({ name: "카카오2" }); // email NULL끼리 unique 충돌 없음
    expect(await db.select().from(users)).toHaveLength(2);
  });

  // [Boundary] 같은 소셜 계정은 한 번만 연결된다 (복합 PK)
  it("[Boundary] 같은 (provider, providerAccountId)는 두 번 저장되지 않는다", async () => {
    const { db } = await makeTestDb();
    const [u] = await db.insert(users).values({ name: "A" }).returning();
    await db.insert(userIdentities).values({ userId: u.id, provider: "kakao", providerAccountId: "1" });
    await expect(
      db.insert(userIdentities).values({ userId: u.id, provider: "kakao", providerAccountId: "1" }),
    ).rejects.toThrow();
  });

  // [Boundary] drizzle 스냅샷이 추적하지 않는 수동 expression index가 새 마이그레이션 이후에도 남아 있다
  it("[Boundary] 수동 관리 index users_email_lower_idx가 유지된다", async () => {
    const { client } = await makeTestDb();
    const r = await client.query("select indexname from pg_indexes where indexname = 'users_email_lower_idx'");
    expect(r.rows).toHaveLength(1);
  });
});
