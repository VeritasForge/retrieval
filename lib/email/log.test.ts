// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { logEmailFailure, safeErrorDetail } from "./log";

describe("logEmailFailure", () => {
  let errSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    errSpy.mockRestore();
  });

  // [Happy] channel+reason+detail → 단일 `[email] send_failed` 구조화 이벤트
  it("[Happy] detail 포함 → 구조화 이벤트 기록", () => {
    logEmailFailure("verification", "smtp_error", { statusCode: 500 });
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({
        channel: "verification",
        reason: "smtp_error",
        detail: { statusCode: 500 },
        ts: expect.any(String),
      }),
    );
  });

  // [Boundary] detail 생략 → 분기 없이 동작 (detail 키는 undefined)
  it("[Boundary] detail 생략 → tag+channel+reason 기록", () => {
    logEmailFailure("already_signed", "missing_config");
    expect(errSpy).toHaveBeenCalledWith(
      "[email] send_failed",
      expect.objectContaining({ channel: "already_signed", reason: "missing_config" }),
    );
  });

  // [Error] 외부 호출/IO 부재 — 순수 로그 어댑터라 예외 케이스 자연 부재 (CLAUDE.md TDD 사유 명시)
});

describe("safeErrorDetail", () => {
  // [Happy] code·responseCode·command를 순서대로 이어 붙인다 (message 미사용)
  it("[Happy] code+responseCode+command 요약", () => {
    const err = Object.assign(new Error('Invalid recipient "a@b.com"'), {
      code: "EENVELOPE",
      responseCode: 550,
      command: "RCPT TO",
    });
    expect(safeErrorDetail(err)).toBe("EENVELOPE 550 RCPT TO");
  });

  // [Boundary] 구조화 필드 없음 → err.name
  it("[Boundary] 구조화 필드 없는 Error → name", () => {
    expect(safeErrorDetail(new RangeError("x@y.com"))).toBe("RangeError");
  });

  // [Boundary] Error가 아닌 값 → typeof (값 자체는 포함하지 않음)
  it("[Boundary] non-Error → typeof", () => {
    expect(safeErrorDetail("a@b.com")).toBe("string");
  });
});
