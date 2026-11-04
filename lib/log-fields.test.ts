import { describe, it, expect } from "vitest";
import { errorLogFields } from "./log-fields";

describe("errorLogFields", () => {
  it("[Happy] Error → name만 반환하고 message는 포함하지 않는다", () => {
    const fields = errorLogFields(new Error("params: leak@example.com"));
    expect(fields).toEqual({ name: "Error" });
    expect(JSON.stringify(fields)).not.toContain("leak@example.com");
  });

  it("[Happy] err.code가 문자열이면 code를 포함한다", () => {
    expect(errorLogFields(Object.assign(new Error("x"), { code: "23505" }))).toEqual({
      name: "Error",
      code: "23505",
    });
  });

  it("[Happy] err.cause.code(drizzle 래핑)가 문자열이면 code를 포함한다", () => {
    expect(
      errorLogFields(Object.assign(new Error("x"), { cause: { code: "23505" } })),
    ).toEqual({ name: "Error", code: "23505" });
  });

  it("[Boundary] code가 문자열이 아니면 name만 반환한다", () => {
    expect(errorLogFields(Object.assign(new Error("x"), { code: 23505 }))).toEqual({
      name: "Error",
    });
  });

  it("[Boundary] Error가 아닌 값 → typeof만 반환한다", () => {
    expect(errorLogFields("secret@example.com")).toEqual({ name: "string" });
  });
});
