import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import vitest from "@vitest/eslint-plugin";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.test.{ts,tsx}"],
    plugins: { vitest },
    rules: {
      // assertion 없는 테스트를 에러로 — 가짜 테스트 floor
      "vitest/expect-expect": "error",
      // unawaited .rejects/.resolves 등 잘못된 expect 사용 차단 (async 에러 테스트 false-green 방지)
      "vitest/valid-expect": "error",
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
    // 작업용 저장소 복사본(.claude/worktrees)과 그 안의 빌드 결과물
    ".claude/**",
  ]),
]);

export default eslintConfig;
