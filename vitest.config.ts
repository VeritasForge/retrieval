import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.tsx"],
    // .claude: 작업용 저장소 복사본(.claude/worktrees)의 테스트가 함께 도는 것을 막는다.
    exclude: ["node_modules", ".next", "dist", ".claude/**"],
    // Node 25부터 전역 localStorage가 기본으로 생기는데(저장 파일을 안 주면 값은 undefined),
    // Vitest는 전역에 이미 있는 이름은 jsdom 것으로 덮어쓰지 않아 jsdom 테스트의 localStorage가 undefined가 된다.
    // Node 내장 저장소를 꺼서 jsdom의 localStorage가 쓰이게 한다.
    execArgv: ["--no-experimental-webstorage"],
    // coverage 계측(v8) 시 PGLite migrate가 기본 5s 타임아웃을 초과하는 환경 이슈 대응.
    // 기존 비-PGLite 테스트엔 무해 (정상 통과는 한참 빨리 끝나므로 상한만 늘림).
    testTimeout: 30000,
    hookTimeout: 30000,
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      // denylist (default-closed, rl-verify V4): 소스 전체를 분모에 넣고 생성물만 제외 →
      // 테스트 없는 새 파일(co-located 컴포넌트·proxy·stores·db 로직)이 기본 포함되어 0%로 잡힘.
      // exclude는 include 매칭 이후에 적용되어 우선한다 (Vitest 4 동작)
      include: [
        "lib/**/*.ts",
        "components/**/*.{ts,tsx}",
        "app/**/*.{ts,tsx}",
        "stores/**/*.ts",
        "db/**/*.ts",
        "proxy.ts",
      ],
      // 생성물 / glue / 순수 선언만 제외 (빼는 건 눈에 보이는 diff로)
      exclude: [
        "components/ui/**",                 // shadcn 생성물 (손수정분은 추후 v8 ignore)
        "app/**/layout.tsx",                // Next.js 레이아웃 boilerplate
        "app/api/auth/\\[...nextauth\\]/**", // next-auth handlers re-export (literal [...] escaped — glob char-class otherwise)
        "db/index.ts",                      // drizzle 연결 1줄 glue
        "db/schema/**",                     // 테이블 선언 (실행 로직 없음)
        "**/*.test.{ts,tsx}",
        "**/*.d.ts",
      ],
      // Phase 5: 전 범위 100% 달성 후 잠금. include 범위 내 신규 미커버 코드 발생 시
      // 커버리지 실행이 exit≠0 으로 실패 → 회귀 영구 차단.
      thresholds: {
        100: true,
      },
    },
  },
});
