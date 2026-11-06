# agents

정의(에이전트와 버전) · 환경 · 배포(인스턴스)와 그 깨우기 · 컴퓨터 · 메모리의 도메인입니다. 모양은 Anthropic Managed Agents API 를
따릅니다(`docs/decisions/2026-11-04-DB-는-Managed-Agents-모양을-따른다.md`, 환경은
`docs/decisions/2026-11-05-환경은-Managed-Agents-모양을-따르고-배포가-가리킨다.md`). 표는 `agents` 스키마에 있습니다(배포의 실행
`deployment_run` 은 세션을 가리켜서 `sessions` 스키마). `effect` 밖의 런타임 의존을 넣지 않고, 앱 번호와 권한 이름은 `@os-playground/apps` 에서 읽습니다.
도메인 패키지끼리의 의존은 `ledger → collab → agents → org` 한 방향이고, 그 아래에 `apps` · `session` 이 있습니다. 표는 같은 이름의 스키마에 둡니다(`ledger` 의 세션 표만 `sessions` 스키마).

| 파일 | 맡는 것 |
|---|---|
| `definition.ts` | 정의의 칸(Effect Schema)과 버전 규칙. 바뀐 것이 없는 고침 · 버전이 어긋난 고침을 가린다(`updateOutcome`) |
| `toolsets.ts` | 정의의 도구 묶음 고르기(내장 도구 · 사용자 도구 · MCP · 멀티에이전트)와 설명에서 정의 만들기 |
| `instance.ts` | 배포(인스턴스) 한 줄의 모양(`Instance`)과 고용 · 고칠 칸(`NewInstance` · `InstancePatch`), 환경을 만들고 고칠 칸(`NewEnvironment` · `EnvironmentPatch`) |
| `environment.ts` | 환경(13단계)의 칸(Effect Schema). Managed Agents 의 `config`(`cloud` · `packages` · `networking`)는 이름과 모양 그대로, 우리가 더한 칸은 `computer`(자원 · 드라이브 · 금고 줄)에 따로 모은다. Managed Agents 가 400 으로 막는 검사(`environmentIssues`)와 허용 호스트의 모양(`validHost`) · 맞는지(`hostAllowed`), 금고 줄이 앱 하나를 쓰게 하는지(`credentialAllowed`), 조직의 기본 환경(`defaultEnvironmentDraft`, Unrestricted)과 새 환경 양식의 첫 값(`blankEnvironmentDraft`, Limited · 허용 없음), Managed Agents 로 넘길 본문(`managedAgentsBody`) |
| `computer.ts` | 배포의 컴퓨터 한 줄(뜬 환경 · 설정의 사본 · 뜬 때 · 상태)과 지금 환경과 맞는지(`computerDrift`: 지금 · 바뀜 · 옮겨 감), 바뀐 자리(`driftedParts`), 칸의 차례와 상관없는 설정 글(`specText`, 커널이 그 해시를 세션 머리에 남긴다) |
| `cron.ts` | 다섯 칸 cron 을 IANA 시간대의 벽시계로 맞추고 다음 실행(`upcomingRuns`)과 창 안의 마지막 실행(`latestRunIn`)을 셈한다. `Intl` 만 쓴다 |
| `deployment.ts` | 배포의 깨우기: 상태(활성 · 일시 중지 · 보관)와 그 바꾸기, 실행(run)의 모양(앱 이벤트나 앱의 다시 깨우기가 깨웠으면 `source`), 지금 돌 예약 시각(`dueAt`), 웹훅의 말, 밖으로 내는 사건의 이름(`deployment.*` · `deployment_run.*`) |
| `memory.ts` | 메모리 저장소 · 메모리 · 판의 모양(쓴 이: 세션 · 사람 · 앱, 범위 `scope`), 경로와 크기의 규칙, 조직 공개 범위의 열쇠(`ORG_MEMORY`), 시스템 프롬프트에 붙이는 메모리의 자리(`memoryNote`) |
