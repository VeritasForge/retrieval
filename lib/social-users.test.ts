// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import { users, categories, strategies, userIdentities } from "@/db/schema";
import type { Db } from "@/db";
import { seedDefaultsForUser } from "@/db/seed-defaults";
import { createSocialUser, findUserByIdentity } from "./social-users";

// 기본은 실제 구현으로 통과시키고, 롤백 테스트에서만 mockRejectedValueOnce로 1회 실패시킨다.
vi.mock("@/db/seed-defaults", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db/seed-defaults")>();
  return { ...actual, seedDefaultsForUser: vi.fn(actual.seedDefaultsForUser) };
});

describe("social-users", () => {
  let db: TestDb;
  let asDb: Db;
  beforeEach(async () => {
    db = (await makeTestDb()).db;
    asDb = db as unknown as Db; // find-user.test.ts 선례 — pglite db를 Db로 캐스트 주입
  });

  const kakao = (providerAccountId: string) => ({ provider: "kakao", providerAccountId });

  it("[Happy] 신규 생성 시 사용자·기본 카테고리 6개·전략 4개·연결이 모두 생긴다", async () => {
    const created = await createSocialUser(asDb, { ...kakao("4123"), name: "철수" });
    const { id } = created;
    expect(created).toEqual({ id, name: "철수" });
    expect((await db.select().from(users).where(eq(users.id, id)))[0]).toMatchObject({
      name: "철수",
      email: null,
      passwordHash: null,
    });
    expect(await db.select().from(categories).where(eq(categories.userId, id))).toHaveLength(6);
    expect(await db.select().from(strategies).where(eq(strategies.userId, id))).toHaveLength(4);
    expect(await findUserByIdentity(asDb, kakao("4123"))).toEqual({ id, name: "철수" });
  });

  it("[Boundary] 이미 연결된 회원번호면 기존 사용자(저장된 이름)를 반환하고 users는 1행만 남는다", async () => {
    const first = await createSocialUser(asDb, { ...kakao("4123"), name: "철수" });
    const second = await createSocialUser(asDb, { ...kakao("4123"), name: "다른이름" });
    // 입력 이름("다른이름")이 아니라 DB에 저장된 이름("철수")을 돌려준다
    expect(second).toEqual({ id: first.id, name: "철수" });
    expect((await db.select().from(users))[0].name).toBe("철수");
    expect(await db.select().from(users)).toHaveLength(1);
    expect(await db.select().from(userIdentities)).toHaveLength(1);
  });

  it("[Error] 트랜잭션 중간 실패 시 아무것도 남지 않는다", async () => {
    vi.mocked(seedDefaultsForUser).mockRejectedValueOnce(new Error("seed failed"));
    await expect(createSocialUser(asDb, { ...kakao("9"), name: "x" })).rejects.toThrow("seed failed");
    expect(await db.select().from(users)).toHaveLength(0);
    expect(await db.select().from(userIdentities)).toHaveLength(0);
  });

  it("[Boundary] 없는 회원번호 조회는 null", async () => {
    expect(await findUserByIdentity(asDb, kakao("none"))).toBeNull();
  });

  it("[Error] unique 위반이 아닌 오류는 그대로 던진다", async () => {
    const original = new Error("db down");
    const brokenDb = { transaction: () => Promise.reject(original) } as unknown as Db;
    await expect(createSocialUser(brokenDb, { ...kakao("1"), name: "x" })).rejects.toBe(original);
  });

  it("[Error] unique 위반인데 재조회 결과가 없으면 원래 오류를 던진다", async () => {
    const original = Object.assign(new Error("duplicate key"), { code: "23505" });
    const fakeDb = {
      transaction: () => Promise.reject(original),
      select: () => ({
        from: () => ({
          innerJoin: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }),
        }),
      }),
    } as unknown as Db;
    await expect(createSocialUser(fakeDb, { ...kakao("1"), name: "x" })).rejects.toBe(original);
  });

  it("[Boundary] drizzle가 감싼 unique 위반(cause.code)도 재조회로 처리한다", async () => {
    const created = await createSocialUser(asDb, { ...kakao("77"), name: "철수" });
    const wrapped = new Error("Failed query", { cause: Object.assign(new Error("dup"), { code: "23505" }) });
    const fakeDb = {
      transaction: () => Promise.reject(wrapped),
      select: db.select.bind(db),
    } as unknown as Db;
    expect(await createSocialUser(fakeDb, { ...kakao("77"), name: "x" })).toEqual(created);
  });

  it("[Boundary] PGLite가 실제로 던지는 unique 위반 오류에 code 23505가 있다(감지 형태 검증)", async () => {
    await db.insert(users).values({ name: "a" });
    const [u] = await db.select().from(users);
    await db.insert(userIdentities).values({ ...kakao("5"), userId: u.id });
    const err = await db
      .insert(userIdentities)
      .values({ ...kakao("5"), userId: u.id })
      .then(
        () => null,
        (e: unknown) => e as { code?: string; cause?: { code?: string } },
      );
    expect(err?.code ?? err?.cause?.code).toBe("23505");
  });
});
