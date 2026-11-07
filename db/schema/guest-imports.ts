import { pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * 게스트 기록 가져오기 이력. 같은 게스트 기록(guestId)을 두 번 가져오지 않도록 막는다.
 * 가져오기 트랜잭션 안에서 이 행을 먼저 INSERT ... ON CONFLICT DO NOTHING으로 기록하고,
 * 이미 있으면 "이미 가져옴"으로 응답한다. 가져오기가 실패하면 이 행도 함께 롤백된다.
 */
export const guestImports = pgTable("guest_imports", {
  guestId: uuid("guest_id").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  importedAt: timestamp("imported_at").defaultNow().notNull(),
});
