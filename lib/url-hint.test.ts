import { describe, it, expect } from "vitest";
import { getUrlHint } from "./url-hint";

describe("getUrlHint", () => {
  // [Happy]
  it("[Happy] kebab-case slug — LeetCode 문제 URL", () => {
    expect(getUrlHint("https://leetcode.com/problems/first-bad-version")).toBe(
      "First Bad Version"
    );
  });

  it("[Happy] kebab-case 일반 사이트", () => {
    expect(getUrlHint("https://example.com/foo-bar")).toBe("Foo Bar");
  });

  it("[Happy] snake_case slug", () => {
    expect(getUrlHint("https://example.com/foo_bar")).toBe("Foo Bar");
  });

  // [Boundary]
  it("[Boundary] trailing slash", () => {
    expect(getUrlHint("https://example.com/foo/")).toBe("Foo");
  });

  it("[Boundary] 쿼리 스트링은 무시", () => {
    expect(getUrlHint("https://example.com/foo?x=1")).toBe("Foo");
  });

  it("[Boundary] path 없음 (root만)", () => {
    expect(getUrlHint("https://example.com/")).toBeNull();
  });

  it("[Boundary] 마지막 숫자 → stop-list 한 단계 더 pop → 의미 있는 segment 반환", () => {
    expect(
      getUrlHint("https://github.com/owner/repo/issues/1234")
    ).toBe("Repo");
  });

  it("[Boundary] 마지막 숫자 + 직전이 stop-list + 그 직전 없음 → null", () => {
    expect(getUrlHint("https://stackoverflow.com/questions/12345678")).toBeNull();
  });

  it("[Boundary] 중간 path + 마지막 숫자 → 직전 segment", () => {
    expect(getUrlHint("https://example.com/foo/bar/123")).toBe("Bar");
  });

  it("[Boundary] 전체 숫자만 (직전 없음) → null", () => {
    expect(getUrlHint("https://example.com/123")).toBeNull();
  });

  it("[Boundary] 확장자(.html) strip", () => {
    expect(getUrlHint("https://docs.example.com/intro.html")).toBe("Intro");
  });

  it("[Boundary] v2 같은 stop-list 토큰 pop → 직전 segment", () => {
    expect(getUrlHint("https://example.com/article/v2")).toBe("Article");
  });

  it("[Boundary] 마지막 segment가 확장자뿐(.html) → stripExtension 후 빈 문자열 → noise pop → 직전 segment", () => {
    // "intro.html" 직전에 "guide", 마지막에 ".html"(strip 후 "") → isNoise("")=true pop
    expect(getUrlHint("https://example.com/guide/.html")).toBe("Guide");
  });

  it("[Boundary] 마지막 segment가 구분자뿐(---) → 토큰 0개 → null", () => {
    // "---" split → 빈 토큰만 → tokens.length === 0 → null
    expect(getUrlHint("https://example.com/---")).toBeNull();
  });

  // [Error]
  it("[Error] invalid URL — 예외 던지지 않고 null", () => {
    expect(getUrlHint("not-a-url")).toBeNull();
  });

  it("[Error] malformed escape sequence — URIError 가드", () => {
    expect(getUrlHint("https://example.com/%E3%")).toBeNull();
  });
});
