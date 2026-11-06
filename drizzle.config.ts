import { defineConfig } from "drizzle-kit";

// drizzle-kit은 Next.js와 달리 .env.local을 읽지 않는다.
// loadEnvFile은 이미 설정된 환경 변수를 덮어쓰지 않으므로
// deploy:migrate, db:check-drift처럼 DATABASE_URL을 앞에 붙인 실행은 그 값이 우선한다.
try {
  process.loadEnvFile(".env.local");
} catch {
  // 파일이 없는 환경(CI 등)에서는 기존 방식대로 환경 변수만 사용한다.
}

export default defineConfig({
  schema: "./db/schema",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
