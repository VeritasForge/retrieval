// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { makeTestDb, type TestDb } from "@/test/db";
import { users, categories, strategies } from "@/db/schema";
import {
  seedDefaultsForUser,
  DEFAULT_CATEGORIES,
  DEFAULT_STRATEGIES,
} from "./seed-defaults";

// db: 핸들러/시드가 import하는 `@/db`를 PGLite 인스턴스로 교체 (route 테스트와 동일 패턴).
const dbHolder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return dbHolder.db;
  },
}));

const db = () => dbHolder.db as TestDb;

async function seedUser(email = "u@test.com") {
  const [u] = await db()
    .insert(users)
    .values({ email, name: "U", passwordHash: "x" })
    .returning();
  return u.id;
}

describe("seedDefaultsForUser", () => {
  beforeEach(async () => {
    const made = await makeTestDb();
    dbHolder.db = made.db;
  });

  // [Happy] 신규 사용자 → 기본 6 카테고리 + 4 전략이 isDefault=true로 시드됨
  it("[Happy] 신규 사용자 → 기본 카테고리/전략 시드 (isDefault=true)", async () => {
    const userId = await seedUser();

    await seedDefaultsForUser(userId);

    const cats = await db()
      .select()
      .from(categories)
      .where(eq(categories.userId, userId))
      .orderBy(categories.displayOrder);
    expect(cats).toHaveLength(DEFAULT_CATEGORIES.length);
    expect(cats.map((c) => c.name)).toEqual(
      DEFAULT_CATEGORIES.map((c) => c.name)
    );
    // 시드된 카테고리는 전부 isDefault=true, 정확한 colorHex/iconName/displayOrder 보존
    expect(cats.every((c) => c.isDefault === true)).toBe(true);
    expect(cats[0].iconName).toBe(DEFAULT_CATEGORIES[0].iconName);
    expect(cats[0].colorHex).toBe(DEFAULT_CATEGORIES[0].colorHex);

    const strats = await db()
      .select()
      .from(strategies)
      .where(eq(strategies.userId, userId));
    expect(strats).toHaveLength(DEFAULT_STRATEGIES.length);
    expect(strats.every((s) => s.isDefault === true)).toBe(true);

    // fixed 전략은 intervals 보존, sm2 전략은 intervals=null
    const fixed = strats.find((s) => s.name === DEFAULT_STRATEGIES[0].name);
    expect(fixed?.type).toBe("fixed");
    expect(fixed?.intervals).toEqual(DEFAULT_STRATEGIES[0].intervals);
    const sm2 = strats.find((s) => s.type === "sm2");
    expect(sm2).toBeDefined();
    expect(sm2?.intervals).toBeNull();
  });

  // [Boundary] 이미 카테고리만 존재 → 카테고리 skip, 전략만 시드 (독립 분기)
  it("[Boundary] 카테고리 이미 존재 → 카테고리 skip, 전략은 시드", async () => {
    const userId = await seedUser();
    await db().insert(categories).values({
      userId,
      name: "기존",
      iconName: "code",
      colorHex: "000000",
      displayOrder: 0,
    });

    await seedDefaultsForUser(userId);

    const cats = await db()
      .select()
      .from(categories)
      .where(eq(categories.userId, userId));
    // 기존 1개 유지 (기본 6개 추가 안 됨)
    expect(cats).toHaveLength(1);
    expect(cats[0].name).toBe("기존");

    const strats = await db()
      .select()
      .from(strategies)
      .where(eq(strategies.userId, userId));
    expect(strats).toHaveLength(DEFAULT_STRATEGIES.length);
  });

  // [Boundary] 이미 전략만 존재 → 전략 skip, 카테고리만 시드 (반대 분기)
  it("[Boundary] 전략 이미 존재 → 전략 skip, 카테고리는 시드", async () => {
    const userId = await seedUser();
    await db().insert(strategies).values({
      userId,
      name: "기존전략",
      type: "fixed",
      intervals: [1],
      isDefault: false,
    });

    await seedDefaultsForUser(userId);

    const strats = await db()
      .select()
      .from(strategies)
      .where(eq(strategies.userId, userId));
    expect(strats).toHaveLength(1);
    expect(strats[0].name).toBe("기존전략");

    const cats = await db()
      .select()
      .from(categories)
      .where(eq(categories.userId, userId));
    expect(cats).toHaveLength(DEFAULT_CATEGORIES.length);
  });

  // [Boundary] 두 번 호출해도 멱등 — 두 번째 호출은 둘 다 skip (중복 시드 없음)
  it("[Boundary] 멱등성 — 재호출 시 중복 시드 없음", async () => {
    const userId = await seedUser();
    await seedDefaultsForUser(userId);
    await seedDefaultsForUser(userId);

    const cats = await db()
      .select()
      .from(categories)
      .where(eq(categories.userId, userId));
    const strats = await db()
      .select()
      .from(strategies)
      .where(eq(strategies.userId, userId));
    expect(cats).toHaveLength(DEFAULT_CATEGORIES.length);
    expect(strats).toHaveLength(DEFAULT_STRATEGIES.length);
  });

  // [Error] 존재하지 않는 userId → FK 제약 위반으로 throw (DB 무결성 검증)
  it("[Error] 없는 userId → FK 제약 위반 throw", async () => {
    const ghost = "00000000-0000-0000-0000-000000000000";
    await expect(seedDefaultsForUser(ghost)).rejects.toThrow();
  });

  // [Boundary] tx-aware 원자성 (v9 P0-2 / v10 F-002):
  // executor=tx로 호출 후 같은 트랜잭션이 롤백되면 seed된 categories/strategies도 함께 취소.
  // /verify 성공 트랜잭션(users INSERT + seedDefaultsForUser(tx) + pending DELETE)의 atomicity 보장.
  it("[Boundary] 외부 tx 롤백 시 seed된 categories/strategies도 함께 롤백", async () => {
    const userId = await seedUser();

    await expect(
      db().transaction(async (tx) => {
        // 테스트는 PGLite, prod는 node-postgres 드라이버 — tx의 QueryResultHKT만 다르고
        // select/insert 표면은 구조적으로 동일. seedDefaultsForUser의 Executor(Db|Tx)는
        // node-postgres 기준이므로 테스트의 PGLite tx를 명시 캐스트해 전달.
        await seedDefaultsForUser(
          userId,
          tx as unknown as Parameters<typeof seedDefaultsForUser>[1],
        );
        // 트랜잭션 강제 롤백
        throw new Error("forced rollback");
      }),
    ).rejects.toThrow("forced rollback");

    // 롤백되었으므로 seed 데이터가 남아있지 않아야 함
    const cats = await db()
      .select()
      .from(categories)
      .where(eq(categories.userId, userId));
    const strats = await db()
      .select()
      .from(strategies)
      .where(eq(strategies.userId, userId));
    expect(cats).toHaveLength(0);
    expect(strats).toHaveLength(0);
  });
});

// ── CLI 엔트리(main + 가드) ───────────────────────────────────────────────
// main()과 `import.meta.url === file://${argv[1]}` 가드는 일반 import 시 실행되지
// 않는다(=가드의 목적). 100% 커버리지를 위해, 모듈 경로를 process.argv[1]에 꽂아
// 가드를 true로 만든 뒤 모듈을 fresh import하여 main()을 실제로 돌린다. main()은
// process.exit를 호출하므로 spy로 가로채 테스트 러너가 죽지 않게 한다.
describe("CLI 엔트리 — main() + 실행 가드", () => {
  // 하드코딩 절대경로 대신 이 테스트 파일 기준으로 동적 해석 (CI/타 머신 이식성, test/db.ts 패턴 동일).
  const MODULE_PATH = fileURLToPath(new URL("./seed-defaults.ts", import.meta.url));
  let savedArgv1: string | undefined;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    savedArgv1 = process.argv[1];
    process.argv[1] = MODULE_PATH;
    vi.resetModules();
    // process.exit는 던지지 않고 즉시 끝나는 no-op으로 대체 (실제 종료 방지).
    exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation(((() => undefined) as unknown) as typeof process.exit);
  });

  afterEach(() => {
    // argv[1]을 무조건 원상복구. 원래 undefined였다면 추가한 슬롯을 제거(splice)해 누수 방지.
    if (savedArgv1 !== undefined) {
      process.argv[1] = savedArgv1;
    } else {
      process.argv.splice(1, 1);
    }
    exitSpy.mockRestore();
    vi.resetModules();
  });

  // [Happy] 가드 true + 정상 DB → 모든 사용자에 시드 후 exit(0)
  it("[Happy] CLI 실행 → 전체 사용자 시드 + exit(0)", async () => {
    const made = await makeTestDb();
    dbHolder.db = made.db;
    const [u] = await (made.db as TestDb)
      .insert(users)
      .values({ email: "cli@test.com", name: "CLI", passwordHash: "x" })
      .returning();

    // 가드가 true이므로 import 시점에 main()이 시작된다. main은 비동기라 import는
    // 즉시 반환하므로, main 완료(=exit 호출)까지 폴링한다. (resetModules로 fresh 평가)
    await import("./seed-defaults");
    await vi.waitFor(() => expect(exitSpy).toHaveBeenCalledWith(0), {
      timeout: 5000,
    });

    // main이 seedDefaultsForUser를 통해 해당 사용자에 기본 카테고리를 실제로 시드함
    const cats = await (made.db as TestDb)
      .select()
      .from(categories)
      .where(eq(categories.userId, u.id));
    expect(cats).toHaveLength(DEFAULT_CATEGORIES.length);
  });

  // [Error] 가드 true + DB 조회 실패 → catch에서 exit(1)
  it("[Error] CLI 실행 중 DB 오류 → exit(1)", async () => {
    // select().from(...)이 거부하는 가짜 db로 main()을 실패시킨다.
    const boom = new Error("db down");
    dbHolder.db = {
      select: () => ({
        from: () => Promise.reject(boom),
      }),
    };

    await import("./seed-defaults");
    await vi.waitFor(() => expect(exitSpy).toHaveBeenCalledWith(1), {
      timeout: 5000,
    });
  });

  // [Boundary] 가드 false (argv[1] != 모듈 경로) → main() 미실행 → process.exit 미호출
  // 일반 라이브러리 import 경로를 핀다운: 엔트리로 실행되지 않으면 모듈 부수효과(main)가 없어야 한다.
  it("[Boundary] 가드 false (다른 argv[1]) → main 미실행 (exit 미호출)", async () => {
    // 모듈 경로와 다른 값으로 두어 가드를 false로 만든다.
    process.argv[1] = "/some/other/entry.js";
    vi.resetModules();

    await import("./seed-defaults");
    // import는 동기 평가 완료. main()이 호출됐다면 비동기로 exit가 잡혔을 것이므로
    // 마이크로/매크로태스크가 비워질 때까지 잠시 양보한 뒤 exit 미호출을 확인한다.
    await new Promise((r) => setTimeout(r, 50));
    expect(exitSpy).not.toHaveBeenCalled();
  });
});
