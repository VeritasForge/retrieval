import ipaddr from "ipaddr.js";

/**
 * Extract the client IP from a request, respecting deployment-specific trusted
 * headers. Precedence:
 *   ① TRUST_CLOUDFLARE === "true" AND cf-connecting-ip
 *   ② VERCEL === "1" AND x-real-ip
 *   ③ x-forwarded-for "right N-th hop" (TRUSTED_PROXY_HOPS, default 1)
 *   ④ x-real-ip fallback
 *
 * Returns a normalized IP string, or null when no usable/valid IP is present.
 * IPv4-mapped IPv6 addresses (e.g. "::ffff:1.2.3.4") are normalized to IPv4.
 */
export function getClientIp(req: { headers: Headers }): string | null {
  if (process.env.TRUST_CLOUDFLARE === "true") {
    const cf = req.headers.get("cf-connecting-ip");
    if (cf) return normalize(cf);
  }
  if (process.env.VERCEL === "1") {
    const xr = req.headers.get("x-real-ip");
    if (xr) return normalize(xr);
  }
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const chain = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
    const idx = chain.length - hops;
    if (idx >= 0) return normalize(chain[idx]);
  }
  const xr2 = req.headers.get("x-real-ip");
  return xr2 ? normalize(xr2) : null;
}

function normalize(ip: string): string | null {
  try {
    return ipaddr.process(ip).toString();
  } catch {
    return null;
  }
}

/**
 * Derive a rate-limit bucket key from an IP. IPv6 addresses are collapsed to
 * their /64 prefix (first 4 hextets of the fully-expanded normalized form) so
 * that a single subscriber's address pool maps to one key.
 */
export function ipToRateLimitKey(ip: string): string {
  const parsed = ipaddr.parse(ip);
  if (parsed.kind() === "ipv6") {
    const hextets = parsed.toNormalizedString().split(":").slice(0, 4);
    return `v6:${hextets.join(":")}`;
  }
  return `v4:${parsed.toString()}`;
}
