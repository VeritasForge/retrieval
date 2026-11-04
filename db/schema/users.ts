import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// ⚠️ 수동 관리 인덱스 — drizzle 스냅샷 미추적:
//   drizzle/0001_omniscient_blockbuster.sql 에서 수동 추가한
//   `users_email_lower_idx` (UNIQUE INDEX ON users (lower(email)))는 expression index라
//   drizzle-kit이 자동 생성하지 않으며 drizzle/meta/0001_snapshot.json 에도 없다.
//   향후 `drizzle-kit generate` 결과를 적용할 때 이 인덱스를 DROP하는 diff가 섞이지
//   않도록 주의할 것 (생성 SQL은 마이그레이션 파일에 영구 보존됨). spec §4-3 대소문자
//   무관 이메일 유일성 안전망(storage form은 이미 lower이나 이중 방어).

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  // nullable — 카카오 사용자는 이메일이 없다. PG unique는 NULL끼리 충돌하지 않는다.
  email: text("email").unique(),
  name: text("name").notNull(),
  // nullable — 소셜 로그인 사용자는 비밀번호가 없다.
  passwordHash: text("password_hash"),
  // Task 1.3: OTP 선검증 통과 시점. nullable — 기존 1행은 Task 1.0 backfill(now())로 채움.
  emailVerifiedAt: timestamp("email_verified_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
