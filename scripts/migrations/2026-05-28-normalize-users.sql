-- Task 1.0 (v9 P0-1, v10 F-008): 기존 users 데이터 정규화 + email_verified_at backfill
-- 적용 시점: Task 1.5 Step 3a (drizzle migrate로 email_verified_at 컬럼 추가된 후)
-- 전제: spec §4-3 "빈 DB 가정 깨짐" 분기 — 현재 users 1행(test@test.com) 존재
--
-- 실행:
--   docker exec -i retrieval-db-1 psql -U retrieval -d retrieval \
--     < scripts/migrations/2026-05-28-normalize-users.sql

\set ON_ERROR_STOP on

BEGIN;

-- 1) 충돌 검사: 정규화 시 동일 이메일로 합쳐지는 행이 있는지 확인.
--    결과가 1건 이상이면 수동 resolve 필요 → 트랜잭션 롤백 후 중단.
DO $$
DECLARE
  conflict_count int;
BEGIN
  SELECT count(*) INTO conflict_count
  FROM (
    SELECT lower(btrim(email)) AS new_email
    FROM users
    GROUP BY lower(btrim(email))
    HAVING count(*) > 1
  ) dup;

  IF conflict_count > 0 THEN
    RAISE EXCEPTION 'Email normalization conflict: % duplicate group(s). Manual resolve required.', conflict_count;
  END IF;
END $$;

-- 2) 이메일 정규화 (lower + trim). 이미 정규형인 행은 no-op.
UPDATE users
SET email = lower(btrim(email))
WHERE email <> lower(btrim(email));

-- 3) email_verified_at backfill (v10 F-008: cutoff 가드로 마이그레이션 이후 신규 가입 user 무차별 백필 방지).
--    마이그레이션 적용 시점 이전(created_at < cutoff) + 아직 NULL인 기존 행만 대상.
UPDATE users
SET email_verified_at = now()
WHERE email_verified_at IS NULL
  AND created_at < '2026-05-29 00:00:00+00';

-- 4) 검증 출력 (적용 결과 확인용)
SELECT id, email, email_verified_at FROM users;

COMMIT;
