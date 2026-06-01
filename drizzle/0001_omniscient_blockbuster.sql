CREATE TABLE "pending_signups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"email_key" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"otp_hash" text NOT NULL,
	"pepper_version" integer DEFAULT 1 NOT NULL,
	"attempt_id" uuid NOT NULL,
	"expires_at" timestamp NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_sent_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "pending_signups_email_unique" UNIQUE("email"),
	CONSTRAINT "pending_signups_email_key_unique" UNIQUE("email_key")
);
--> statement-breakpoint
CREATE TABLE "signup_rate_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"sent_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified_at" timestamp;--> statement-breakpoint
CREATE INDEX "signup_rate_limits_key_idx" ON "signup_rate_limits" USING btree ("key","sent_at");--> statement-breakpoint
-- Task 1.4 Step 2 (v9): expression unique index. drizzle-kit이 자동 생성하지 않으므로 수동 추가.
-- spec §4-3 안전망: 대소문자 무관 이메일 유일성 보장 (storage form은 이미 lower이나 이중 방어).
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_lower_idx" ON "users" (lower("email"));