import { pgTable, text, timestamp, uuid, index } from "drizzle-orm/pg-core";

/**
 * 회원가입 rate-limit sliding window 카운터 (spec §4-2).
 * COUNT-then-INSERT는 단일 트랜잭션 + pg_advisory_xact_lock(hashtext(key))로 직렬화.
 *
 * key 패턴:
 *  - "email:<emailKey>"                 — 일 10통 발송 한도
 *  - "notify-already-signed:<emailKey>" — 일 1통 dedupe
 *  - "verify-attempt:<emailKey>"        — 30일 sliding window, 10회 lockout
 *  - "v4:1.2.3.4" / "v6:2001:db8:0:0"   — IP /64 시간당 20
 *
 * GC: 1% 확률 DELETE WHERE sent_at < now() - interval '31 days'. (v5: id uuid PK)
 */
export const signupRateLimits = pgTable(
  "signup_rate_limits",
  {
    id: uuid("id").defaultRandom().primaryKey(), // v5: uuid PK
    key: text("key").notNull(),
    sentAt: timestamp("sent_at").defaultNow().notNull(),
  },
  (t) => [index("signup_rate_limits_key_idx").on(t.key, t.sentAt)],
);
