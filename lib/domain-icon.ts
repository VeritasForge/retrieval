import { Code2 } from "lucide-react";

export const ICON_REGISTRY = {
  "code-2": Code2,
} as const;

export type IconKey = keyof typeof ICON_REGISTRY;

const DOMAIN_MAP: Record<string, IconKey> = {
  "leetcode.com": "code-2",
};

function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

export function getDomainIconKey(input: string): IconKey | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  const host = normalizeHost(url.host);
  return DOMAIN_MAP[host] ?? null;
}
