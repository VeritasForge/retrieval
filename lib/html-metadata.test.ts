import { describe, it, expect } from "vitest";
import { parseHtmlMetadata } from "./html-metadata";

const baseUrl = "https://example.com/page";

describe("parseHtmlMetadata", () => {
  // [Happy]
  it("[Happy] title과 favicon 추출", () => {
    const html = `<html><head><title>Foo</title><link rel="icon" href="/icon.png" /></head><body></body></html>`;
    expect(parseHtmlMetadata(html, baseUrl)).toEqual({
      title: "Foo",
      faviconUrl: "https://example.com/icon.png",
    });
  });

  it("[Happy] absolute favicon URL", () => {
    const html = `<html><head><title>Foo</title><link rel="icon" href="https://cdn.example.com/icon.png" /></head></html>`;
    expect(parseHtmlMetadata(html, baseUrl)).toEqual({
      title: "Foo",
      faviconUrl: "https://cdn.example.com/icon.png",
    });
  });

  // [Boundary]
  it("[Boundary] title 없으면 null", () => {
    const html = `<html><head></head><body></body></html>`;
    expect(parseHtmlMetadata(html, baseUrl).title).toBeNull();
  });

  it("[Boundary] favicon 없으면 /favicon.ico fallback", () => {
    const html = `<html><head><title>Foo</title></head></html>`;
    expect(parseHtmlMetadata(html, baseUrl).faviconUrl).toBe("https://example.com/favicon.ico");
  });

  it("[Boundary] title 앞뒤 공백 trim", () => {
    const html = `<html><head><title>  Foo  </title></head></html>`;
    expect(parseHtmlMetadata(html, baseUrl).title).toBe("Foo");
  });

  // [Error]
  it("[Error] 잘못된 HTML도 그대로 처리 (parser가 관대함)", () => {
    const html = `not html`;
    const result = parseHtmlMetadata(html, baseUrl);
    expect(result.title).toBeNull();
    expect(result.faviconUrl).toBe("https://example.com/favicon.ico");
  });

  // T2: og:title / twitter:title 우선순위 테스트
  it("[Happy] og:title이 <title>보다 우선", () => {
    const html = `<html><head><title>Generic</title><meta property="og:title" content="Real Title" /></head></html>`;
    expect(parseHtmlMetadata(html, baseUrl).title).toBe("Real Title");
  });

  it("[Boundary] og:title 없으면 twitter:title 사용", () => {
    const html = `<html><head><title>Generic</title><meta name="twitter:title" content="Twitter Title" /></head></html>`;
    expect(parseHtmlMetadata(html, baseUrl).title).toBe("Twitter Title");
  });

  it("[Boundary] og:title이 빈 문자열이면 twitter:title로 폴스루", () => {
    const html = `<html><head><title>Generic</title><meta property="og:title" content="" /><meta name="twitter:title" content="Twitter Title" /></head></html>`;
    expect(parseHtmlMetadata(html, baseUrl).title).toBe("Twitter Title");
  });

  it("[Error] og:title 태그에 content 속성 없음 — 우아하게 <title>로 폴스루", () => {
    const html = `<html><head><title>Generic</title><meta property="og:title" /></head></html>`;
    expect(parseHtmlMetadata(html, baseUrl).title).toBe("Generic");
  });

  // [Error] baseUrl이 파싱 불가 → new URL() throw → catch에서 faviconUrl null
  it("[Error] baseUrl이 잘못되면 favicon URL 구성 실패 → faviconUrl null", () => {
    const html = `<html><head><title>Foo</title><link rel="icon" href="/icon.png" /></head></html>`;
    const result = parseHtmlMetadata(html, "not a valid base url");
    expect(result.title).toBe("Foo");
    expect(result.faviconUrl).toBeNull();
  });
});
