# agents

정의(에이전트와 버전) · 인스턴스 · 메모리, 그리고 조직의 팀 · 프로젝트 · 드라이브의 도메인과 장부의 포트입니다. 모양은 Anthropic
Managed Agents API 를 따릅니다(`docs/decisions/2026-11-04-DB-는-Managed-Agents-모양을-따른다.md`, 환경은
`docs/decisions/2026-11-05-환경은-Managed-Agents-모양을-따르고-배포가-가리킨다.md`, 팀 · 드라이브는
`docs/decisions/2026-11-05-팀-프로젝트-드라이브-v0-의-표.md`, 팀 템플릿은 `docs/decisions/2026-11-05-팀-템플릿-v0-의-모양.md`).
`effect` 밖의 런타임 의존을 넣지 않습니다. 앱 번호와 권한 이름은 같은 도메인인 `@os-playground/apps` 에서 읽습니다.

| 파일 | 맡는 것 |
|---|---|
| `definition.ts` | 정의의 칸(Effect Schema)과 버전 규칙. 바뀐 것이 없는 고침 · 버전이 어긋난 고침을 가린다(`updateOutcome`) |
| `memory.ts` | 메모리 저장소 · 메모리 · 판의 모양(쓴 이: 세션 · 사람 · 앱), 경로와 크기의 규칙, 시스템 프롬프트에 붙이는 메모리의 자리(`memoryNote`) |
| `inbox.ts` | 조직의 받은편지함(9단계). 알림의 모양과 보낸 이(`NoticeSource`: 앱 · 배포의 세션) |
| `identity.ts` | 부르는 쪽(`Principal`: 사람 · 시스템)과 관문의 판정(`admit`: 세션 → 조직 소속, 고른 조직이 소속에 없으면 첫 소속), 조직 바꾸기(`switchTenant`), 소속 · 로컬 계정의 모양(12단계) |
| `visibility.ts` | 조직 안에서 채널 · 스레드 · 세션을 볼 수 있는지(`canSeeChannel` · `canSeeSession`). 12단계는 같은 조직이면 모두 본다. 채널의 공개 여부와 DM 의 소유자는 이 두 함수에 더한다 |
| `team.ts` | 판정받는 쪽(`Actor`: 사람 · 배포), 조직의 사람 · 팀 · 프로젝트의 참여. 프로젝트를 열 때의 팀과 진행 담당(`planProject`), 누가 참여하는가(`isParticipant` · `canCoordinate`), 채널의 코디네이터인가(`isCoordinator`: 팀장 · 진행 담당) |
| `channel.ts` | 채널(팀 · 프로젝트)의 본문 메시지, 구성원과 코디네이터(`channelAgents` · `coordinatorOf` · 배포가 코디네이터인 채널 `coordinatedChannels`), 멘션과 받는 이(`routeOf`: 부른 이 · 코디네이터 · 코디네이터 v0 · 아무도, `replyOf`: (스레드, 배포)마다 세션 하나) |
| `channel-memory.ts` | 채널의 기억: 요약 · 그날 일지 · 설정의 경로(`.channel/`), 채널을 모델과 주고받는 글(`team:<번호>` · `project:<번호>`), 어림 토큰(`roughTokens`, 실물에 맞춘 비율)과 요약의 상한(`summaryVerdict`), 날짜를 세는 시간대와 하루 한 번 깨우는 일정(`rhythmOf`) |
| `channel-briefing.ts` | 스레드에서 멘션되거나 불린 에이전트의 브리핑(`composeBriefing`). 첫 차례는 채널 · 캔버스 · 요약 · 위임 · 스레드의 지금까지 · 더 꺼내 볼 도구, 다음 차례는 지난 차례 뒤 다른 세션에 새로 온 말, 코디네이터가 전한 말로 시작한 차례는 보낸 이와 사슬. 코디네이터의 채널 세션의 브리핑(`composeDayBriefing`: 첫 차례는 채널 · 캔버스 · 요약 · 그날 일지 · 받은 말, 다음 차례는 받은 말, 하루 끝은 그날 일지). 어림 4천 토큰 안이고 자른 것을 적는다 |
| `channel-digest.ts` | 그날 일지의 한 줄(`digestLine`: 때 · 스레드로 가는 링크(`threadHref`)를 단 제목 · 에이전트 · 쓴 파일)과 덧붙이기(`appendDigestLine`, 하루 상한을 넘으면 더하지 않는다) |
| `channel-day.ts` | 채널의 하루. 채널 세션과 그날 일지의 날짜(`channelDay`: 채널의 시간대로 세고 하루 끝 정리가 돈 뒤면 다음 날) · 다음 날 · 채널 세션의 제목(「마케팅 · 11월 5일」) |
| `channel-relay.ts` | 에이전트끼리 전하는 말의 사슬(`chainOf` · `nextRelay`): 처음 차례의 번호와 몇 번째로 전한 말인지, 사람의 말 하나 뒤 세 번의 상한(`RELAY_LIMIT`) |
| `drive.ts` | 조직 드라이브의 공간 · 파일 · 판의 모양과 **공간의 읽기 · 쓰기 판정 하나(`canRead` · `canWrite`)**, 그 판정으로 고른 읽을 수 있는 공간(`readableSpaces`). 경로와 크기(1MB)의 규칙 |
| `cron.ts` | 다섯 칸 cron 을 IANA 시간대의 벽시계로 맞추고 다음 실행(`upcomingRuns`)과 창 안의 마지막 실행(`latestRunIn`)을 셈한다. `Intl` 만 쓴다 |
| `deployment.ts` | 배포의 깨우기: 상태(활성 · 일시 중지 · 보관)와 그 바꾸기, 실행(run)의 모양(앱 이벤트나 앱의 다시 깨우기가 깨웠으면 `source`), 지금 돌 예약 시각(`dueAt`), 웹훅의 말, 밖으로 내는 사건의 이름(`deployment.*` · `deployment_run.*`) |
| `template.ts` | 팀 템플릿의 칸(Effect Schema: 팀원 · 팀장 · 필요한 앱 · 팀 일정 · 승인 자리 · 팀 공간의 틀 · 프로젝트 템플릿 · 채울 칸)과 검사(`validateTemplate`), 버전 규칙(`templateOutcome`), 팀이 도는 템플릿(`TeamTemplate`) |
| `template-render.ts` | 채울 칸의 값을 `{{이름}}` 에 한 번에 넣는다(`renderTemplate`). 빠진 필수 칸 · 맞지 않는 값 · 선언하지 않은 칸은 막고, 선언하지 않은 자리표시는 그대로 두고 알린다 |
| `template-plan.ts` | 넣을 계획(`planInjection`): 정의 · 배포 · 팀장 · 일정 · 틀 · 승인자 · 빠진 앱, 넣는 사람의 판정(`canWrite`), 팀 채널에 올릴 소개(`introductionsOf`) |
| `template-diff.ts` | 템플릿 두 버전의 차이(`diffTemplates`). 바뀐 이름 · 설명과, 열쇠로 견준 팀원 · 일정 · 틀 · 프로젝트 · 앱 · 승인 자리 · 칸 |
| `environment.ts` | 환경(13단계)의 칸(Effect Schema). Managed Agents 의 `config`(`cloud` · `packages` · `networking`)는 이름과 모양 그대로, 우리가 더한 칸은 `computer`(자원 · 드라이브 · 금고 줄)에 따로 모은다. Managed Agents 가 400 으로 막는 검사(`environmentIssues`)와 허용 호스트의 모양(`validHost`) · 맞는지(`hostAllowed`), 조직의 기본 환경(`defaultEnvironmentDraft`, Unrestricted)과 새 환경 양식의 첫 값(`blankEnvironmentDraft`, Limited · 허용 없음), Managed Agents 로 넘길 본문(`managedAgentsBody`) |
| `computer.ts` | 배포의 컴퓨터 한 줄(뜬 환경 · 설정의 사본 · 뜬 때 · 상태)과 지금 환경과 맞는지(`computerDrift`: 지금 · 바뀜 · 옮겨 감), 바뀐 자리(`driftedParts`) |
| `testing/seo-geo-team.ts` | 본보기 템플릿 「SEO/GEO 콘텐츠 팀」(`@os-playground/agents/testing/seo-geo-team`). 도메인 · 장부 · 커널 테스트가 함께 쓴다 |
| `store.ts` | 장부의 포트. 세션 · 사건 · 프로젝트 · 정의 · 인스턴스(상태 · 실행 기록 · 웹훅 비밀 · 앱 이벤트 구독) · 메모리 · 사람 · 팀 · 드라이브 · 팀 템플릿 · 채널 메시지 · 앱의 동의와 한 일 · 받은편지함 · 앱의 다시 깨우기 · 앱의 자격 증명 금고 · 환경과 배포의 컴퓨터의 연산마다 메서드 하나. 조직을 가리지 않는 읽기는 조직 모두 · 사람의 소속 · 줄의 조직 · 로컬 계정 다섯뿐이다(관문과 사람 없이 도는 길만 쓴다). 세션은 연 사람(`openedBy`)을 적는다. 배포와 세션은 환경을 가리킨다(`environmentId`, 비면 기본 환경). 구독과 자격 증명의 모양은 `@os-playground/apps` 의 `AppSubscription` · `AppCredential` 이다 |
| `ledger.ts` | 메모리 장부의 상태와 갈고리(`LedgerHooks`). 표가 늘면 칸을 더하고 옛 칸은 고치지 않는다 |
| `memory-store.ts` | 메모리 장부. 계약의 기준이고, 갈고리를 걸면 파일 장부가 된다. 표의 묶음은 `memory-projects.ts` · `memory-teams.ts` · `memory-drive.ts` · `memory-deployments.ts` · `memory-app-subscriptions.ts` · `memory-templates.ts` · `memory-channels.ts` · `memory-app-access.ts` · `memory-inbox.ts` · `memory-app-credentials.ts` · `memory-environments.ts` · `memory-identity.ts` |
| `contract.ts` | 장부의 계약 테스트 한 벌(`@os-playground/agents/contract`). **테스트 이름이 장부의 규칙이다.** 묶음은 `contract-teams.ts` · `contract-drive.ts` · `contract-deployments.ts` · `contract-app-subscriptions.ts` · `contract-templates.ts` · `contract-channels.ts` · `contract-app-access.ts` · `contract-app-credentials.ts` · `contract-environments.ts` · `contract-identity.ts`(두 조직이 섞이지 않는지를 표마다 한 번에 잰다) |

- ⚠ 읽기는 모두 테넌트로 좁힌다. 다른 테넌트의 행은 없는 것으로 답한다.
- ⚠ 장부의 규칙을 바꾸면 `contract.ts` 의 테스트 이름부터 고치고, 메모리 · 파일 · Postgres 구현이 모두 지나게 한다.
- ⚠ 자격 증명의 봉인한 글(`sealed` · `pending`)은 장부가 풀지 않고 받은 그대로 돌려준다. 봉인과 풀기는 커널의 몫이다.
- ⚠ 장부는 참조가 맞는지(그 테넌트의 팀 · 사람 · 배포인지)만 지킨다. 누가 무엇을 읽고 쓰고 맡는지는 `team.ts` · `drive.ts` 가 판정한다.
- ⚠ 템플릿의 지난 버전은 고치지 않는다. 팀이 도는 템플릿은 출처를 번호로만 적고 채운 내용을 통째로 들어, 출처가 바뀌거나 사라져도 넣은 버전으로 돈다.
- ⚠ 장부는 기본 환경이 조직마다 하나인지와, 배포가 새로 가리키는 환경이 그 테넌트의 보관하지 않은 것인지만 지킨다. 기본 환경을 언제 세우고 세션이 어느 환경을 적는지는 커널이 정한다.
