# 플랜: Link Preview 정확도 개선 (D + E + 도메인 아이콘)

## 배경

직전 ce-debug + rl-verify 세션에서 다음을 확인:
- LeetCode 같은 Cloudflare-strict 사이트는 자체 서버 fetch로 메타데이터 수집 불가 (12-UA 실험 + 1차 출처 검증 완료)
- 일반 사이트도 `<title>`만 보는 현재 파서는 `og:title`을 놓침 (latent 정확도 손실)
- LeetCode 같은 차단 사이트는 favicon도 못 받으므로 generic LinkIcon만 표시됨

이 PR은 fetch 메커니즘은 그대로 두되, **fallback 품질을 끌어올려** "차단된 사이트도 사용자가 알아볼 수 있는 카드"가 되도록 한다.

## 1. 완료조건 (Completion Criteria)

- [ ] `lib/url-hint.ts` 생성 — `getUrlHint(url): string | null` 순수 함수, 마지막 path segment를 kebab/snake/공백 → Title Case 변환. 의미 없는 token(순수 숫자, generic stop-list, 확장자) 만나면 직전 segment로 폴백
- [ ] `lib/html-metadata.ts` 확장 — `og:title` → `twitter:title` → `<title>` 우선순위 파싱
- [ ] `lib/domain-icon.ts` 생성 — **`ICON_REGISTRY` 객체 + `IconKey = keyof typeof ICON_REGISTRY`** 패턴. LeetCode → `code-2`로 시작, 매핑 확장 시 컴포넌트 수정 불필요
- [ ] `app/api/url-metadata/route.ts` — Metadata 타입에 `iconKey: IconKey | null` 필드 추가, 폴백 체인에 hint + icon 통합. **캐시 키 변경하지 않음** (개발 환경: 검증 전 `rm -rf .next/cache` + dev server 재시작으로 초기화)
- [ ] `components/review/url-mention.tsx` — `iconKey` 받으면 `ICON_REGISTRY[iconKey]` 아이콘 렌더링. **로딩 중(`data === undefined`)에는 LinkIcon 유지**, 데이터 도착 후만 favicon/iconKey 적용. 아이콘 모두 `h-3 w-3` + `aria-hidden`. truncate는 `max-w-[20ch]` 적용
- [ ] 모든 신규 파일에 `*.test.ts` 작성: `[Happy]` `[Boundary]` `[Error]` 카테고리 각 1개 이상
- [ ] `npm test` 통과 (Next.js + Vitest 프로젝트, baseline 회귀 없음)
- [ ] `npm run lint` 통과
- [ ] 수동 검증: `https://leetcode.com/problems/first-bad-version` 입력 시 "First Bad Version" + Code2 아이콘 표시
- [ ] 수동 검증: `https://leetcode.com/problems/number-of-1-bits` 입력 시 "Number Of 1 Bits" + Code2 아이콘 표시

## 2. 금지사항 (Don'ts)

- 도메인 allowlist 방식으로 hint 적용 ❌ → **범용 (path 마지막 segment 항상 시도)** 으로 적용
- hint임을 시각적으로 표시 ("· LeetCode" 같은 suffix) ❌ → **그냥 title처럼 표시**
- 기존 테스트(`route.test.ts`, `url-mention.test.tsx` 등) 수정/삭제 ❌ → 추가만 가능. 기존 테스트가 깨지면 코드 수정으로 해결
- og:title 추가하면서 `<title>` 폴백 제거 ❌ → **우선순위만 변경**, 기존 fallback 유지
- 외부 서비스 (microlink 등) 추가 ❌ → 이번 PR 범위 아님
- `unstable_cache`에 빈 결과 14일 박는 위험 ❌ → **이번에는 캐시 분리 안 함** (별도 작업으로 분리, 이 PR scope 외)
- 아이콘 매핑을 inline switch로 한 컴포넌트에 박지 마 ❌ → **`lib/domain-icon.ts`의 ICON_REGISTRY 객체로 분리**해서 매핑 확장 시 컴포넌트 수정 불필요
- lucide-react를 dynamic import로 가져오지 마 ❌ → **named static import만 사용** (`import { Code2 } from "lucide-react"`). dynamic import는 tree-shaking이 깨져 전체 라이브러리가 bundle에 포함됨

## 3. 고려사항 (Considerations)

### 엣지 케이스 (url-hint)

**토크나이저 규칙 (구현 명세)**:
- segment를 정규식 `/[-_\s.]+/` 로 split (kebab/snake/공백/점 모두 분리자)
- 각 token의 첫 글자 대문자, 나머지 lowercase 유지
- 마지막에 공백으로 join
- 변환 전 `decodeURIComponent` 적용 (try/catch로 가드)
- 확장자 `.html`, `.htm`, `.php`, `.aspx`, `.jsp` 등은 토크나이저 진입 전 strip

**폴백 규칙 (noise pop until clean)**:
- segment 리스트의 끝에서부터 "의미 없는 token"을 하나씩 제거. 첫 번째 의미 있는 segment에서 멈춤. 다 비면 null
- 의미 없는 token 정의:
  - 순수 숫자 (`/^\d+$/`)
  - Stop-list: `questions`, `pull`, `issues`, `blob`, `tree`, `commit`, `commits`, `wiki`, `edit`, `details`, `index`, `home`, `main`, `master`, `latest`, `v1`, `v2`, `v3`
  - 빈 문자열

**구체 예시**:
- `https://example.com/` → null
- `https://example.com/foo/` (trailing slash) → "Foo"
- `https://example.com/foo?x=1` (쿼리) → "Foo"
- `https://github.com/owner/repo/issues/1234` → pop 1234 → pop issues → "Repo"
- `https://stackoverflow.com/questions/12345678` → pop 12345678 → pop questions → null (depth 다 소진)
- `https://example.com/foo/bar/123` → pop 123 → "Bar"
- `https://example.com/123` (전체 숫자) → pop 123 → null (empty)
- `https://docs.example.com/intro.html` (확장자 strip) → "Intro"
- `https://example.com/article/v2` → pop v2 → "Article"

**기타**:
- `not-a-url` → null (try/catch)
- 한국어 URL encoding (`%ED%95%9C%EA%B5%AD`) → decodeURIComponent 후 변환
- malformed escape (`%E3%`) → URIError 가드로 null
- 매우 긴 slug → 단순 변환 (UI에서 `max-w-[20ch]` truncate)
- 동일 도메인 서브페이지(`/problems/X` vs `/problems/X/solutions`)는 각각 독립 segment로 표시됨 — 허용된 동작

### og:title 우선순위
- `og:title` (Open Graph 표준 1차) > `twitter:title` (소셜 미리보기) > `<title>` (브라우저 탭)
- 각 단계에서 빈 문자열은 다음 후보로 폴스루

### icon 매핑 확장성 (Registry 패턴)
- `lib/domain-icon.ts` 내부에 두 개의 const 객체:
  ```ts
  export const ICON_REGISTRY = {
    "code-2": Code2,
    // 향후 추가: "github": Github, "video": Video, ...
  } as const;
  export type IconKey = keyof typeof ICON_REGISTRY;

  const DOMAIN_MAP: Record<string, IconKey> = {
    "leetcode.com": "code-2",
  };
  ```
- 도메인 정규화: `www.` 제거, 소문자 변환 후 `DOMAIN_MAP` 매칭
- 확장 시 두 객체에 엔트리 추가만, `url-mention.tsx` 수정 불필요
- `url-mention.tsx`에서는 `const Icon = iconKey ? ICON_REGISTRY[iconKey] : null; ... <Icon ... />` 패턴

### 로딩 / 상태 처리
- SWR `data === undefined && !error` (로딩 중) → **LinkIcon 유지** (시각적 중립성 — 로딩 중에는 도메인-특화 아이콘이 아직 결정되지 않음을 표현)
- 데이터 도착 후 — favicon 우선, favicon 로드 실패(`onError`) 시 iconKey 폴백, iconKey 없으면 LinkIcon
- 모든 아이콘에 `h-3 w-3` + `aria-hidden` 적용 (기존 LinkIcon/favicon과 일치)
- 라벨 truncate: `<span className="truncate max-w-[20ch]">` — 인라인 컨텍스트에서 작동 보장

### Runtime 안전 가드 (server-client 버전 스큐 대비)
- `ICON_REGISTRY[iconKey]`가 undefined를 반환할 수 있음 (구버전 클라이언트가 신규 iconKey 받는 경우)
- url-mention.tsx에서 반드시 `?? LinkIcon` 폴백 사용
- T3 [Error] 케이스에 unknown iconKey 처리 검증 포함

### TDD 카테고리 (CLAUDE.md 규칙)
- 각 Task RED phase에 [Happy] [Boundary] [Error] 최소 1개씩 필수

## 4. 제약사항 (Constraints)

- 런타임: Next.js 16 + Node.js
- HTML 파서: 이미 설치된 `node-html-parser@7.1.0` 사용 (새 패키지 추가 금지)
- 아이콘 라이브러리: 이미 설치된 `lucide-react` 사용. **package.json에서 `~1.7.0`으로 핀 변경** (minor rename 리스크 격리 — Code → CodeXml 같은 사례 빈번)
- 테스트 러너: vitest (이미 설정됨)
- UI 라이브러리 규칙 (`.claude/rules/ui-library.md`): Base UI 컴포넌트. 이번 변경은 lucide-react 아이콘만 추가하므로 영향 없음
- Test Protection Protocol (`.claude/rules/protection-protocol.md`): 변경 전 `npm test` baseline 확보, 변경 후 전체 재실행, 회귀 발생 시 알림

## 5. 스킬 검색 (Skill Discovery)

### Memory 매핑 확인 결과
이전 매핑 테이블 없음 (`grep`으로 확인) → fresh 검색 진행.

### 이 작업에 적용 가능한 스킬/agent

| 스킬/Agent | 출처 | 용도 | 적용 Task |
|----------|------|------|---------|
| `vercel-react-best-practices` | global skill | React/Next.js 패턴 검토 | T4, T5 (route.ts, url-mention.tsx 변경 시) |
| `superpowers:test-driven-development` | global skill | RED-GREEN-REFACTOR 강제 | T1, T2, T3 (모든 신규 모듈) |
| `code-reviewer` agent | global agent | 변경 후 코드 리뷰 | 모든 Task 완료 후 |
| `/rl` | global skill | Task별 검증, 최종 검증 | Task별 + 플랜 최종 |
| `/commit` 또는 `compound-engineering:ce-commit-push-pr` | global skill | PR 생성 | 플랜 완료 후 |

## 6. Task List

### T1: `lib/url-hint.ts` (D — 범용 path hint)

- **완료조건**: `getUrlHint(url: string): string | null` 함수가 아래 14개 테스트 통과. 구현 명세는 고려사항의 토크나이저 규칙 + 폴백 규칙(noise pop until clean) 절을 따름
- **스킬 매핑**: `superpowers:test-driven-development`
- **TDD 카테고리**:
  - [Happy] `https://leetcode.com/problems/first-bad-version` → "First Bad Version"
  - [Happy] `https://example.com/foo-bar` (kebab) → "Foo Bar"
  - [Happy] `https://example.com/foo_bar` (snake) → "Foo Bar"
  - [Boundary] `https://example.com/foo/` (trailing slash) → "Foo"
  - [Boundary] `https://example.com/foo?x=1` (쿼리) → "Foo"
  - [Boundary] `https://example.com/` (path 없음) → null
  - [Boundary] `https://github.com/owner/repo/issues/1234` (pop 1234 → pop issues) → "Repo"
  - [Boundary] `https://stackoverflow.com/questions/12345678` (pop 모두) → null
  - [Boundary] `https://example.com/foo/bar/123` → "Bar"
  - [Boundary] `https://example.com/123` (전체 숫자) → null
  - [Boundary] `https://docs.example.com/intro.html` (확장자 strip) → "Intro"
  - [Boundary] `https://example.com/article/v2` (v2 pop) → "Article"
  - [Error] `"not-a-url"` (invalid URL) → null (예외 던지지 않음)
  - [Error] `"https://example.com/%E3%"` (malformed escape sequence) → null (URIError 던지지 않음)

### T2: `lib/html-metadata.ts` 확장 (E — og/twitter:title)

- **완료조건**: 우선순위 `og:title > twitter:title > <title>` 동작. 빈 문자열 폴스루. 기존 `lib/html-metadata.test.ts` 모두 통과 + 새 테스트 4개 통과
- **스킬 매핑**: `superpowers:test-driven-development`
- **TDD 카테고리**:
  - [Happy] `<title>X</title><meta property="og:title" content="Y">` → "Y"
  - [Boundary] og:title 없음, twitter:title 있음 → twitter 사용
  - [Boundary] og:title="" (빈 문자열) → twitter 또는 `<title>` 폴백
  - [Error] 잘못된 HTML (parse 실패 시) → 기존 동작 유지 (`{title: null, faviconUrl: null}`)

### T3: `lib/domain-icon.ts` (Registry 패턴 도메인 아이콘 매핑)

- **완료조건**: 
  - `ICON_REGISTRY = { "code-2": Code2 } as const` export (lucide-react `Code2` named static import)
  - `type IconKey = keyof typeof ICON_REGISTRY` export
  - `getDomainIconKey(url: string): IconKey | null` 구현, `leetcode.com` → "code-2"
  - 아래 6개 테스트 통과
- **스킬 매핑**: `superpowers:test-driven-development`
- **TDD 카테고리**:
  - [Happy] `https://leetcode.com/problems/two-sum` → "code-2"
  - [Boundary] `https://www.leetcode.com/...` (서브도메인) → "code-2" (www. 제거 후 매칭)
  - [Boundary] `https://LEETCODE.com/...` (대문자) → "code-2" (소문자 변환 후 매칭)
  - [Boundary] `https://other.com/...` (매핑 없음) → null
  - [Boundary] runtime: `ICON_REGISTRY["unknown-key" as IconKey]` → undefined (`url-mention.tsx`는 `?? LinkIcon`로 가드)
  - [Error] `"not-a-url"` (invalid URL) → null

### T4: `app/api/url-metadata/route.ts` 통합

- **완료조건**: 
  - Metadata 타입에 `iconKey: IconKey | null` 필드 추가 (always present, value nullable)
  - 폴백 체인:
    1. 내부 fetch 시도 → 성공 시 og:title/twitter:title/`<title>` 우선순위로 title 추출, favicon 추출
    2. fetch 실패 또는 title null → `getUrlHint(url)` 로 title 채움
    3. favicon 실패 또는 부재 → faviconUrl null
    4. 항상 `getDomainIconKey(url)` 결과를 iconKey에 채움
  - **캐시 키 변경 안 함**: 개발 환경에서 검증 전 `rm -rf .next/cache` + dev server 재시작으로 기존 캐시 초기화. 프로덕션 배포 시 무효화 전략은 별도 결정 (이 PR scope 외)
  - 기존 `route.test.ts` 전부 통과 + 새 테스트 3개 추가
- **스킬 매핑**: `vercel-react-best-practices`, `superpowers:test-driven-development`
- **TDD 카테고리**:
  - [Happy] 200 + og:title 있는 응답 → og:title 사용, iconKey 도메인 매핑 결과
  - [Boundary] 200 + title null (og/twitter/title 다 없음) → url hint 사용, iconKey 도메인 매핑
  - [Error] 403 응답 (LeetCode mock) → fallback 객체에 url hint + iconKey "code-2" 포함

### T5: `components/review/url-mention.tsx` 통합

- **완료조건**: 
  - `data.iconKey` 사용 시 `ICON_REGISTRY[iconKey]` 컴포넌트 렌더링
  - **로딩 중(`data === undefined && !error`) → 항상 LinkIcon** (layout shift 최소화)
  - 데이터 도착 후 우선순위: favicon (로드 성공) → iconKey → LinkIcon
  - favicon `onError` 시 `faviconFailed` state 전환 → iconKey 폴백 가능
  - 모든 아이콘 `className="h-3 w-3"` + `aria-hidden` 적용
  - `<span className="truncate max-w-[20ch]">` 적용 (인라인 truncate 보장)
  - 기존 `url-mention.test.tsx` 통과 + 새 테스트 5개 추가
- **스킬 매핑**: `vercel-react-best-practices`, `vercel-composition-patterns`
- **TDD 카테고리**:
  - [Happy] data 도착 + favicon 있음 → favicon 표시 (iconKey 무시)
  - [Boundary] 로딩 중 (data === undefined) + iconKey="code-2" → LinkIcon (iconKey 무시)
  - [Boundary] data 도착 + favicon 없음 + iconKey="code-2" → Code2 아이콘 렌더링
  - [Boundary] data 도착 + favicon 없음 + iconKey null → LinkIcon
  - [Error] favicon URL 로딩 실패 (`onError`) + iconKey="code-2" → Code2 폴백

## 실행 및 검증 프로세스

### Task 등록
본 플랜 검증(document-review + rl-verify) 통과 후 `TaskCreate`로 T1~T5 전체 등록.

### 실행 순서
순차: T1 → T2 → T3 → T4 → T5 (병렬 금지).

### Task별 검증
각 Task 완료 후 `/rl` 실행. 프롬프트에 해당 Task의 완료조건 포함.
/rl 중 새 사실/오류 발견 시 해당 Task 수정 후 재수행.

### 플랜 최종 검증
모든 Task 완료 후 `/rl`로 플랜 완료조건 전체 재검증.
미충족 시: 보완 Task 추가 → /rl → 재검증.

## 플랜 검증 (2단계)

- Step 1: `compound-engineering:document-review` — 명확성, 완전성, 구체성, YAGNI
- Step 2: `/rl-verify` — 기술적 사실, 실현 가능성, 타당성

검증 결과를 본 플랜에 반영하여 최종 플랜으로 확정.
