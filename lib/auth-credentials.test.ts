// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { hash } from "bcryptjs";
import { makeTestDb, type TestDb } from "@/test/db";
import { users } from "@/db/schema";

// db: verifyCredentials가 import하는 `@/db`를 PGLite 인스턴스로 교체.
const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

import { verifyCredentials } from "./auth-credentials";

const db = () => dbHolder.db as TestDb;

describe("verifyCredentials", () => {
  beforeEach(async () => {
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  afterEach(() => {
    // NODE_ENV는 dev 우회 분기 테스트에서 vi.stubEnv로 변경하므로 매번 원복
    vi.unstubAllEnvs();
  });

  // [Happy] 이메일 일치 + bcrypt compare 통과 → user 반환 (실제 hash/compare 사용)
  it("[Happy] 올바른 비밀번호 → user 객체 반환", async () => {
    const passwordHash = await hash("correct-password", 10);
    const [inserted] = await db()
      .insert(users)
      .values({ email: "a@test.com", name: "유저A", passwordHash })
      .returning();

    const result = await verifyCredentials("a@test.com", "correct-password");
    expect(result).toEqual({ id: inserted.id, email: "a@test.com", name: "유저A" });
  });

  // [Boundary] 존재하지 않는 이메일 → 조회 결과 없음 → null
  it("[Boundary] 없는 이메일 → null", async () => {
    const result = await verifyCredentials("nobody@test.com", "anything");
    expect(result).toBeNull();
  });

  // [Boundary] 빈 입력 (이메일/비번 모두 빈 문자열) → 조회 미스 → null
  it("[Boundary] 빈 이메일/빈 비밀번호 → null", async () => {
    const result = await verifyCredentials("", "");
    expect(result).toBeNull();
  });

  // [Boundary] dev 환경 + test@test.com → bcrypt 우회하고 즉시 user 반환
  it("[Boundary] dev 환경 + test@test.com → 비밀번호 무관하게 user 반환 (임시 우회)", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const passwordHash = await hash("real-password", 10);
    const [inserted] = await db()
      .insert(users)
      .values({ email: "test@test.com", name: "테스트", passwordHash })
      .returning();

    // 틀린 비밀번호여도 dev 우회로 통과
    const result = await verifyCredentials("test@test.com", "wrong-password");
    expect(result).toEqual({ id: inserted.id, email: "test@test.com", name: "테스트" });
  });

  // [Boundary] production 환경 + test@test.com → 우회 안 됨 → 실제 compare 적용
  it("[Boundary] production + test@test.com → 우회 미적용 (틀린 비번이면 null)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const passwordHash = await hash("real-password", 10);
    await db()
      .insert(users)
      .values({ email: "test@test.com", name: "테스트", passwordHash });

    const result = await verifyCredentials("test@test.com", "wrong-password");
    expect(result).toBeNull();
  });

  // [Error] 비밀번호 불일치 → bcrypt compare 실패 → null
  it("[Error] 비밀번호 불일치 → null", async () => {
    const passwordHash = await hash("correct-password", 10);
    await db()
      .insert(users)
      .values({ email: "b@test.com", name: "유저B", passwordHash });

    const result = await verifyCredentials("b@test.com", "wrong-password");
    expect(result).toBeNull();
  });
});
