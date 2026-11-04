import { describe, it, expect } from "vitest";
import { LAST_LOGIN_COOKIE, parseLastLoginMethod } from "./last-login";

describe("LAST_LOGIN_COOKIE", () => {
  // [Happy]
  it("[Happy] 쿠키 이름은 last-login-method", () => {
    expect(LAST_LOGIN_COOKIE).toBe("last-login-method");
  });
});

describe("parseLastLoginMethod", () => {
  // [Happy]
  it("[Happy] 여러 쿠키 중 카카오 값을 찾는다", () => {
    expect(parseLastLoginMethod("a=1; last-login-method=kakao")).toBe("kakao");
  });

  it("[Happy] email 값을 찾는다", () => {
    expect(parseLastLoginMethod("last-login-method=email")).toBe("email");
  });

  // [Boundary]
  it("[Boundary] 알 수 없는 제공자 값은 null", () => {
    expect(parseLastLoginMethod("last-login-method=google")).toBeNull();
  });

  it("[Boundary] 쿠키 문자열이 비어 있으면 null", () => {
    expect(parseLastLoginMethod("")).toBeNull();
  });

  it("[Boundary] 값이 비어 있으면 null", () => {
    expect(parseLastLoginMethod("last-login-method=")).toBeNull();
  });

  it("[Boundary] 쿠키 이름이 없으면 null", () => {
    expect(parseLastLoginMethod("a=1; b=kakao")).toBeNull();
  });

  // [Error]
  it("[Error] 깨진 percent-encoding은 throw 없이 null", () => {
    expect(parseLastLoginMethod("%E0%A4%A")).toBeNull();
  });

  it("[Error] 값의 percent-encoding이 깨져도 throw 없이 null", () => {
    expect(parseLastLoginMethod("last-login-method=%E0%A4%A")).toBeNull();
  });
});
