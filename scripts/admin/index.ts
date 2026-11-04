/* v8 ignore start -- CLI glue: commander 와이어링 + @clack I/O + env/db 동적 로딩.
   비즈니스 로직(조회·fallback·재설정·재검증)은 lib/admin/(테스트 대상)에 있고, 여기는 "코어 호출 + I/O"만 담당한다. */
import { Command } from "commander";
import * as p from "@clack/prompts";
import { assertSafeTarget, validateNewPassword, dbNameFromUrl } from "@/lib/admin/guards";
import { findUserByEmail, findUserWithKeyFallback } from "@/lib/admin/find-user";
import { resetUserPassword, verifyUserPassword } from "@/lib/admin/reset-password";
import { normalizeForStorageUse } from "@/lib/utils";

// 감사 로그 (spec §6-6): 비번·해시 절대 미포함.
function auditLog(action: string, targetEmail: string, success: boolean): void {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      action,
      targetEmail,
      actor: process.env.USER ?? process.env.SSH_CLIENT ?? "unknown",
      success,
    }),
  );
}

const program = new Command();
program.name("admin").description("계정 관리 CLI (find / reset-password)").version("1.0.0");

program
  .command("find")
  .argument("<email>", "조회할 이메일")
  .description("이메일로 계정 조회 (passwordHash 미노출)")
  .action(async (email: string) => {
    const { db } = await import("@/db"); // 읽기 전용 — prod 가드 불필요(spec §5)
    const { exact, hint } = await findUserWithKeyFallback(db, email);
    if (exact) {
      p.log.success("계정 발견");
      console.log({
        id: exact.id,
        email: exact.email,
        name: exact.name,
        emailVerifiedAt: exact.emailVerifiedAt,
        createdAt: exact.createdAt,
      });
      return;
    }
    if (hint) {
      p.log.warn(`정확히 일치하는 계정은 없습니다. 혹시 이 계정인가요? → ${hint.email}`);
    } else {
      p.log.error(`계정 없음: ${email}`);
    }
  });

program
  .command("reset-password")
  .argument("<email>", "재설정할 계정 이메일")
  .option("--force", "prod/미allow DB 안전 가드 우회 (DB명 타이핑 재확인)")
  .description("계정 비밀번호 재설정 (숨김 입력 → 확인 → 재설정)")
  .action(async (email: string, opts: { force?: boolean }) => {
    const force = Boolean(opts.force);
    const url = process.env.DATABASE_URL ?? "";

    // ⚠️ spec §6-2: db/index.ts는 import 즉시 연결하므로, 가드를 @/db import "前"에 실행.
    try {
      assertSafeTarget({ url, nodeEnv: process.env.NODE_ENV, force });
    } catch (e) {
      p.log.error(e instanceof Error ? e.message : String(e));
      process.exit(1);
    }

    if (force) {
      const dbName = dbNameFromUrl(url);
      // DB명이 비면 타이핑 재확인이 빈 입력(Enter)으로 통과돼 마지막 안전망이 무력화된다 → fail-closed.
      if (!dbName) {
        p.log.error("DATABASE_URL에서 DB 이름을 확인할 수 없어 --force 재확인을 진행할 수 없습니다.");
        process.exit(1);
      }
      const typed = await p.text({
        message: `⚠️ --force: 안전 가드를 우회합니다. 확인을 위해 DB 이름('${dbName}')을 정확히 입력하세요`,
      });
      if (p.isCancel(typed) || typed !== dbName) {
        p.log.error("DB 이름 불일치 — 중단합니다.");
        process.exit(1);
      }
    }

    const { db } = await import("@/db");
    const user = await findUserByEmail(db, email);
    if (!user) {
      p.log.error(`계정 없음: ${email} — 재설정할 수 없습니다.`);
      auditLog("reset-password", normalizeForStorageUse(email), false); // 감사 키는 정규화 폼으로 통일
      process.exit(1);
    }

    const confirmed = await p.confirm({
      message: `${user.email} (${user.name})의 비밀번호를 재설정할까요?`,
    });
    if (p.isCancel(confirmed) || !confirmed) {
      p.log.info("취소됨 — 변경 없음.");
      return;
    }

    const newPw = await p.password({ message: "새 비밀번호 (최소 8자)" });
    if (p.isCancel(newPw)) {
      p.log.info("취소됨.");
      return;
    }
    const policy = validateNewPassword(newPw);
    if (!policy.ok) {
      p.log.error(policy.error ?? "비밀번호 정책 위반");
      process.exit(1);
    }

    // 재설정 + 재검증(spec §5-7, 코어 verifyUserPassword). 실패(throw)해도 감사 로그를 남긴다(spec §6-5).
    let verified = false;
    try {
      const res = await resetUserPassword(db, email, newPw);
      verified = await verifyUserPassword(db, normalizeForStorageUse(email), newPw);
      auditLog("reset-password", res.email ?? "-", verified);
    } catch (e) {
      auditLog("reset-password", normalizeForStorageUse(email), false);
      p.log.error(e instanceof Error ? e.message : String(e));
      process.exit(1);
    }

    if (verified) {
      p.log.success(`재설정 완료: ${normalizeForStorageUse(email)}`);
    } else {
      p.log.error("재설정 검증 실패 (저장된 해시가 새 비밀번호와 불일치).");
      process.exit(1);
    }
  });

program
  .parseAsync()
  // 명령 완료 후 명시적 종료 — drizzle pg 풀의 idle 연결이 이벤트 루프를 살려둬
  // CLI가 hang하는 것을 방지한다 (D5 수동 검증에서 발견).
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
/* v8 ignore stop */
