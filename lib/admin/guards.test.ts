// @vitest-environment node
import { describe, it, expect } from "vitest";
import { validateNewPassword, assertSafeTarget, BCRYPT_COST, dbNameFromUrl } from "./guards";

const DEV_URL = "postgresql://retrieval:pw@localhost:5433/retrieval";

describe("BCRYPT_COST", () => {
  // [Happy] 회원가입 pending-signups와 동일한 cost 12
  it("[Happy] 12", () => {
    expect(BCRYPT_COST).toBe(12);
  });
});

describe("validateNewPassword", () => {
  // 외부 호출/IO 없는 순수 길이 검증 함수 → [Error] 카테고리는 자연 부재.
  // 잘못된 입력은 모두 {ok:false}로 표현되며 throw 경로가 없다 (CLAUDE.md TDD 사유 명시).
  // [Happy] 8자 이상 → ok
  it("[Happy] 8자 이상 → {ok:true}", () => {
    expect(validateNewPassword("password123")).toEqual({ ok: true });
  });

  // [Boundary] 정확히 8자 → ok
  it("[Boundary] 정확히 8자 → ok", () => {
    expect(validateNewPassword("12345678").ok).toBe(true);
  });

  // [Boundary] 7자 → 거부
  it("[Boundary] 7자 → {ok:false, error}", () => {
    const r = validateNewPassword("1234567");
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });

  // [Boundary] 빈 문자열 → 거부
  it("[Boundary] 빈 문자열 → 거부", () => {
    expect(validateNewPassword("").ok).toBe(false);
  });
});

describe("assertSafeTarget", () => {
  // [Happy] dev 환경 + localhost → 통과(throw 없음)
  it("[Happy] dev + localhost → 통과", () => {
    expect(() =>
      assertSafeTarget({ url: DEV_URL, nodeEnv: "development", force: false }),
    ).not.toThrow();
  });

  // [Boundary] 127.0.0.1 도 allow-list 기본값에 포함 → 통과
  it("[Boundary] 127.0.0.1 → 통과", () => {
    expect(() =>
      assertSafeTarget({
        url: "postgresql://u:pw@127.0.0.1:5432/db",
        nodeEnv: "development",
        force: false,
      }),
    ).not.toThrow();
  });

  // [Boundary] force=true 면 prod·미allow 호스트도 우회(통과)
  it("[Boundary] force=true → prod·미allow 호스트도 우회", () => {
    expect(() =>
      assertSafeTarget({
        url: "postgresql://u:pw@db.prod.example.com:5432/db",
        nodeEnv: "production",
        force: true,
      }),
    ).not.toThrow();
  });

  // [Error] NODE_ENV=production → 차단(throw)
  it("[Error] production NODE_ENV → throw", () => {
    expect(() =>
      assertSafeTarget({ url: DEV_URL, nodeEnv: "production", force: false }),
    ).toThrow(/production/i);
  });

  // [Error] allow-list 밖 호스트 → 차단(default-closed). 메시지까지 검증해 다른 사유의 throw와 구분.
  it("[Error] 미allow 호스트 → allow-list 차단 throw", () => {
    expect(() =>
      assertSafeTarget({
        url: "postgresql://u:pw@db.prod.example.com:5432/db",
        nodeEnv: "development",
        force: false,
      }),
    ).toThrow(/allow-list/i);
  });

  // [Error] 파싱 불가 URL → 차단(default-closed). 파싱 실패 사유를 메시지로 검증.
  it("[Error] 잘못된 URL → 파싱 실패 throw", () => {
    expect(() =>
      assertSafeTarget({ url: "not-a-url", nodeEnv: "development", force: false }),
    ).toThrow(/파싱/);
  });

  // [Boundary] ADMIN_SAFE_DB_HOSTS env로 allow-list 확장
  it("[Boundary] ADMIN_SAFE_DB_HOSTS env 확장 → 해당 호스트 통과", () => {
    const prev = process.env.ADMIN_SAFE_DB_HOSTS;
    process.env.ADMIN_SAFE_DB_HOSTS = "localhost,db.staging.internal";
    try {
      expect(() =>
        assertSafeTarget({
          url: "postgresql://u:pw@db.staging.internal:5432/db",
          nodeEnv: "development",
          force: false,
        }),
      ).not.toThrow();
    } finally {
      if (prev === undefined) delete process.env.ADMIN_SAFE_DB_HOSTS;
      else process.env.ADMIN_SAFE_DB_HOSTS = prev;
    }
  });
});

describe("dbNameFromUrl", () => {
  // [Happy] 정상 URL → DB 이름
  it("[Happy] 정상 URL → path의 DB명", () => {
    expect(dbNameFromUrl("postgresql://u:pw@localhost:5433/retrieval")).toBe("retrieval");
  });

  // [Boundary] path 없는 URL → "" (force 빈입력 통과 차단의 근거)
  it("[Boundary] path 없는 URL → 빈 문자열", () => {
    expect(dbNameFromUrl("postgresql://u:pw@prod-host:5432")).toBe("");
  });

  // [Boundary] trailing slash만 → ""
  it("[Boundary] trailing slash만 → 빈 문자열", () => {
    expect(dbNameFromUrl("postgresql://u:pw@host:5432/")).toBe("");
  });

  // [Error] 파싱 불가 URL → "" (default-closed)
  it("[Error] 잘못된 URL → 빈 문자열", () => {
    expect(dbNameFromUrl("not-a-url")).toBe("");
  });
});
