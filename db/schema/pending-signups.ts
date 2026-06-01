import { pgTable, text, timestamp, integer, uuid } from "drizzle-orm/pg-core";

/**
 * 회원가입 OTP 선검증 임시 보관 테이블 (spec §4-1).
 * 코드 검증 통과 시 users로 승격 후 삭제. 10분 만료 + lazy GC.
 *
 * - email:    normalizeForStorageUse(원본) — 발송 대상·display용 (storage form)
 * - emailKey: normalizeForKeyUse(원본) — Gmail-class dot/+alias strip된 식별 키 (v9 P1-4)
 *             upsert/lookup은 emailKey 기준 → Gmail-class 변종 중복 pending 방지
 * - passwordHash: bcrypt(12)
 * - otpHash:      HMAC-SHA-256 hex
 * - attemptId:    HttpOnly 쿠키로만 전달되는 browser-bound nonce (pending takeover 방어)
 */
export const pendingSignups = pgTable("pending_signups", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(), // storage form (발송 대상)
  emailKey: text("email_key").notNull().unique(), // v9 P1-4: Gmail-class strip 식별 키
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  otpHash: text("otp_hash").notNull(),
  pepperVersion: integer("pepper_version").default(1).notNull(),
  attemptId: uuid("attempt_id").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  attempts: integer("attempts").default(0).notNull(),
  lastSentAt: timestamp("last_sent_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
