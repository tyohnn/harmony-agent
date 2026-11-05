# agents

정의(에이전트와 버전) · 인스턴스 · 메모리, 그리고 조직의 팀 · 프로젝트 · 드라이브의 도메인과 장부의 포트입니다. 모양은 Anthropic
Managed Agents API 를 따릅니다(`docs/decisions/2026-11-04-DB-는-Managed-Agents-모양을-따른다.md`, 팀 · 드라이브는
`docs/decisions/2026-11-05-팀-프로젝트-드라이브-v0-의-표.md`). `effect` 밖의 런타임 의존을 넣지 않습니다.

| 파일 | 맡는 것 |
|---|---|
| `definition.ts` | 정의의 칸(Effect Schema)과 버전 규칙. 바뀐 것이 없는 고침 · 버전이 어긋난 고침을 가린다(`updateOutcome`) |
| `memory.ts` | 메모리 저장소 · 메모리 · 판의 모양, 경로와 크기의 규칙, 시스템 프롬프트에 붙이는 메모리의 자리(`memoryNote`) |
| `team.ts` | 판정받는 쪽(`Actor`: 사람 · 배포), 조직의 사람 · 팀 · 프로젝트의 참여. 프로젝트를 열 때의 팀과 진행 담당(`planProject`), 누가 참여하는가(`isParticipant` · `canCoordinate`) |
| `drive.ts` | 조직 드라이브의 공간 · 파일 · 판의 모양과 **공간의 읽기 · 쓰기 판정 하나(`canRead` · `canWrite`)**. 경로와 크기(1MB)의 규칙 |
| `cron.ts` | 다섯 칸 cron 을 IANA 시간대의 벽시계로 맞추고 다음 실행(`upcomingRuns`)과 창 안의 마지막 실행(`latestRunIn`)을 셈한다. `Intl` 만 쓴다 |
| `deployment.ts` | 배포의 깨우기: 상태(활성 · 일시 중지 · 보관)와 그 바꾸기, 실행(run)의 모양, 지금 돌 예약 시각(`dueAt`), 웹훅의 말, 밖으로 내는 사건의 이름(`deployment.*` · `deployment_run.*`) |
| `store.ts` | 장부의 포트. 세션 · 사건 · 프로젝트 · 정의 · 인스턴스(상태 · 실행 기록 · 웹훅 비밀) · 메모리 · 사람 · 팀 · 드라이브의 연산마다 메서드 하나 |
| `ledger.ts` | 메모리 장부의 상태와 갈고리(`LedgerHooks`). 표가 늘면 칸을 더하고 옛 칸은 고치지 않는다 |
| `memory-store.ts` | 메모리 장부. 계약의 기준이고, 갈고리를 걸면 파일 장부가 된다. 표의 묶음은 `memory-projects.ts` · `memory-teams.ts` · `memory-drive.ts` · `memory-deployments.ts` |
| `contract.ts` | 장부의 계약 테스트 한 벌(`@os-playground/agents/contract`). **테스트 이름이 장부의 규칙이다.** 묶음은 `contract-teams.ts` · `contract-drive.ts` · `contract-deployments.ts` |

- ⚠ 읽기는 모두 테넌트로 좁힌다. 다른 테넌트의 행은 없는 것으로 답한다.
- ⚠ 장부의 규칙을 바꾸면 `contract.ts` 의 테스트 이름부터 고치고, 메모리 · 파일 · Postgres 구현이 모두 지나게 한다.
- ⚠ 장부는 참조가 맞는지(그 테넌트의 팀 · 사람 · 배포인지)만 지킨다. 누가 무엇을 읽고 쓰고 맡는지는 `team.ts` · `drive.ts` 가 판정한다.
