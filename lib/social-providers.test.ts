import { describe, it, expect } from "vitest";
import { SOCIAL_PROVIDERS, isSocialProviderId } from "./social-providers";

describe("SOCIAL_PROVIDERS", () => {
  // [Happy]
  it("[Happy] 카카오 제공자를 버튼 레이블과 함께 포함한다", () => {
    expect(SOCIAL_PROVIDERS).toEqual([{ id: "kakao", label: "카카오 로그인" }]);
  });
});

describe("isSocialProviderId", () => {
  // [Happy]
  it("[Happy] 등록된 제공자 id는 true", () => {
    expect(isSocialProviderId("kakao")).toBe(true);
  });

  // [Boundary]
  it("[Boundary] 등록되지 않은 제공자 id는 false", () => {
    expect(isSocialProviderId("google")).toBe(false);
  });

  it("[Boundary] 빈 문자열은 false", () => {
    expect(isSocialProviderId("")).toBe(false);
  });

  it("[Boundary] 대소문자가 다르면 false", () => {
    expect(isSocialProviderId("Kakao")).toBe(false);
  });
});
