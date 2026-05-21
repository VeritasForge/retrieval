import { parse } from "node-html-parser";

export type ParsedMetadata = {
  title: string | null;
  faviconUrl: string | null;
};

function firstNonEmpty(...values: (string | undefined | null)[]): string | null {
  for (const v of values) {
    if (v != null) {
      const trimmed = v.trim();
      if (trimmed !== "") return trimmed;
    }
  }
  return null;
}

export function parseHtmlMetadata(html: string, baseUrl: string): ParsedMetadata {
  const root = parse(html);

  const title = firstNonEmpty(
    root.querySelector("meta[property='og:title']")?.getAttribute("content"),
    root.querySelector("meta[name='twitter:title']")?.getAttribute("content"),
    root.querySelector("title")?.text
  );

  const iconLink =
    root.querySelector("link[rel='icon']") ??
    root.querySelector("link[rel='shortcut icon']");
  const iconHref = iconLink?.getAttribute("href");

  let faviconUrl: string | null = null;
  try {
    if (iconHref) {
      faviconUrl = new URL(iconHref, baseUrl).toString();
    } else {
      faviconUrl = new URL("/favicon.ico", baseUrl).toString();
    }
  } catch {
    faviconUrl = null;
  }

  return { title, faviconUrl };
}
