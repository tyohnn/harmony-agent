# 저장소의 지도

루트 `CLAUDE.md` 에서 옮겨 온 찾아보는 자료입니다. 늘 지키는 규칙은 루트에 있고, 여기는 무엇이 어디에 있는지를 적습니다.
방법론(금지 목록 · 서버 액션의 여섯 단계 · 테스트 층 · 커밋 축)의 정본은 `docs/개발-방법론.md` 입니다.

## 스택

| 자리 | 선택 |
|---|---|
| 모노레포 | npm workspaces + **Turborepo** |
| 앱 | **Next.js 16.3** App Router · `cacheComponents` · 서버 액션으로 완결(별도 API 서버 없음) |
| 도메인 | `packages/<도메인>` · **effect v4** 의 `Context.Service` 포트와 `Layer` 어댑터 |
| 검증 | Effect `Schema`(zod 는 Workflow 훅의 스키마에만) |
| DB | **Supabase** 로컬 도커 · 손으로 쓴 마이그레이션 · 스키마로 도메인을 나눈다 · 앱은 `pg` 직결 |
| 인증 | Supabase Auth. 로컬은 이메일/비밀번호, 배포는 구글. MCP 는 Supabase **OAuth 2.1** |
| 모델 | **Vercel AI SDK** v7 + **AI Gateway** |
| 에이전트 | **Workflow DevKit** + `WorkflowAgent`. 대화 하나가 durable 한 실행 하나 |
| UI | **tyohnn** 디자인 시스템(`packages/ui`) + 블록 층(`packages/blocks`). shadcn · Base UI |
| 감시 | **PostHog** 오류 추적(`posthog-node` · `posthog-js`). 오류와 cron 체크인 이벤트를 보낸다. 제품 분석과 같은 프로젝트다 |
| 테스트 | vitest 4 + `@effect/vitest`(규칙 · 시나리오 · 통합) · Playwright(e2e) · `node --test`(저장소 스크립트) |
| 정적 검사 | ESLint 10 + typescript-eslint(`eslint.config.mjs`). 사고가 나는 것만 막고 문체는 넣지 않는다 |

의존성은 범위 없이 정확한 판으로 고정하고 Node 판은 `.nvmrc` 와 `engines` 가 적습니다.

## 앱과 audience

앱은 **누가 보는가(audience)** 로 나눕니다. 인증과 호스트와 내비게이션과 데이터 범위가 통째로 달라지는 경계가 audience
이고, 그것만이 앱을 나눌 자격을 갖습니다. 업무 영역은 앱 안의 전환입니다. 앱마다의 규칙은 그 앱의 `CLAUDE.md` 에 있습니다.

| 앱 | 쓰는 사람 | 보는 범위 | 포트 |
|---|---|---|---|
| **`web`** | 고객(`customer`)과 운영팀(`operator`), 그리고 로그인하지 않은 방문자 | 자기 테넌트의 쪽지와 설정. 공개 화면(첫 화면 · 블로그 · 문서 · 새 소식)과 MCP(`/api/mcp`)도 여기 하나다 | 3800 |
| **`agent`** | 운영팀(`operator`) | 자기가 연 에이전트 대화. 도메인 데이터는 도구를 지나서만 닿는다 | 3810 |

- **소속 판정은 `packages/access` 의 `canEnterApp` 하나입니다.** 앱이 자기 이름을 넘기면 그 앱을 여는 **테넌트 종류**의 표
  (`access/membership.ts` 의 `APP_TENANTS`)가 답합니다. 플래그를 더하지 않습니다. 근거는
  `docs/decisions/2026-09-16-앱의-문은-테넌트-종류가-연다.md` 에 있습니다.
- ⚠ **모르는 앱은 거절합니다.** 새 앱이 서면 그 표와 `AppAudience` 에 줄을 더하는 것이 그 앱의 첫 작업입니다.
- **앱은 UX 경계이지 보안 경계가 아닙니다**(REQ-06). 행 단위 판정은 도메인 패키지의 술어 하나가 하고, 화면과 에이전트의
  도구와 MCP 가 그 술어를 함께 지납니다(REQ-02).
- 인증은 세 계층입니다. 세션(미들웨어 · 관문) → 소속(`canEnterApp`) → 행(도메인 술어). 실패하면 각각 `/login` · `/no-access` ·
  **부재**(목록에서 빠지고 상세는 404)로 갑니다.

## 워크스페이스

층(shared · core · domain · adapter · blocks · monitoring)은 `packages/shared/scripts/check-dependencies.mjs` 의 `LAYER` 표가
정하고, 표에 없는 패키지는 `turbo test` 가 막습니다. 새 패키지는 그 표에 줄을 더하는 것이 첫 작업입니다.

| 워크스페이스 | 스택 | 비고 |
|---|---|---|
| `apps/web` | Next 16.3 + MDX | 쪽지 화면 · 로그인 · 공개 화면(`(site)`: 첫 화면 · 블로그 · 문서 · 새 소식, 글은 `src/content/` 의 MDX) · MCP(`/api/mcp` · `/.well-known/oauth-protected-resource` · `/oauth/consent`). 포트 3800 |
| `apps/agent` | Next 16.3 + Workflow | 에이전트와의 대화. `src/workflows/chat.ts` 가 본체다. 포트 3810 |
| `packages/core` | effect v4 | 도메인을 모르는 기계. 시각(`Clock`)과 식별자(`IdGenerator`) 포트와 시험용 구현 |
| `packages/access` | effect v4 | 테넌트 · 계정 · 멤버십으로 앱의 문을 판정합니다. `Actor` 와 `canEnterApp`, 팀 관리의 판정(`access/team.ts`)과 포트(`TeamDirectory`)가 여기 있습니다 |
| `packages/notes` | effect v4 | **예시 도메인.** `notes` 스키마의 타입과 순수 규칙(`canSeeNote` 등)과 포트 |
| `packages/agents` | effect v4 | `agent` 스키마의 타입과 순수 규칙(`canOpenConversation` 등)과 포트. 대화의 장부 |
| `packages/dispatch` | effect v4 | 커밋 뒤에 밖으로 나가는 것(메일 · 슬랙 · 에이전트 호출)을 봉투 하나로 적고 집고 닫는 규칙과 포트(`EnvelopeLedger`)와 비우기(`drain`). 아래 「발송」 |
| `packages/adapters-postgres` | effect v4 + `pg` | 도메인 포트의 Postgres 구현. 전송은 `src/connection.ts` 하나입니다 |
| `packages/adapters-storage` | effect v4 | Supabase Auth 설정을 읽는 어댑터 하나 |
| `packages/monitoring` | `posthog-node` · `posthog-js` | 오류를 PostHog 오류 추적으로 올리고 cron 회차마다 `cron_checkin` 이벤트를 남깁니다. 앱만 부르고 어느 도메인도 모릅니다. 제품 분석 모듈과 따로 서서 그 모듈을 걷어도 남습니다. 아래 「감시」 |
| `packages/ui` | React + shadcn(Base UI) | 컴포넌트 · 3층 CSS · 블록(`src/blocks`)을 **tyohnn 에서 받아 둔 자리**입니다. 손으로 고치지 않습니다 |
| `packages/blocks` | React | 블록 층(앱 셸 · 목록 · 대화 · 로그인 판 · 노션 같은 블록 편집기 등). 규약은 `packages/blocks/CLAUDE.md` |
| `packages/shared` | raw TS | 도메인이 아닌 공용 모듈과 불변식의 공통 타입, 저장소 검사 스크립트 |

## 데이터베이스

정본은 `supabase/migrations/` 이고 절차는 `docs/supabase-migrations/README.md`, 번호는 `docs/dev/migrations.md` 입니다.
마이그레이션을 고칠 때 걸리는 규칙은 `.claude/rules/database.md` 에 있습니다.

| 스키마 | 무엇 | 붙는 롤 |
|---|---|---|
| `org` | 테넌트 · 계정 · 멤버십. 앱의 문이 여기서 열립니다 | `web_app` · `agent_app` (컬럼 단위 SELECT). `web_app` 은 팀 관리의 쓰기를 컬럼 단위로 더 받습니다 |
| `notes` | 예시 도메인의 쪽지 | `web_app`(읽고 쓴다) · `agent_app`(읽기만) |
| `agent` | 에이전트와 나눈 대화의 장부. 말은 쌓이기만 합니다 | `agent_app` |
| `dispatch` | 커밋 뒤에 나갈 것의 봉투. 닫힌 봉투는 다시 열지 않습니다(트리거) | `web_app`(넣고 상태 칸만 고친다. 지우지 못한다) |

- 접속 롤은 **앱마다 하나**이고 `bypassrls` 라 GRANT 가 유일한 경계입니다. 표마다 RLS 를 켜고 `deny_all` 을 둡니다.
- 새 도메인은 **새 스키마**로 섭니다. 스키마를 앱 이름으로 짓지 않고 업무 영역으로 짓습니다.

## 발송

커밋 뒤에 밖으로 나가는 것은 `packages/dispatch` 의 봉투 하나로 적습니다. 근거는
`docs/decisions/2026-10-30-발송은-봉투-하나로-모은다.md` 에 있습니다.

- **봉투는 도메인의 쓰기와 같은 트랜잭션에 넣습니다.** 커밋이 되면 봉투가 있고, 롤백되면 없습니다. 보내는 일은 커밋 뒤에
  발송기(`drain`)가 봉투를 집어 종류(`kind`)마다의 처리기에 넘깁니다. 같은 봉투를 둘이 집지 않습니다(INV-DISPATCH-01).
- 다시 해 볼 간격을 다 쓴 봉투는 `dead` 로 닫고 사람이 봅니다. 하루가 지난 봉투는 보내지 않고 `skipped` 로 닫습니다.
- **보내기는 두 길입니다.** 쓰기에 응답한 직후 `after()` 로 그 봉투를 한 번 바로 비우고, 실패했거나 남은 봉투는 몇 분마다 cron 이
  집습니다. 집을 때는 `for update skip locked` 로 잠가 둘이 같은 봉투를 잡지 않습니다(`EnvelopeLedgerPostgres`).
- **봉투의 `idempotencyKey` 를 바깥 서비스까지 넘깁니다.** 메일 · 결제처럼 멱등 키를 받는 API 에는 그 값을 그대로 실어, 재시도가
  두 통이 되지 않게 합니다.
- 지금은 장부와 규칙만 서 있고 봉투를 쓰는 유스케이스가 없습니다. 첫 바깥 발송(메일 · 슬랙)을 붙이는 PR 이 처리기와 발송기의
  창구(cron 이면 `monitoredCron` 으로 감싼다)를 함께 세웁니다.

## 감시

오류와 cron 은 `packages/monitoring` 한 곳을 지나 PostHog 로 갑니다. 근거는
`docs/decisions/2026-10-30-오류는-Sentry-로-올리고-cron-은-체크인한다.md` 와 그것을 바꾼
`docs/decisions/2026-10-31-오류와-cron-감시를-PostHog-하나로-받는다.md` 에 있습니다.

- **켜는 값은 `NEXT_PUBLIC_POSTHOG_TOKEN` 하나입니다**(유럽이면 `NEXT_PUBLIC_POSTHOG_REGION=eu`). 없으면 아무것도 보내지 않으므로
  로컬과 테스트는 그대로입니다. 브라우저에 박히는 값이라 넣은 뒤에는 다시 빌드해야 화면 쪽이 켜집니다.
- 브라우저는 분석과 다른 이름의 PostHog 를 띄워 쿠키 없이 오류만 보냅니다. 그래서 분석 동의와 상관없이 돕니다.
- 던져진 오류는 Next 가 넘겨주고(`onRequestError`), 던지지 않고 `Effect.logError` 로 남긴 실패는 콘솔의 다리가 올립니다.
  `logWarning` 은 올리지 않습니다. 같은 실패는 로그의 첫 문장으로 묶습니다. 보내기 전에 IP · 주소의 질의 · 메일 주소 ·
  전화번호를 지우고 위치 붙이기를 끕니다.
- cron 의 창구는 앱의 `@/lib/monitoredCron` 으로 감싸 회차마다 `cron_checkin` 을 남기고, 비밀은 `@/lib/cronSecret` 이 한 곳에서 견줍니다. 일정은 그 앱의
  `vercel.json` 에서 읽으므로 시각을 옮길 때는 `vercel.json` 만 고칩니다. 새 cron 이나 새 앱이 감시 없이 서면
  `packages/monitoring/src/coverage.test.ts` 가 빨강이 됩니다.

## 공용 모듈

`packages/shared` 에는 도메인이 아닌 공용 모듈과 **불변식의 공통 타입과 저장소 규약**(`invariants/types.ts` ·
`invariants/requirements.ts`)이 있습니다. 저장소를 재는 검사 스크립트(`scripts/check-*.mjs`)도 여기 있고 `turbo test` 가 함께
돌립니다. 그 검사들은 패키지 밖의 파일을 읽으므로 읽는 자리를 `packages/shared/turbo.json` 의 `inputs` 에 적습니다.

로그는 Effect 로 남깁니다. `Effect.logWarning` 계열을 쓰고, Effect 밖이라면 `runFork` 로 띄웁니다. 별도의 로거 모듈을 두지 않습니다.
