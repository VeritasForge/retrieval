# retrieval

간격 반복(spaced repetition) 기반의 학습 복습 관리 웹 애플리케이션입니다. 회원가입한 사용자가 각자 학습 항목(task)을 카테고리별로 등록하면, 고정 간격 또는 SM-2(SuperMemo-2) 알고리즘 기반 전략에 따라 복습 일정이 자동 생성되고, 대시보드에서 통계·히스토리를 확인할 수 있습니다.

## 기술 스택

- **프레임워크**: Next.js 16 (App Router), React 19, TypeScript
- **인증**: NextAuth(Auth.js) v5 (JWT 세션, 이메일 + 카카오 로그인)
- **DB / ORM**: PostgreSQL + Drizzle ORM
- **UI**: Tailwind CSS 4, `@base-ui/react`(Radix UI 아님), shadcn, Zustand, SWR
- **이메일**: Gmail SMTP (Nodemailer)
- **테스트**: Vitest, Testing Library

## 시작하기

### 사전 요구사항

- Node.js
- Docker (로컬 PostgreSQL 실행용, `docker compose` 서브커맨드 필요)

### 1. 의존성 설치

```bash
npm install
```

### 2. 환경변수 설정

```bash
cp .env.example .env.local
```

`.env.local`에 아래 값을 채워야 합니다.

| 변수 | 설명 | 생성 방법 |
|---|---|---|
| `DATABASE_URL` | PostgreSQL 접속 문자열 | `.env.example` 기본값 그대로 사용 가능 (아래 `docker-compose.yml` 설정과 일치) |
| `AUTH_SECRET` | NextAuth 세션 쿠키 서명/암호화 키 | `openssl rand -base64 32` |
| `OTP_PEPPER` | 회원가입 이메일 인증코드(OTP)를 해싱할 때 쓰는 서버 전용 비밀키. DB에는 OTP 원문 대신 이 키로 만든 HMAC 해시만 저장됨 | `openssl rand -base64 32` |
| `OTP_PEPPER_VERSION` | `OTP_PEPPER` 로테이션(교체)용 버전 번호. 최초에는 `1` | 로테이션 시에만 증가 |
| `GMAIL_USER` | 회원가입 인증 메일을 발송하는 Gmail 주소(발신자 주소로도 사용됨) | 발송에 쓸 Gmail 계정 |
| `GMAIL_APP_PASSWORD` | 위 Gmail 계정의 Google 앱 비밀번호(16자리). 일반 로그인 비밀번호가 아님 | Google 계정 > 보안 > 2단계 인증 켜기 > [앱 비밀번호](https://myaccount.google.com/apppasswords) 발급 |
| `AUTH_KAKAO_ID` | 카카오 로그인 REST API 키 | Kakao Developers > 내 애플리케이션 > [앱] > [플랫폼 키] > [REST API 키] (아래 "카카오 로그인 설정" 참고) |
| `AUTH_KAKAO_SECRET` | 카카오 로그인 클라이언트 시크릿 코드 | 같은 [REST API 키] 화면의 [클라이언트 시크릿] 코드 |

**이메일 발송 제약 (Gmail SMTP)**: 메일은 `smtp.gmail.com:465`로 `GMAIL_USER` 계정에서 발송되므로 발신자 주소를 바꿀 수 없고, 앱 비밀번호를 발급하려면 해당 계정에 2단계 인증이 켜져 있어야 합니다. 개인 Gmail 계정은 하루 발송량 한도가 있어 대량 발송에는 적합하지 않습니다.

### 카카오 로그인 설정

카카오 로그인을 쓰려면 Kakao Developers에서 앱을 만들고 아래를 설정한 뒤 `AUTH_KAKAO_ID`, `AUTH_KAKAO_SECRET`을 `.env.local`과 Vercel Production에 등록합니다.

1. [Kakao Developers](https://developers.kakao.com)에서 애플리케이션을 만듭니다.
2. `[카카오 로그인] > [사용 설정]` 상태를 ON으로 켭니다.
3. `[앱] > [플랫폼 키] > [REST API 키]`에서 카카오 로그인 리다이렉트 URI 두 개를 등록합니다. 등록하지 않으면 로그인 후 카카오가 콜백 주소를 거부합니다.
   - `http://localhost:3000/api/auth/callback/kakao`
   - `https://<배포 도메인>/api/auth/callback/kakao` (예: `https://retrieval-sigma.vercel.app/api/auth/callback/kakao`)
4. 같은 화면에서 `[클라이언트 시크릿]`이 ON인지 확인하고, 그 코드를 `AUTH_KAKAO_SECRET`으로 씁니다. REST API 키는 `AUTH_KAKAO_ID`입니다.
5. `[동의항목]`은 설정하지 않습니다. 이 앱은 카카오가 주는 이름·이메일·프로필 이미지를 저장하지 않고 회원번호만 사용합니다.

### 3. 데이터베이스 실행 및 마이그레이션

```bash
npm run db:up       # docker compose로 PostgreSQL 컨테이너 기동 (localhost:5433)
npm run db:migrate  # drizzle/ 아래 마이그레이션 적용
```

> ⚠️ `drizzle.config.ts`는 `.env.local`을 자동으로 읽지 않습니다. `npm run db:migrate`/`db:push`/`db:generate`가 `DATABASE_URL: undefined` 에러로 실패하면, 아래처럼 인라인으로 값을 넘겨서 실행하세요.
> ```bash
> DATABASE_URL="postgresql://retrieval:retrieval@localhost:5433/retrieval" npx drizzle-kit migrate
> ```

### 4. 개발 서버 실행

```bash
npm run dev
```

`http://localhost:3000`에서 확인할 수 있습니다.

## 주요 기능

- **회원가입/로그인**: 이메일 OTP 2단계 인증 가입(`/signup` → `/signup/verify`), rate limiting, 세션 관리
- **학습 관리**: 카테고리(`categories`)별 학습 항목(`tasks`) 등록
- **복습 전략(`strategies`)**: 고정 간격(`fixed`) 또는 SM-2 간격반복 알고리즘 중 선택
- **복습 일정(`review-schedules`)**: 전략에 따라 자동 생성되는 복습 스케줄, 완료/건너뜀 상태 및 평가(rating) 기록
- **통계/히스토리**: 대시보드에서 복습 이력과 통계 확인
- **관리자 CLI**: 웹 UI 없이 커맨드라인으로 계정을 조회/관리 (아래 참고)

## 사용 가능한 스크립트

| 명령 | 설명 |
|---|---|
| `npm run dev` | Next.js 개발 서버 실행 |
| `npm run build` | 프로덕션 빌드 |
| `npm run start` | 프로덕션 서버 실행 |
| `npm run lint` | ESLint 검사 |
| `npm run test` | Vitest 테스트 1회 실행 |
| `npm run test:watch` | Vitest watch 모드 |
| `npm run test:coverage` | 커버리지 포함 테스트 |
| `npm run db:up` / `db:down` | PostgreSQL 컨테이너 기동/종료 |
| `npm run db:migrate` | 마이그레이션 적용 |
| `npm run db:push` | 스키마를 DB에 직접 반영 (개발용) |
| `npm run db:generate` | 스키마 변경사항으로 마이그레이션 파일 생성 |
| `npm run db:check-drift` | 스키마와 마이그레이션 파일의 불일치(drift) 검사 |
| `npm run db:studio` | Drizzle Studio(DB GUI) 실행 |
| `npm run deploy` | Vercel 프로덕션 수동 배포 (기본은 `main` 푸시 시 자동 배포) |
| `npm run deploy:migrate` | 프로덕션 DB(Neon)에 마이그레이션 적용 |
| `npm run deploy:env-ls` | Vercel 프로덕션 환경변수 목록 확인 |
| `npm run admin` | 계정 관리 CLI 실행 (아래 참고) |

## 관리자 CLI

`scripts/admin/`에 위치한 커맨드라인 도구로, 별도 웹 관리자 페이지 없이 계정을 조회/관리합니다.

```bash
npm run admin -- find <email>            # 비밀번호 해시를 제외한 계정 정보 조회
npm run admin -- reset-password <email>  # 대화형 비밀번호 재설정 (재검증 + 감사 로그 포함)
```

프로덕션 DB 오조작을 막기 위한 `--force` 세이프가드가 포함되어 있습니다.

## 프로젝트 상태

활발히 개발 중이며, 최근에는 회원가입/인증 보안 강화(열거·타이밍 공격 방어, rate limiting)와 관리자 도구에 집중하고 있습니다.

## 배포

Vercel(Hobby, `main` 푸시 시 자동 배포) + Neon(무료, Vercel Marketplace 연동)에 배포되어 있습니다.

- **프로덕션 URL**: https://retrieval-sigma.vercel.app
- **필수 Production 환경변수**: `DATABASE_URL`(Neon 연동 시 자동 등록), `AUTH_SECRET`, `OTP_PEPPER`, `OTP_PEPPER_VERSION`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `AUTH_KAKAO_ID`, `AUTH_KAKAO_SECRET`, `APP_HOSTS`
  - ⚠️ `APP_HOSTS`(배포 도메인 목록, 예: `retrieval-sigma.vercel.app`)를 빠뜨리면 `lib/utils.ts`의 same-origin 검사(`assertSameOriginJsonRequest`)가 실패해 회원가입 API가 403을 반환합니다.
  - `AUTH_SECRET`·`OTP_PEPPER`는 로컬 개발용과 별도의 값을 사용해야 합니다.
- **배포 순서**: DB 구조 변경이 있으면 반드시 `npm run deploy:migrate`를 **먼저** 실행한 뒤 코드를 배포합니다. `main`에 푸시하는 순간 코드가 배포되므로, 마이그레이션은 푸시 **전에** 적용해야 합니다. 카카오 로그인 코드는 `user_identities` 테이블(마이그레이션 `0002`)을 조회하므로, 마이그레이션 전에 배포하면 카카오 로그인이 테이블 없음 오류로 실패합니다.
- **배포(자동)**: `main`에 푸시하면 Vercel이 운영에 배포합니다. Vercel 프로젝트가 이 GitHub 저장소에 연결되어 있기 때문이며, 다른 브랜치를 푸시하면 미리보기 배포가 만들어집니다. 연결 상태는 `vercel project inspect retrieval`의 Git 항목으로 확인하고, `vercel git disconnect`로 끊을 수 있습니다.
- **배포(수동)**: `npm run deploy` — 푸시 없이 로컬 상태를 바로 운영에 올릴 때 씁니다.
- **마이그레이션**: `npm run deploy:migrate`
- **TODO**: 현재 개인 Gmail 계정(`GMAIL_USER`)으로 발송하므로 하루 발송 한도가 있음. 가입자가 늘어 한도를 넘기면 커스텀 도메인 기반 발송 서비스로 옮겨야 함.

## 라이선스

별도 오픈소스 라이선스를 채택하지 않은 비공개(All rights reserved) 프로젝트입니다. `package.json`의 `"private": true`는 npm 배포 방지용 플래그이며, 저장소에 LICENSE 파일은 포함되어 있지 않습니다.
