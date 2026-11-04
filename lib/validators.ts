import { z } from "zod";
import { normalizeForStorageUse, normalizeForKeyUse } from "@/lib/utils";

export const createTaskSchema = z.object({
  categoryId: z.string().uuid(),
  strategyId: z.string().uuid(),
  studyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().min(1),
});

export const createCategorySchema = z.object({
  name: z.string().min(1).max(50),
  iconName: z.string().min(1),
  colorHex: z.string().regex(/^[0-9A-Fa-f]{6}$/),
});

export const updateCategorySchema = createCategorySchema.partial();

export const createStrategySchema = z.object({
  name: z.string().min(1).max(50),
  intervals: z.array(z.number().int().positive()).min(1),
});

export const completeReviewSchema = z.object({
  rating: z.number().int().min(0).max(3).optional(),
});

// Task 0.5: signupSchema + verifySchema transform → emailRaw/emailStorage/emailKey 산출
export const signupSchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(8),
    name: z.string().min(1).max(50),
  })
  .transform(({ email, password, name }) => ({
    emailRaw: email,
    emailStorage: normalizeForStorageUse(email),
    emailKey: normalizeForKeyUse(email),
    password,
    name,
  }));

export const verifySchema = z
  .object({
    email: z.string().email(),
    // OTP는 정확히 6자리 숫자(generateOtp). 형식 제약을 schema 경계에서 강제해
    // 비정상 길이 code가 verifyOtp의 HMAC 연산까지 도달(연산 timing/DoS 증폭)하는 것을 차단한다.
    // (rl-verify F-A) 형식 위반은 schema 400(enforceMinLatency 적용 경로)으로 거절된다.
    code: z.string().regex(/^\d{6}$/),
  })
  .transform(({ email, code }) => ({
    emailStorage: normalizeForStorageUse(email),
    emailKey: normalizeForKeyUse(email),
    code,
  }));

// 소셜 첫 로그인 후 이름 입력. 이름 규칙은 이메일 가입(signupSchema.name)과 같다.
// 회원번호는 body로 받지 않는다 — 암호화된 세션 쿠키에서만 읽는다(readPendingSocial).
export const socialSignupSchema = z.object({
  name: z.string().min(1).max(50),
});
