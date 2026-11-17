# scaffold 의 PR 절차와 검사를 다시 들인다

- 날짜: 2026-11-06
- 원본: tyohnn/scaffold `88414bf`
- 앞선 결정: `2026-11-04-scaffold-에서-시작해-쓰지-않는-것을-걷었다.md` 의 「PR 절차 · 리뷰어 셋 · 이 저장소에서 하지 않는 일의 스킬」

## 무엇을 정했나

복제할 때 제거했던 PR 절차와 검사를 다시 들인다. 걷을 때는 「`main` 에 바로 커밋하는 짧은 사이클」을 전제했지만, 그 뒤 일은
스레드마다 브랜치와 PR 로 실행됐고(2026-11-06 까지 PR 머지 20번) DB · 로그인 · 앱 스토어가 들어와 되돌리기 비싼 변경이 늘었다.
CLAUDE.md 가 말하는 절차와 실제 절차가 어긋난 채로 두면 새 스레드가 어느 쪽을 따를지 모른다.

사람의 요청은 「scaffold 에만 있는 것 전부 가져오기, 개발 과정에서 Linear 이슈는 제거하기」였다.

| 들인 것 | 이 저장소에 맞춘 것 |
|---|---|
| 개발 과정(루트 `CLAUDE.md`) | scaffold 의 0~6단계에서 0단계(이슈부터)와 6단계의 이슈 옮기기를 제거해 여섯 단계로 둔다. 구현 단계는 「짧은 사이클」을 그대로 쓴다 |
| 리뷰어 셋(`.claude/agents/`) | 보안은 관문(`asPerson`) · RLS 모두 거절 · 조직과 채널 범위 · 앱의 동의와 금고로, 규약은 창구와 커널 · 녹화 재생 · `LAYER` 의존으로 다시 적었다 |
| 절차 스킬 다섯(`pr-check` · `security-check` · `spec-by-test` · `schema` · `progress-board`) | `progress-board` 는 이슈 단계를 빼 여섯 단계로 그리고, 이슈 키 대신 일의 이름표(`key`)를 받는다 |
| 일반 스킬 열아홉 | 받은 버전 그대로 두고 `skills-lock.json` 에 출처를 더했다. 단 `deploy-to-vercel` 의 패키지 스크립트는 `.sessions`(금고 키 · DB) · `.pr-check` 를 빼고 묶게 고쳤다 |
| 규칙 넷(`database` · `invariants` · `screens` · `testing`) | 앱 롤 · `appRead` · `appAction` 처럼 이 저장소에 없는 것은 이 저장소의 경계로 바꿔 적었다 |
| 저장소 검사 다섯(불변식 · 주석 · 마이그레이션 · 두 조직 · e2e 예외 목록) | 두 조직 검사는 `store*.ts` 의 `…Store` 인터페이스와 `contract-*.ts` 를 읽는다. 첫날의 빈칸 142개와 e2e 35개 스펙의 수를 예외 목록으로 둔다 |
| `pr:check` · `pr:review` · `test:scripts` · `check:skeleton` | 스택에 `kind: "postgres"` 를 더해 Supabase 대신 `scripts/db-local.sh` 가 빈 DB 를 세우고 `DATABASE_URL` 을 담는다 |
| CI 의 게이트 여섯 · PR 템플릿 · turbo 의 `affectedUsingTaskInputs` | CI 는 러너의 Postgres 16 을 같은 스크립트로 실행한다. 템플릿의 Linear 줄은 제거했다 |

마이그레이션 버전 번호 검사를 들이자마자 겹친 번호 하나(`20261106006000`)가 드러나 뒤의 것을 `20261106006100` 으로 옮겼다.

## 들이지 않은 것

| 무엇 | 이유 |
|---|---|
| Linear(이슈 추적 문서 · 0단계 · 이슈 옮기기 · PR 본문의 `Linear:` 줄) | 사람이 빼라고 했다 |
| 스캐폴드 연결(`create.sh` · `create-project` · `module-adopt` · `module-patch` · `/scaffold-fit` · `/scaffold-add` · `/scaffold-remove` · `check-modules` · CI 의 모듈 조합 잡) | 원본 저장소에서만 뜻이 있다. 이 저장소에는 모듈과 `scaffold.json` 이 없다 |
| `plugin/` · `.agents/plugins` | scaffold 의 예시 도메인(쪽지)을 ChatGPT 에 붙이는 플러그인이다. 이 저장소의 본보기 앱은 `examples/sample-app` 이다 |
| `.github/scripts/needs-supabase.mjs` | Supabase 스택 기동(1분 30초)을 건너뛰려는 장치다. `db-local.sh` 는 몇 초 안에 실행된다 |
| `scripts/vercel-ignore-build.sh` | 셸은 `vercel.json` 의 `deploymentEnabled` 로 `main` 만 배포한다. 배포 설정을 바꾸는 일이라 따로 정한다 |
| ESLint 의 `@scaffold/access/testing` 금지 · 워크플로 훅 예외 | 막을 대상이 없다. 나머지 규칙은 이미 같다 |
| `docs/개발-방법론.md` · `docs/architecture.md` · `docs/dev/*` | scaffold 의 스택(앱 롤 · Workflow DevKit · 서버 액션)을 설명하는 문서라 옮기면 틀린 문서가 된다. 들인 규칙과 스킬이 가리키는 곳은 이 저장소의 `CLAUDE.md` · `.claude/rules/` · `docs/decisions/` 로 바꿨다 |
