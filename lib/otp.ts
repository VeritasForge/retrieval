import { randomInt, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Returns the OTP pepper from the environment. Throws if not set.
 * Shared across all signup routes to avoid duplication.
 */
export function getOtpPepper(): string {
  const p = process.env.OTP_PEPPER;
  if (!p) throw new Error("OTP_PEPPER required");
  return p;
}

/**
 * Returns the OTP pepper version from the environment (default 1).
 * Shared across all signup routes to avoid duplication.
 */
export function getPepperVersion(): number {
  return Number(process.env.OTP_PEPPER_VERSION ?? 1);
}

/**
 * Generate a 6-digit numeric OTP using a CSPRNG.
 * Leading zeros are preserved via padStart (e.g. "000042").
 * Never use Math.random — keyspace must be cryptographically uniform.
 */
export function generateOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

/**
 * Hash an OTP with HMAC-SHA-256 keyed by the server pepper.
 * The pepperVersion is bound into the message so rotated peppers
 * produce distinct hashes. Throws if the pepper is missing.
 * Never use bcrypt for OTP — the keyspace is tiny (10^6) and bcrypt
 * provides no benefit here while costing latency.
 */
export function hashOtp(code: string, pepper: string, version: number): string {
  if (!pepper) throw new Error("OTP_PEPPER required");
  return createHmac("sha256", pepper).update(`v${version}:${code}`).digest("hex");
}

/**
 * Constant-time verification of an OTP against a stored HMAC hex hash.
 * Returns false (never throws) on missing pepper, non-string inputs, or
 * any length mismatch. Comparison uses crypto.timingSafeEqual on equal-length
 * buffers — never === or Buffer.compare.
 */
export function verifyOtp(code: string, hashHex: string, pepper: string, version: number): boolean {
  if (!pepper) return false;
  if (typeof code !== "string" || typeof hashHex !== "string") return false;
  let expectedHex: string;
  try {
    expectedHex = hashOtp(code, pepper, version);
  } catch {
    /* v8 ignore next -- 도달불가 방어: pepper 존재 시 hashOtp는 throw하지 않음 */
    return false;
  }
  if (expectedHex.length !== hashHex.length) return false;
  const a = Buffer.from(expectedHex, "hex");
  const b = Buffer.from(hashHex, "hex");
  /* v8 ignore next -- 도달불가 방어: expectedHex는 항상 SHA-256 hex(64자)이므로 a/b 길이는 항상 동일 */
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
