# OS Playground

에이전틱 OS 플레이그라운드입니다. 클로드 코드의 세션 화면을 Agent SDK 위에 따라 만든 복제본 위에서, 설계 노트의 아이디어(정의와 인스턴스 · App SDK ·
앱이 먼저 실행하기)를 하나씩 시험합니다. 설계 노트는 <https://claude.ai/artifact/8zXhUchAWNmQ11sSAffxYe> 입니다.

- **지금 무엇이 되는지는 [`docs/기능-맵.md`](docs/기능-맵.md) 가 기능 영역마다 적습니다.** 처음의 숫자 단계 표는 초기 기획이라 `docs/archive/` 로 옮겼고, 진행 상황을 그 번호로 말하지 않습니다.
- **용어는 [`docs/용어.md`](docs/용어.md) 를, 일반 어휘는 [`docs/한국어-표현.md`](docs/한국어-표현.md) 를 따릅니다**(턴 · 키 · 패키지 · 호출 · 실행 · 이벤트).
  화면 · 문서 · 주석이 같은 말을 쓰고, 표의 왼쪽 말(자리 · 글 · 띄우다 · 싣다 · 재다 · 묶음 · 까닭 …)은 쓰지 않습니다.
- ⚠ **이 파일에는 모든 작업에 걸리는 것만 둡니다.** 몇몇 파일에만 걸리는 문장은 `.claude/rules/*.md`(헤더에 `paths`)로, 앱 · 패키지 하나에만 걸리는 문장은
  그 폴더의 `CLAUDE.md` 로, 왜 그렇게 정했는지는 `docs/decisions/` 로 보냅니다. 120줄을 넘으면 `check:claude-md` 가 막습니다.

## 짧은 사이클

고치기 → 녹화 재생 테스트(초 단위) → 실물 한 번 → 녹화 저장 → 그 녹화로 테스트 하나 → 커밋.

- **녹화**는 실물 세션이 모델과 주고받은 호출을 적은 테이프(`recordings/<이름>/`)입니다. 재생은 테이프가 모델 대신 답하고 도구는 진짜로 실행되어 토큰을 쓰지 않습니다.
  시나리오가 바뀌면 **에이전트가 `npm run record -- <이름>` 으로 다시 녹화합니다**.
- **실물에서 본 것**은 `docs/findings.md` 에 근거(녹화 · 문서 · 추측)와 함께 적습니다. 추측이 줄어드는 것이 진척입니다.

## 개발 과정

이슈 트래커는 쓰지 않습니다. 묻기만 하는 질문은 건너뛰고, 건너뛴 단계는 PR 본문에 이유를 적습니다.

1. **테스트 이름부터.** 되돌리기 비싼 것(관문 · 조직과 채널의 범위 · 상태 전이 · 스키마 · 밖으로 나가는 것)은 `it(...)` 목록과 공개 인터페이스를 먼저
   확인받습니다(`spec-by-test`). 화면과 문안은 바로 만듭니다. **테스트 이름이 도메인 규칙의 정본입니다.**
2. **구현.** 빨간 테스트 하나씩 세우며 고치고(`tdd`), 커밋은 책임 하나로 **로컬에 모읍니다.**
3. **PR 전 점검과 PR.** `pr-check` 스킬이 정본입니다(`npm run pr:check` → 리뷰어 셋 → `main` 을 받고 한 번만 push 해 초안 PR).
   **PR 은 스프린트 하나에 하나입니다.** 한 스프린트의 작업은 한 브랜치에 커밋으로 쌓고, 스프린트가 끝날 때 PR 하나로 한 번에 머지합니다. 작업마다 PR 을 따로 열지 않습니다.
   ⚠ Vercel 은 `main` 만 배포합니다(`apps/*/vercel.json` 의 `git.deploymentEnabled`). PR · 브랜치의 프리뷰 빌드는 돌지 않으니 화면은 로컬과 e2e 로 확인합니다.
4. **머지는 사람이 확인한 뒤에** 합니다. 마이그레이션 번호는 머지 직전에 `main` 의 맨 뒤로 보냅니다(`.claude/rules/database.md`).

## 워크스페이스와 의존

앱과 패키지마다 그 폴더의 `CLAUDE.md` 가 맡는 것과 규약을 적습니다.

| 위치 | 무엇 |
|---|---|
| `apps/shell` | 사람이 보는 셸 화면(Next 16 · React 19 · tyohnn loam). 포트 3800, e2e 3801 |
| `apps/console` | 앱 개발자의 콘솔. 셸과 같은 커널 · DB · 로그인. 포트 3830, e2e 3831 |
| `apps/extension` | 사람의 브라우저를 잇는 확장 |
| `packages/session` · `agents` · `apps` | 도메인. 순수 함수와 Effect Schema 만 둔다 |
| `packages/kernel` · `store` | 어댑터. Agent SDK · 녹화 재생 · DB(파일 · Postgres) · 바이트 저장소 |
| `packages/ui` · `blocks` | tyohnn 에서 받은 컴포넌트(손대지 않고 다시 받는다)와 그것을 조합한 화면 형태 |
| `packages/shared` | 도메인이 아닌 공용 모듈과 저장소 검사 스크립트 |
| `supabase/migrations` | `os` 스키마의 표 |
| `examples/sample-project` · `sample-app` | 에이전트가 손댈 본보기 저장소와 본보기 앱 「할 일 카드」(포트 3820) |
| `recordings/` | 실물 세션의 녹화. 커밋한다. 재생과 테스트의 재료다 |

- 의존은 한 방향입니다. 앱 → 어댑터 · 도메인 → `core` · `shared`, 블록 → `ui` · `shared`. 층은 `packages/shared/scripts/check-dependencies.mjs` 의
  `LAYER` 표가 정하고, 새 패키지는 그 표에 줄을 더하는 것이 첫 작업입니다.
- ⚠ **RLS 는 모두 거절입니다.** 표는 서버(커널)만 읽고 쓰며, 누가 무엇을 보는지는 서버의 비즈니스 로직이 정합니다.
- 도메인 패키지는 `effect` 밖의 런타임 의존을 넣지 않습니다. Agent SDK · `pg` 같은 바깥 것은 어댑터에 둡니다.

## 명령

```
npx -y npm@11.6.2 install
npm run dev                                   # 셸(3800). 커널은 녹화를 재생한다
KERNEL_MODE=real npm run dev                  # 실물 세션. 키는 CLAUDE_API_KEY → ANTHROPIC_API_KEY → AI_GATEWAY_API_KEY
npx turbo typecheck lint test
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e -w @os-playground/shell
scripts/db-local.sh                           # 로컬 Postgres 를 실행하고 DATABASE_URL 을 찍는다(리눅스, 맥 · 윈도는 scripts/db-docker.sh)
DATABASE_URL=… npx turbo test                 # Postgres DB 의 계약과 RLS 까지 테스트한다
npm run pr:check                              # PR 전의 게이트. npm run test:scripts 는 그 스크립트의 시험
```

## 하지 않는 것

- ❌ 원격 DB 에 직접 쓰기. 원격 마이그레이션은 Supabase 의 GitHub 연동이 `main` 머지에 맞춰 알아서 적용하니 사람에게 손으로 적용해 달라고 묻지 않습니다. 적용이 실패하면 사람이 준 로그로 고칩니다.
- ❌ 검사를 끄거나 예외 목록(크기 · CLAUDE.md · ESLint 억제)을 늘려 초록을 만들기. 예외 목록은 줄어들기만 합니다.
- ❌ 테스트에서 실물 모델 호출하기. 테스트는 녹화를 재생하고, 실물은 사람이 켜거나 에이전트가 `npm run record` 로 녹화할 때만 실행됩니다.
- ❌ 작업 중의 push, 그리고 `pr:check` 를 백그라운드로 실행해 놓고 턴을 끝내기. 클라우드 스레드는 깨어날 때 실행되던 검사와 Postgres 를 잃습니다.

## 코드 스타일

- Allman brace(여는 중괄호는 다음 줄), 4-space indent, 세미콜론을 씁니다. ❌ `any`, `unknown` 과 타입 가드를 씁니다.
- 검증은 Effect `Schema` 이고 zod 가 아닙니다.
- 아이콘은 `@os-playground/ui/icons` 의 의미 이름만 씁니다.
- 주석과 커밋 메시지는 한국어입니다. 사람이 읽는 한국어 산문(문서 · 주석)은 `fluent-korean` 을, 화면 문구는 `ux-writing` 을 따릅니다.

## 커밋

한 커밋은 한 가지 책임만 바꾸고 각 커밋이 타입체크와 테스트를 통과합니다. 메인 브랜치는 `main` 이고, 형식은
`<타입>(<스코프>): <한 줄>` 입니다(타입: feat · fix · refactor · test · chore · docs, 스코프: 워크스페이스 이름).
