import { pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * 소셜 로그인 계정 연결 테이블.
 * (provider, providerAccountId)가 한 소셜 계정을 유일하게 식별한다.
 * 카카오의 이름·이메일·프로필 이미지는 저장하지 않고 회원번호만 providerAccountId로 둔다.
 */
export const userIdentities = pgTable(
  "user_identities",
  {
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })],
);
