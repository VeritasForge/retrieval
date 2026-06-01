// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { generateOtp, hashOtp, verifyOtp, getOtpPepper, getPepperVersion } from "./otp";

const PEPPER = "test-otp-pepper-32-bytes-random-base64==";

describe("generateOtp", () => {
  // [Happy] always a 6-digit numeric string
  it("produces a 6-digit numeric string", () => {
    for (let i = 0; i < 1000; i++) {
      expect(generateOtp()).toMatch(/^\d{6}$/);
    }
  });

  // [Boundary] leading zero must be preserved (padStart)
  it("preserves leading zeros (at least one starts with '0' over a large sample)", () => {
    let sawLeadingZero = false;
    for (let i = 0; i < 5000; i++) {
      const code = generateOtp();
      expect(code).toMatch(/^\d{6}$/);
      if (code.startsWith("0")) sawLeadingZero = true;
    }
    expect(sawLeadingZero).toBe(true);
  });
});

describe("getOtpPepper / getPepperVersion", () => {
  const origPepper = process.env.OTP_PEPPER;
  const origVersion = process.env.OTP_PEPPER_VERSION;

  afterEach(() => {
    if (origPepper === undefined) delete process.env.OTP_PEPPER;
    else process.env.OTP_PEPPER = origPepper;
    if (origVersion === undefined) delete process.env.OTP_PEPPER_VERSION;
    else process.env.OTP_PEPPER_VERSION = origVersion;
  });

  // [Happy] pepper 설정 시 값 반환
  it("[Happy] getOtpPepper returns the env value when OTP_PEPPER is set", () => {
    process.env.OTP_PEPPER = "my-secret-pepper";
    expect(getOtpPepper()).toBe("my-secret-pepper");
  });

  // [Boundary] OTP_PEPPER_VERSION 미설정 시 기본값 1 반환
  it("[Boundary] getPepperVersion returns 1 when OTP_PEPPER_VERSION is not set", () => {
    delete process.env.OTP_PEPPER_VERSION;
    expect(getPepperVersion()).toBe(1);
  });

  // [Boundary] OTP_PEPPER_VERSION 설정 시 해당 값 반환
  it("[Boundary] getPepperVersion returns the numeric env value when set", () => {
    process.env.OTP_PEPPER_VERSION = "3";
    expect(getPepperVersion()).toBe(3);
  });

  // [Error] OTP_PEPPER 미설정 시 throw
  it("[Error] getOtpPepper throws when OTP_PEPPER is not set", () => {
    delete process.env.OTP_PEPPER;
    expect(() => getOtpPepper()).toThrow("OTP_PEPPER required");
  });
});

describe("hashOtp / verifyOtp", () => {
  // [Happy] hashing then verifying the same code returns true
  it("verifies a matching code as true", () => {
    const code = "123456";
    const hash = hashOtp(code, PEPPER, 1);
    expect(verifyOtp(code, hash, PEPPER, 1)).toBe(true);
  });

  // [Boundary] different-length input → false (timing-safe via length wrap)
  it("returns false for a code of different length than the hashed code", () => {
    const hash = hashOtp("123456", PEPPER, 1);
    expect(verifyOtp("1234567", hash, PEPPER, 1)).toBe(false);
    expect(verifyOtp("", hash, PEPPER, 1)).toBe(false);
  });

  // [Boundary] different pepperVersion → false
  it("returns false when pepperVersion differs", () => {
    const code = "123456";
    const hash = hashOtp(code, PEPPER, 1);
    expect(verifyOtp(code, hash, PEPPER, 2)).toBe(false);
  });

  // [Boundary] wrong code of the same length → false
  it("returns false for a wrong code of the same length", () => {
    const hash = hashOtp("123456", PEPPER, 1);
    expect(verifyOtp("654321", hash, PEPPER, 1)).toBe(false);
  });

  // [Boundary] non-string code → false (covers typeof code !== "string" true branch)
  it("returns false when code is not a string", () => {
    const hash = hashOtp("123456", PEPPER, 1);
    expect(verifyOtp(123456 as unknown as string, hash, PEPPER, 1)).toBe(false);
  });

  // [Boundary] non-string hashHex → false (covers typeof hashHex !== "string" true branch, code is string)
  it("returns false when hashHex is not a string", () => {
    expect(verifyOtp("123456", 42 as unknown as string, PEPPER, 1)).toBe(false);
  });

  // [Boundary] hashHex shorter than expected HMAC hex (64 chars) → length mismatch → false
  it("returns false when hashHex has different length than expected HMAC hex", () => {
    // SHA-256 HMAC produces 64 hex chars. Pass a shorter hashHex to cover the
    // expectedHex.length !== hashHex.length true branch.
    expect(verifyOtp("123456", "tooshort", PEPPER, 1)).toBe(false);
  });

  // [Error] hashOtp with a missing pepper throws
  it("throws from hashOtp when pepper is missing", () => {
    expect(() => hashOtp("123456", "", 1)).toThrow("OTP_PEPPER required");
  });

  // [Error] verifyOtp with a missing pepper returns false (does not throw)
  it("returns false from verifyOtp when pepper is missing (no throw)", () => {
    const hash = hashOtp("123456", PEPPER, 1);
    expect(verifyOtp("123456", hash, "", 1)).toBe(false);
  });
});
