// @vitest-environment node
import { describe, it, expect, beforeEach } from "vitest";
import { getClientIp, ipToRateLimitKey } from "./get-client-ip";

/**
 * get-client-ip reference (lib/get-client-ip.ts):
 *   Header precedence:
 *     ① TRUST_CLOUDFLARE === "true" AND cf-connecting-ip
 *     ② VERCEL === "1" AND x-real-ip
 *     ③ x-forwarded-for "right N-th hop" (TRUSTED_PROXY_HOPS, default 1)
 *     ④ x-real-ip fallback
 *   normalize(ip): ipaddr.process(ip).toString() (IPv4-mapped IPv6 → IPv4), malformed → null
 *   ipToRateLimitKey(ip): ipv6 → "v6:<first 4 hextets of toNormalizedString>", ipv4 → "v4:<ip>"
 */

function req(headers: Record<string, string>) {
  return { headers: new Headers(headers) };
}

describe("getClientIp", () => {
  beforeEach(() => {
    delete process.env.VERCEL;
    delete process.env.TRUST_CLOUDFLARE;
    delete process.env.TRUSTED_PROXY_HOPS;
  });

  it("[Happy] Vercel x-real-ip wins when VERCEL=1", () => {
    process.env.VERCEL = "1";
    expect(getClientIp(req({ "x-real-ip": "1.2.3.4" }))).toBe("1.2.3.4");
  });

  it("[Boundary] XFF right-N-th hop when no Vercel, TRUSTED_PROXY_HOPS=1", () => {
    process.env.TRUSTED_PROXY_HOPS = "1";
    // chain = ["1.2.3.4", "5.5.5.5"], idx = length - hops = 2 - 1 = 1 -> chain[1] = "5.5.5.5".
    // With 1 trusted proxy hop, the right-most entry is the closest trusted hop's
    // reported source; impl selects chain[length - hops].
    expect(getClientIp(req({ "x-forwarded-for": "1.2.3.4, 5.5.5.5" }))).toBe("5.5.5.5");
  });

  it("[Boundary] IPv4-mapped IPv6 is normalized to IPv4", () => {
    expect(getClientIp(req({ "x-real-ip": "::ffff:1.2.3.4" }))).toBe("1.2.3.4");
  });

  it("[Boundary] cf-connecting-ip ignored without TRUST_CLOUDFLARE", () => {
    expect(getClientIp(req({ "cf-connecting-ip": "9.9.9.9" }))).toBeNull();
  });

  it("[Boundary] cf-connecting-ip used WITH TRUST_CLOUDFLARE=true", () => {
    process.env.TRUST_CLOUDFLARE = "true";
    expect(getClientIp(req({ "cf-connecting-ip": "9.9.9.9" }))).toBe("9.9.9.9");
  });

  it("[Error] malformed IP returns null", () => {
    expect(getClientIp(req({ "x-real-ip": "not-an-ip" }))).toBeNull();
  });

  // [Boundary] TRUST_CLOUDFLARE=true but cf-connecting-ip absent → falls through
  it("[Boundary] TRUST_CLOUDFLARE=true but no cf-connecting-ip falls through to XFF", () => {
    process.env.TRUST_CLOUDFLARE = "true";
    // No cf-connecting-ip — should fall through and use XFF
    expect(getClientIp(req({ "x-forwarded-for": "2.3.4.5" }))).toBe("2.3.4.5");
  });

  // [Boundary] VERCEL=1 but x-real-ip absent → falls through to XFF
  it("[Boundary] VERCEL=1 but no x-real-ip falls through to XFF", () => {
    process.env.VERCEL = "1";
    // No x-real-ip — should fall through and use XFF
    expect(getClientIp(req({ "x-forwarded-for": "3.4.5.6" }))).toBe("3.4.5.6");
  });

  // [Boundary] TRUSTED_PROXY_HOPS larger than chain length → idx < 0 → skip XFF, use x-real-ip fallback
  it("[Boundary] TRUSTED_PROXY_HOPS > chain length gives idx<0 → falls to x-real-ip fallback", () => {
    process.env.TRUSTED_PROXY_HOPS = "5";
    // chain=["1.2.3.4"], hops=5, idx=1-5=-4 < 0 → skip XFF, fallback to x-real-ip
    expect(getClientIp(req({ "x-forwarded-for": "1.2.3.4", "x-real-ip": "9.8.7.6" }))).toBe("9.8.7.6");
  });
});

describe("ipToRateLimitKey", () => {
  it("[Happy] ipv4 produces v4 key", () => {
    expect(ipToRateLimitKey("1.2.3.4")).toBe("v4:1.2.3.4");
  });

  it("[Boundary] ipv6 produces v6 key with /64 prefix (first 4 hextets)", () => {
    expect(ipToRateLimitKey("2001:db8::1")).toBe("v6:2001:db8:0:0");
  });
});
