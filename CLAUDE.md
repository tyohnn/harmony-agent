# OS Playground

에이전틱 OS 플레이그라운드입니다. 클로드 코드의 세션 화면을 Agent SDK 위에 그대로 따라 만들고(클론 코딩), 복제본이 실물처럼
돌면 DB 를 설계하고, 그 위에서 설계 노트의 아이디어(정의와 인스턴스 · App SDK · 앱이 먼저 깨우기)를 하나씩 시험합니다.
설계 노트는 <https://claude.ai/artifact/8zXhUchAWNmQ11sSAffxYe>, 계획은 <https://claude.ai/artifact/4xKsKvB1KdvsvZ8Pj7vvb5>, 앱 스토어 계획은 <https://claude.ai/artifact/9mLJZM3pCc86EvNMPF3NMW> 입니다.

⚠ **이 파일에는 모든 작업에 걸리는 것만 둡니다.** 몇몇 파일에만 걸리는 문장은 `.claude/rules/*.md`(머리에 `paths`)로,
앱 · 패키지 하나에만 걸리는 문장은 그 폴더의 `CLAUDE.md` 로, 왜 그렇게 정했는지는 `docs/decisions/` 로 보냅니다.
120줄을 넘으면 `check:claude-md` 가 막습니다.

## 단계

| 단계 | 하는 일 | 완료 조건 |
|---|---|---|
| 0 골격 | scaffold 에서 시작해 쓰지 않는 것을 걷고 빈 창을 세운다 | 창이 뜨고 스모크 e2e 가 초록이다 |
| 1 세션 하나 | 말하기 → 스트리밍 답 → 도구 호출 접기 → 권한 묻기 → 결과와 비용 | 본보기 저장소에서 「README 고쳐 줘」가 끝까지 돈다 |
| 2 목록과 훅 | 세션 목록 · 이어가기 · 새 세션, 훅 전부를 이벤트로 모으는 개발 도구 | 창을 다시 열어도 이어지고 훅이 하나도 빠지지 않는다 |
| 3 불편한 점 셋 | 복제본을 쓰며 실물과 다른 것과 아쉬운 것을 녹취로 적는다 | 설계 노트의 열린 질문 1번이 근거와 함께 닫힌다 |
| 4 DB 설계 | Supabase 의 표와 RLS, 메모리 구현과 Postgres 구현을 계약 테스트 한 벌로 잰다 | 복제본이 Supabase 위에서 그대로 돈다 |
| 5 정의와 인스턴스 | 정의 → 고용 → 인스턴스(홈 폴더 · 메모리) | 같은 정의로 둘을 고용하면 기억이 따로 쌓인다 |
| 6 홈 | 기획이 확정되면 적는다 | |
| 7 App SDK v0 | 앱 = MCP 서버 + 번호만 실은 웹훅 + 권한 범위의 열쇠로 장부를 읽는 API. 훅은 커널 안에만 둔다. 화면은 MCP Apps 와 ChatGPT 확장(`window.openai`) 둘 다로 대화 안에 선다 | 본보기 앱의 화면이 두 방식으로 서고, 앱이 웹훅을 센다 |
| 8 깨우기 | cron 하나와 웹훅 하나가 인스턴스를 이어가기로 깨운다 | 「앱이 먼저 깨우기」 시연 |
| 8b 앱 이벤트 | 설치한 앱의 MCP Events(웹훅 하나)를 배포마다 구독하고, 앱이 서명해 보낸 사건이 그 배포를 깨운다. 권한은 `agent.wake` | 본보기 앱의 `card.added` 가 배포의 세션을 연다 |
| 9 앱에게 더 주기 | 앱이 열쇠로 배포의 메모리 · 드라이브 · 받은편지함 · 다시 깨우기를 부른다. 권한은 설치할 때 동의받고 부를 때마다 판정하며, 앱이 한 일은 장부에 남고 개발자 기록은 가명이다 | 동의를 골라 설치한 본보기 앱이 메모리와 프로젝트 드라이브에 쓰고, 거둔 권한은 해요체로 거절된다 |
| 12 조직 레일 · 로그인 | 행위자(조직 · 사람 · 역할)를 요청마다 경계에서 넘기고, 인증 포트에 로컬 · Supabase 어댑터를 둔다. 조직은 쿠키로 고르고 사람 없이 도는 길은 줄 · 서명이 조직을 정한다 | 두 조직을 오가도 서로의 팀 · 채널 · 배포 · 세션 · 드라이브 · 앱이 보이지 않는다 |
| 12b 조직 안의 채널 접근 | 채널은 공개 · 비공개(기본 공개)이고 DM 은 연 사람 것이다. 에이전트는 구성원만 부르고, 승인은 차례를 시작한 사람이 하며, 에이전트는 대화를 보는 사람의 범위 안에서만 채널 · 드라이브 · 기억을 꺼낸다 | 같은 조직의 두 사람에게 비공개 채널과 남의 DM 이 보이지 않고, 비공개 채널에서 쓴 기억이 공개 채널의 차례에 펼쳐지지 않는다 |
| 13 배포의 컴퓨터(샌드박스 없는 몫) | 환경을 Managed Agents 의 Environment 모양으로 세우고 배포가 가리킨다. 배포마다 컴퓨터 하나가 그 설정으로 뜨고 세션은 돈 환경을 적는다. 로컬 어댑터는 설정을 기록만 한다 | 환경을 고치면 배포 카드가 옛 설정이라고 알리고, 다시 띄우면 지금 설정이 된다 |
| 7b-2 앱 연결 | 원격 앱 서버를 OAuth 2.1 로 잇는다. 토큰은 금고에 봉인해 화면 길 · 모델 길에 싣고, 앱 서버와는 MCP 2026-07-28 을 먼저 묻는다 | 지켜지는 본보기 앱을 시험용 인가 서버로 연결하면 녹취의 화면과 화면의 도구가 돈다 |
| 7c 앱 스토어 | 커넥터 등록부(주소로 등록 · 운영이 미리 넣는 기본 카탈로그 · 스킬 없는 앱으로 설치) → ZIP 묶음과 판 · 개발자 프로필 → 제출 · 심사 → 스토어 · 딥링크. 저장소는 묻지 않는다 | 스토어에서 고른 노션을 연결하면 세션이 그 도구를 부르고, 다른 조직이 게시한 앱을 딥링크로 연다 |
| 7d 개발자 콘솔 | 새 앱 `apps/console`(Play Console 처럼): 개발자 화면을 옮기고 → 설치한 조직 모두의 애널리틱스 → 대화 공유에 동의한 조직의 메시지(가명) → 평가 세트를 판에 돌려 견주기 → 플레이그라운드 | 콘솔에서 낸 앱이 창의 스토어에 서고, 콘솔이 그 앱의 쓰임새 · 공유된 대화 · 평가 결과를 보인다 |

지금 어느 단계인지는 `git log` 의 맨 위 커밋이 말합니다.

## 짧은 사이클

고치기 → 녹취 재생 테스트(초 단위) → 실물 한 번 → 녹취 저장 → 그 녹취로 테스트 하나 → 커밋.

- **녹취**는 실물로 돈 세션에서 SDK 가 내보낸 메시지와 훅 이벤트를 차례대로 적은 JSONL 입니다. 테스트와 창은 녹취를
  다시 내보내는 재생 모드로 돌아서 토큰을 쓰지 않습니다. 토큰은 실물 모드를 켤 때만 씁니다.
- **실물에서 본 것**은 `docs/findings.md` 에 근거(녹취 · 문서 · 추측)와 함께 적습니다. 추측이 줄어드는 것이 진척입니다.
- **한 단계의 끝은 넷입니다.** 실물 한 번, 녹취 하나, 그 녹취로 도는 e2e 하나, 화면 사진 하나.
- **절차는 없습니다.** 이슈 트래커 · PR 리뷰 · 점검 스크립트 없이 `main` 에 바로 커밋하고, 단계가 초록이 되면 밉니다.

## 워크스페이스와 의존

| 자리 | 무엇 |
|---|---|
| `apps/shell` | 사람이 보는 창. Next 16 · React 19 · tyohnn loam. 포트 3800, e2e 3801 |
| `apps/console` | 앱 개발자의 콘솔(7d): 묶음 · 커넥터 · 내기 · 심사 · 애널리틱스 · 공유된 대화 · 평가. 창과 같은 커널 · 장부 · 로그인. 포트 3830, e2e 3831(창 3832도 띄운다) |
| `packages/session` | 도메인. 세션의 사건(Effect Schema) · 녹취의 형식 · 사건을 화면 상태로 접는 순수 함수 |
| `packages/kernel` | 어댑터. Agent SDK 로 실물 세션을 돌리거나 녹취를 재생하고, 장부의 포트로 세션 · 인스턴스를 읽고 쓴다 |
| `packages/apps` | 도메인. 앱 매니페스트 · 동의와 권한마다의 API · 웹훅 · 읽기 범위 · 화면 틀 고르기 · 화면과 호스트 사이 다리 · MCP Events 구독 · 개발자 기록 · OAuth 와 자격 증명 금고의 순수 규칙 |
| `packages/org` | 도메인. 조직 · 사람 · 판정받는 쪽(`Actor`) · 관문의 판정 · 초대. 표는 `org` 스키마 |
| `packages/agents` | 도메인. 정의 · 환경 · 배포와 깨우기 · 컴퓨터 · 메모리. 모양은 Managed Agents API 를 따른다. 표는 `agents` 스키마 |
| `packages/collab` | 도메인. 팀 · 프로젝트 · 채널 · 공개 범위와 청중 · 드라이브 · 팀 템플릿 · 받은편지함. 표는 `collab` 스키마 |
| `packages/ledger` | 도메인. 장부의 포트(`Store`) · 메모리 장부 · 계약 테스트 한 벌. 세션 표는 `sessions` 스키마 |
| `packages/store` | 어댑터. 파일 장부와 Postgres 장부, 드라이브의 바이트 저장소(로컬 파일 시스템 · Supabase Storage) |
| `supabase/migrations` | 도메인별 스키마(org · agents · collab · sessions · apps · market)의 표. RLS 는 모두 거절이고 서버만 읽는다. 로컬은 `scripts/db-local.sh` 가 도커 없이 Postgres 16 에 적용한다 |
| `packages/ui` | tyohnn 에서 받은 컴포넌트와 3층 CSS. 손으로 고치지 않고 다시 받습니다 |
| `packages/blocks` | ui 를 조합한 화면 형태(앱 셸 · 대화 · 도구 호출 · 입력칸 등). 규약은 그 폴더의 `CLAUDE.md` |
| `packages/shared` | 도메인이 아닌 공용 모듈과 저장소 검사 스크립트 |
| `examples/sample-project` | 에이전트가 손댈 본보기 저장소. 세션마다 임시 폴더에 복사되어 제 git 저장소로 선다 |
| `examples/sample-app` | 본보기 앱「할 일 카드」. MCP 서버(SDK 2.x, 2026-07-28 과 옛 판을 함께 받는다)와 화면 하나가 MCP Apps · ChatGPT 둘 다로 서고, 받은 웹훅을 세며, 카드의 사건을 MCP Events 로 낸다. OAuth 로 지켜지는 같은 서버(`/secure/mcp`) · 도구마다 인증을 적는 섞인 인증의 서버(`/mixed/mcp`)와 시험용 인가 서버, 에이전트 계정의 등록과 권한 화면(`/secure/agents`)도 둔다(포트 3820) |
| `recordings/` | 실물 세션의 녹취(JSONL). 커밋한다. 재생과 테스트의 재료다 |

- 의존은 한 방향입니다. 앱 → 어댑터 · 도메인 → `core` · `shared`, 블록 → `ui` · `shared`. 도메인끼리는 `ledger` → `collab` → `agents` → `org` 이고 그 아래에 `apps` · `session` 이 있으며, 패키지와 스키마는 같은 선으로 자릅니다. 층은
  `packages/shared/scripts/check-dependencies.mjs` 의 `LAYER` 표가 정하고, 새 패키지는 그 표에 줄을 더하는 것이 첫 작업입니다.
- ⚠ **RLS 는 모두 거절입니다.** 표는 서버(커널)만 읽고 쓰며, 누가 무엇을 보는지는 서버의 비즈니스 로직이 정합니다. 앱마다 DB 롤이 하나이고
  (`shell_app` · `console_app`) GRANT 가 그 앱이 닿는 표의 경계입니다. 새 표는 두 롤의 GRANT 를 같은 마이그레이션에 둡니다.
- 도메인 패키지는 순수 함수만 두고 `effect` 밖의 런타임 의존을 넣지 않습니다. Agent SDK · `pg` 같은 바깥 것은 어댑터에 둡니다.

## 명령

```
npx -y npm@11.6.2 install
npm run dev                                   # 창(3800). 커널은 녹취를 재생한다
KERNEL_MODE=real npm run dev                  # 실물 세션. 열쇠는 CLAUDE_API_KEY → ANTHROPIC_API_KEY → AI_GATEWAY_API_KEY
npx turbo typecheck lint test
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e -w @os-playground/shell
scripts/db-local.sh                           # 로컬 Postgres 를 띄우고 마이그레이션을 적용한 뒤 주소 셋(소유자 · 창 · 콘솔의 롤)을 찍는다
DATABASE_URL=… npx turbo test                 # Postgres 장부의 계약 · RLS · 롤의 GRANT 까지 잰다(소유자의 주소)
SHELL_DATABASE_URL=… CONSOLE_DATABASE_URL=… npm run e2e -w …   # 창과 콘솔은 제 롤로 Postgres 위에서 돈다
```

## 로컬 스택

4단계부터 DB 를 씁니다. 도커 없이 `scripts/db-local.sh` 가 Postgres 16 클러스터를 `.sessions/pg` 에 띄우고 포트는 **5442x** 의
DB 자리(54422)입니다. 이웃 저장소의 스택과 겹치지 않게 고른 대역입니다(resolv-ai 5432x · genwood 5434x · hathway 5436x ·
agent-campus 5438x · scaffold 5440x). 앱의 주소(`SHELL_DATABASE_URL` · `CONSOLE_DATABASE_URL`)가 없으면 앱은 파일 장부(`.sessions/ledger`)로 돕니다.

## 하지 않는 것

- ❌ 원격 DB 에 쓰기. 원격 Supabase 프로젝트를 고치는 일은 사람의 확인을 받습니다.
- ❌ 검사를 끄거나 장부(크기 · CLAUDE.md · ESLint 억제)를 늘려 초록을 만들기. 장부는 줄어들기만 합니다.
- ❌ 테스트에서 실물 모델 부르기. 테스트는 녹취를 재생하고, 실물은 사람이 켤 때만 돕니다.

## 코드 스타일

- Allman brace(여는 중괄호는 다음 줄), 4-space indent, 세미콜론을 씁니다. ❌ `any`, `unknown` 과 타입 가드를 씁니다.
- 검증은 Effect `Schema` 이고 zod 가 아닙니다.
- 아이콘은 `@os-playground/ui/icons` 의 의미 이름만 씁니다. ⚠ `packages/ui/src/components/**` · `blocks/**` 는 tyohnn 원본이라 손대지 않고 다시 받습니다.
- 주석과 커밋 메시지는 한국어입니다. 사람이 읽는 한국어 산문(문서 · 주석)은 `fluent-korean` 을 먼저 읽고 씁니다.
  화면의 글은 `ux-writing` 을 따릅니다.

## 커밋

한 커밋은 한 가지 책임만 바꾸고 각 커밋이 타입체크와 테스트를 통과합니다. 메인 브랜치는 `main` 이고, 형식은
`<타입>(<스코프>): <한 줄>` 입니다(타입: feat · fix · refactor · test · chore · docs, 스코프: 워크스페이스 이름).
