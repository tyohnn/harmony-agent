# agents

정의(에이전트와 버전) · 인스턴스 · 메모리, 그리고 조직의 팀 · 프로젝트 · 드라이브의 도메인과 장부의 포트입니다. 모양은 Anthropic
Managed Agents API 를 따릅니다(`docs/decisions/2026-11-04-DB-는-Managed-Agents-모양을-따른다.md`, 환경은
`docs/decisions/2026-11-05-환경은-Managed-Agents-모양을-따르고-배포가-가리킨다.md`, 팀 · 드라이브는
`docs/decisions/2026-11-05-팀-프로젝트-드라이브-v0-의-표.md`, 팀 템플릿은 `docs/decisions/2026-11-05-팀-템플릿-v0-의-모양.md`).
`effect` 밖의 런타임 의존을 넣지 않습니다. 앱 번호와 권한 이름은 같은 도메인인 `@os-playground/apps` 에서 읽습니다.

| 파일 | 맡는 것 |
|---|---|
| `definition.ts` | 정의의 칸(Effect Schema)과 버전 규칙. 바뀐 것이 없는 고침 · 버전이 어긋난 고침을 가린다(`updateOutcome`) |
| `skills.ts` | 정의의 스킬을 Agent SDK 의 스킬 필터로 옮기기(`skillFilter`): `custom` 은 설치한 앱의 스킬 `<앱 번호>:<스킬 이름>` 이고 그 차례에 실렸을 때만, `anthropic` 은 이름 그대로 넘긴다. 넘기지 않은 스킬은 까닭(`not-installed` · `malformed`)과 함께 돌려주고, 정의에 스킬이 없으면 필터를 두지 않는다(`docs/decisions/2026-11-06-정의의-스킬은-설치한-앱의-스킬을-가리키고-SDK-의-필터로-넘긴다.md`) |
| `memory.ts` | 메모리 저장소 · 메모리 · 판의 모양(쓴 이: 세션 · 사람 · 앱, 범위 `scope`), 경로와 크기의 규칙, 조직 공개 범위의 열쇠(`ORG_MEMORY`), 시스템 프롬프트에 붙이는 메모리의 자리(`memoryNote`) |
| `inbox.ts` | 조직의 받은편지함(9단계). 알림의 모양과 보낸 이(`NoticeSource`: 앱 · 배포의 세션) |
| `identity.ts` | 부르는 쪽(`Principal`: 사람 · 시스템)과 관문의 판정(`admit`: 세션 → 조직 소속, 고른 조직이 소속에 없으면 첫 소속), 조직 바꾸기(`switchTenant`), 소속 · 로컬 계정의 모양(12단계) |
| `organization.ts` | 조직 만들기 · 초대 · 구성원 빼기와 역할(12c). 조직 이름(`organizationName`, 1~40자) · 다루는 사람(`canManageMembers`: 소유자) · 초대의 모양과 상태(`Invitation` · `invitationStatus`, 7일 만료 `invitationExpiry`) · 초대 만들기(`inviteVerdict`: 같은 이메일에 기다리는 초대가 있으면 막는다) · 받기(`acceptVerdict`: 초대받은 이메일만, 이미 구성원이면 역할을 둔다) · 빼기와 역할(`memberChangeVerdict`: 마지막 소유자는 빼거나 내리지 못한다) |
| `visibility.ts` | 조직 안에서 채널 · 스레드 · 세션을 볼 수 있는지(12b). 채널의 구성원(`isChannelMember`)과 보는지(`seesChannel`: 공개는 조직의 사람 모두, 비공개는 구성원, 에이전트는 구성원인 채널만, 소유자는 모두) · `canSeeChannel` · 에이전트를 부를 수 있는지(`canCallAgents`: 구성원) · 들어올 수 있는지(`canJoinChannel`), 세션이 선 자리(`SessionSeat`)와 대화를 보는 사람들(`Audience`: 채널 · 사람 · 조직, `audienceOf`) · `canSeeSession`, 승인할 수 있는 사람(`canApprove`: 그 차례를 시작한 사람) |
| `audience.ts` | 청중이 함께 볼 수 있는 채널 · 드라이브 공간(`audienceSeesChannel` · `audienceSeesSpace`)과 그 대화의 에이전트가 읽어도 되는지(`agentReadsChannel` · `agentReadsSpace`), 기억의 범위(`MemoryScope`: 조직 공개 · 비공개 채널마다 · DM 의 사람마다)와 열쇠, 적는 범위(`memoryWriteScope`)와 펼치는 범위(`memoryReadScopes`), 사람이 배포의 기억을 들여다볼 때 보는 범위(`personSeesMemory`) |
| `audience-write.ts` | 쓰는 자리가 지금 대화의 청중보다 넓지 않은지(12b 의 쓰기 쪽): 채널(`audienceCoversChannel`) · 드라이브 공간(`audienceCoversSpace`) · 기억(`audienceCoversMemory`)과 그 대화의 에이전트가 써도 되는지(`agentWritesChannel` · `agentWritesSpace`). 비공개 채널은 그 채널에만, DM 은 혼자서는 어느 채널 · 공간에도 쓰지 않는다. 더 넓은 자리에 쓰려 할 때의 판정(`channelWriteVerdict` · `spaceWriteVerdict` · `memoryWriteVerdict`: 쓴다 · DM 을 연 사람이 쓸 수 있는 자리면 묻는다 · 거절한다, 2026-11-06) |
| `credential-holder.ts` | 앱의 자격 증명의 주인: 청중 → 주인(`credentialHolderOf`, 기억의 범위와 같다) · 채널 설정이 맺는 주인(`channelHolderOf`) · 누가 맺고 끊는가(`canConnectHolder`: 사람은 자기 줄, 조직 공개는 소유자, 비공개 채널은 그 사람 구성원, 에이전트 계정의 줄은 아무도) · 누가 배포를 앱에 에이전트로 등록하고 거두는가(`canRegisterAgent`: 조직 소유자, 2026-11-06) |
| `team.ts` | 판정받는 쪽(`Actor`: 사람 · 배포), 조직의 사람 · 팀 · 프로젝트의 참여와 채널의 공개 여부(`ChannelVisibility`, 없으면 공개) · 팀의 목적(`purpose`, 없으면 아직 적은 적이 없다), 판정에 쓰는 조직의 명부(`Roster` · `inOrg` · `isOrgOwner`). 프로젝트를 열 때의 팀과 진행 담당(`planProject`), 누가 참여하는가(`isParticipant` · `canCoordinate`), 채널의 코디네이터인가(`isCoordinator`: 팀장 · 진행 담당) |
| `channel.ts` | 채널(팀 · 프로젝트)의 본문 메시지, 구성원과 코디네이터(`channelAgents` · `coordinatorOf` · 배포가 코디네이터인 채널 `coordinatedChannels`), 멘션과 받는 이(`routeOf`: 부른 이 · 코디네이터(코디네이터를 부른 말도) · 코디네이터 v0 · 아무도, `replyOf`: (스레드, 배포)마다 세션 하나, `threadReplyOf`: 코디네이터를 부르거나 코디네이터가 마지막으로 받은 스레드면 채널 세션), 끝난 스레드의 기록(`ThreadClosure`) |
| `channel-memory.ts` | 채널의 기억: 요약 · 그날 일지 · 설정의 경로(`.channel/`), 채널을 모델과 주고받는 글(`team:<번호>` · `project:<번호>`), 어림 토큰(`roughTokens`, 실물에 맞춘 비율)과 요약의 상한(`summaryVerdict`), 일지의 날짜를 세는 시간대(`rhythmOf`, 설정은 시간대 하나) |
| `channel-purpose.ts` | 채널의 목적(2026-11-06, 걷은 캔버스의 자리): 200자 상한(`purposeVerdict`, 앞뒤 빈칸을 걷고 빈 글은 비운 것) · 고치는 사람(`canEditPurpose`: 그 채널 공간에 쓸 수 있는 사람, 드라이브의 `canWrite`) · 지난 캔버스의 첫 단락을 목적으로 옮기기(`purposeFromCanvas` · `LEGACY_CANVAS_PATH`) |
| `channel-briefing.ts` | 스레드에서 멘션되거나 불린 에이전트의 브리핑(`composeBriefing`). 첫 차례는 채널(목적 포함) · 요약 · 위임 · 스레드의 지금까지 · 더 꺼내 볼 도구, 다음 차례는 지난 차례 뒤 다른 세션에 새로 온 말, 코디네이터가 전한 말로 시작한 차례는 보낸 이와 사슬. 첫 차례는 이 채널 공간에 공유받은 파일도 싣는다(`sharedFilesWithin`: 스레드가 800 을 먼저 지킨 뒤 많아야 400, 넘치면 가장 먼저 줄인다). 어림 4천 토큰 안이고(넘으면 `withinLimit` 이 몫을 줄여 다시 짓는다) 자른 것을 적는다. 채널 세션의 브리핑이 함께 쓰는 조각(채널 · 문서 · 일지 · 사슬 · 도구)도 여기 있다 |
| `channel-digest.ts` | 그날 일지의 한 줄(`digestLine`: 때 · 스레드로 가는 링크(`threadHref`)를 단 제목 · 끝낸 이 · 결과 · 쓴 파일)과 덧붙이기(`appendDigestLine`, 하루 상한을 넘으면 더하지 않는다). 스레드가 끝날 때 쓴다 |
| `channel-session.ts` | 코디네이터의 채널 세션(채널마다 하나): 제목(「마케팅 · 팀장」) · 답이 설 스레드(`replyThreadOf`) · 아직 실리지 않은 스레드 끝 알림(`pendingNotes`) · 압축 뒤 첫 차례(`compactedSince`) · 알림으로 지금 깨울지(`wakesNow`) · 알림에 실을 마지막 답(`noteEnding`) · 스레드에 서는 코디네이터의 말(`coordinatorThreads`) |
| `channel-session-briefing.ts` | 코디네이터의 채널 세션의 브리핑(`composeChannelBriefing`). 첫 차례와 압축 뒤 첫 차례는 채널(목적 포함) · 요약 · 최근 일지 · 이 채널 공간에 공유받은 파일, 차례마다 받은 말 · 답이 설 스레드 · 끝난 스레드(결과 · 마지막 답) · 「채널의 상태가 바뀌었으면 요약을 고친다」 |
| `channel-relay.ts` | 에이전트끼리 전하는 말의 사슬(`chainOf` · `nextRelay`): 처음 차례의 번호와 몇 번째로 전한 말인지, 사람의 말 하나 뒤 세 번의 상한(`RELAY_LIMIT`) |
| `drive.ts` | 조직 드라이브의 공간 · 파일 · 판의 모양과 **공간의 읽기 · 쓰기 판정 하나(`canRead` · `canWrite`)**, 그 판정으로 고른 읽을 수 있는 공간(`readableSpaces`). 팀 · 프로젝트 공간은 그 채널을 보는 이가 읽고(`seesChannel`) 그 채널의 구성원이 쓴다(12b, 팀원 에이전트도 자기 팀 공간에 쓴다). 공용 공간은 사람만 쓴다. 판의 몸(`DriveBody`: 바이트의 자리 · 옮기기 전의 글)과 같은 몸인지(`sameBody`: 해시와 형식), 파일의 변하지 않는 번호(`fileId`), 경로와 크기(파일 4MB · 글 1MB)의 규칙 |
| `drive-share.ts` | 드라이브 파일의 공유(`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`). 공유 한 줄(`FileShare`: 파일의 번호 · 주인 공간 · 공유받은 공간 · `view`/`edit`)과 공유받은 목록의 줄(`SharedEntry`), 파일 단위의 판정(`canReadFile`: 주인 공간이나 공유받은 공간 하나라도 읽으면, `canEditFile`: 주인 공간이나 고치기로 공유받은 공간에 쓸 수 있으면, 청중을 주면 그 대화의 범위로), 쓰기 쪽 청중(`audienceCoversFile`: 파일을 보는 공간 모두)과 DM 에서 묻는지(`fileWriteVerdict`: 공간의 `spaceWriteVerdict` 를 파일로 넓혔다), 공유하는 사람과 대상(`canManageShares` · `shareVerdict`: 주인 공간에 쓸 수 있는 사람만, 에이전트는 아니고, 다시 공유 · 주인 공간 자신 · 볼 수 없는 공간은 안 된다), 공유 목록에 실을 것(`sharesFor`: 파일을 관리하는 사람에게는 모두, 볼 수 없는 대상 공간은 `visible: false`), 주인 · 공유받은 공간이 남은 공유(`liveShares`) |
| `drive-bytes.ts` | 바이트 저장소의 포트(`ByteStore`: 두기 · 받기 · 지우기 · 서명한 주소)와 메모리 구현(`memoryBytes`), 바이트의 자리(`DriveBlob`), 덮어쓰지 않는 객체 열쇠(`driveObjectKey`: `drive/<조직>/<공간>/<파일 번호>/<판 번호>`)와 받는 열쇠의 모양(`validObjectKey`), 미디어 형식(`mediaTypeOf` · `isTextMedia` · 같은 출처에서 보여도 되는 그림 `inlineSafe`). 계약은 `contract-bytes.ts`(`@os-playground/agents/contract-bytes`) |
| `cron.ts` | 다섯 칸 cron 을 IANA 시간대의 벽시계로 맞추고 다음 실행(`upcomingRuns`)과 창 안의 마지막 실행(`latestRunIn`)을 셈한다. `Intl` 만 쓴다 |
| `deployment.ts` | 배포의 깨우기: 상태(활성 · 일시 중지 · 보관)와 그 바꾸기, 실행(run)의 모양(앱 이벤트나 앱의 다시 깨우기가 깨웠으면 `source`), 지금 돌 예약 시각(`dueAt`), 웹훅의 말, 밖으로 내는 사건의 이름(`deployment.*` · `deployment_run.*`) |
| `template.ts` | 팀 템플릿의 칸(Effect Schema: 팀원 · 팀장 · 필요한 앱 · 팀 일정 · 승인 자리 · 팀 공간의 틀 · 프로젝트 템플릿 · 채울 칸, 팀과 프로젝트 템플릿의 목적은 없어도 된다)과 검사(`validateTemplate`, 목적 200자 `purpose_too_long`), 버전 규칙(`templateOutcome`), 팀이 도는 템플릿(`TeamTemplate`) |
| `template-render.ts` | 채울 칸의 값을 `{{이름}}` 에 한 번에 넣는다(`renderTemplate`, 팀 · 프로젝트의 목적에도). 빠진 필수 칸 · 맞지 않는 값 · 선언하지 않은 칸은 막고, 선언하지 않은 자리표시는 그대로 두고 알린다 |
| `template-plan.ts` | 넣을 계획(`planInjection`): 팀(이름 · 칸을 채운 목적, 채워서 200자를 넘으면 `purpose_overflow` 로 서지 않는다) · 정의 · 배포 · 팀장 · 일정 · 틀 · 승인자 · 빠진 앱, 넣는 사람의 판정(`canWrite`), 팀 채널에 올릴 소개(`introductionsOf`) |
| `template-diff.ts` | 템플릿 두 버전의 차이(`diffTemplates`). 바뀐 이름 · 설명 · 목적(프로젝트의 목적은 `project.purpose`)과, 열쇠로 견준 팀원 · 일정 · 틀 · 프로젝트 · 앱 · 승인 자리 · 칸 |
| `environment.ts` | 환경(13단계)의 칸(Effect Schema). Managed Agents 의 `config`(`cloud` · `packages` · `networking`)는 이름과 모양 그대로, 우리가 더한 칸은 `computer`(자원 · 드라이브 · 금고 줄)에 따로 모은다. Managed Agents 가 400 으로 막는 검사(`environmentIssues`)와 허용 호스트의 모양(`validHost`) · 맞는지(`hostAllowed`), 금고 줄이 앱 하나를 쓰게 하는지(`credentialAllowed`), 조직의 기본 환경(`defaultEnvironmentDraft`, Unrestricted)과 새 환경 양식의 첫 값(`blankEnvironmentDraft`, Limited · 허용 없음), Managed Agents 로 넘길 본문(`managedAgentsBody`) |
| `computer.ts` | 배포의 컴퓨터 한 줄(뜬 환경 · 설정의 사본 · 뜬 때 · 상태)과 지금 환경과 맞는지(`computerDrift`: 지금 · 바뀜 · 옮겨 감), 바뀐 자리(`driftedParts`), 칸의 차례와 상관없는 설정 글(`specText`, 커널이 그 해시를 세션 머리에 남긴다) |
| `testing/seo-geo-team.ts` | 본보기 템플릿 「SEO/GEO 콘텐츠 팀」(`@os-playground/agents/testing/seo-geo-team`). 도메인 · 장부 · 커널 테스트가 함께 쓴다 |
| `store.ts` | 장부의 포트. 세션 · 사건 · 프로젝트 · 정의 · 인스턴스(상태 · 실행 기록 · 웹훅 비밀 · 앱 이벤트 구독) · 메모리 · 사람 · 팀 · 드라이브 · 팀 템플릿 · 채널 메시지 · 앱의 동의와 한 일 · 받은편지함 · 앱의 다시 깨우기 · 앱의 자격 증명 금고와 그 잠금 · 설치한 앱 · 환경과 배포의 컴퓨터 · 끝난 스레드 · 구성원 빼기와 역할 · 초대 · 드라이브 파일의 공유의 연산마다 메서드 하나. 조직을 가리지 않는 읽기는 조직 모두 · 사람의 소속 · 줄의 조직 · 로컬 계정(이메일 · 사람 번호) · 토큰의 해시로 찾는 초대뿐이다(관문 · 사람 없이 도는 길 · 초대 링크만 쓴다). 뺀 사람은 명부 · 소속에서 빠지고 팀원 · 프로젝트의 초대 · 진행 담당에서도 빠지며 남긴 것은 남는다(12c). 세션은 연 사람(`openedBy`)을 적는다. 팀 · 프로젝트는 공개 여부를 늘 채워 돌려주고 목적은 적은 그대로 돌려주며(칸이 없으면 아직 적은 적이 없고 빈 글은 비운 것, `setTeamPurpose` · `updateProject`), 기억은 범위(`scope`, 없으면 조직 공개)마다 따로 쌓인다(12b). 배포와 세션은 환경을 가리킨다(`environmentId`, 비면 기본 환경). 구독 · 자격 증명 · 설치한 앱의 모양은 `@os-playground/apps` 의 `AppSubscription` · `AppCredential` · `AppInstallation` 이다 |
| `ledger.ts` | 메모리 장부의 상태와 갈고리(`LedgerHooks`). 표가 늘면 칸을 더하고 옛 칸은 고치지 않는다 |
| `memory-store.ts` | 메모리 장부. 계약의 기준이고, 갈고리를 걸면 파일 장부가 된다. 표의 묶음은 `memory-projects.ts` · `memory-teams.ts` · `memory-drive.ts` · `memory-drive-shares.ts`(공유, 지운 파일의 공유는 `memory-drive.ts` 가 함께 지운다) · `memory-deployments.ts` · `memory-app-subscriptions.ts` · `memory-templates.ts` · `memory-channels.ts` · `memory-app-access.ts` · `memory-inbox.ts` · `memory-app-credentials.ts`(잠금은 장부 안의 사슬) · `memory-app-installations.ts` · `memory-environments.ts` · `memory-identity.ts` · `memory-membership.ts`(구성원 빼기 · 역할 · 초대) · `memory-app-evals.ts`(7d-4) |
| `contract.ts` | 장부의 계약 테스트 한 벌(`@os-playground/agents/contract`). **테스트 이름이 장부의 규칙이다.** 묶음은 `contract-teams.ts` · `contract-drive.ts` · `contract-drive-shares.ts`(공유는 파일 하나 · 공간 하나에 한 줄, 파일을 지우면 공유도 지운다) · `contract-deployments.ts` · `contract-app-subscriptions.ts` · `contract-templates.ts` · `contract-channels.ts` · `contract-app-access.ts` · `contract-app-credentials.ts`(잠금은 갱신을 동시에 두 번 불러도 하나씩 들인다) · `contract-app-installations.ts` · `contract-environments.ts` · `contract-identity.ts`(두 조직이 섞이지 않는지를 표마다 한 번에 잰다) · `contract-membership.ts`(초대 받기 · 취소는 한 번만, 뺀 사람은 다시 적히지 않는다) · `contract-marketplace.ts` · `contract-app-store.ts`(7c 의 전역 표: 프로필 · 커넥터 · 스캔 · 묶음 · 판 · 제출 · 심사의 사건 · 목록) · `contract-app-evals.ts`(7d-4 의 평가 케이스 · 실행) |

- ⚠ 읽기는 모두 테넌트로 좁힌다. 다른 테넌트의 행은 없는 것으로 답한다.
- ⚠ 장부의 규칙을 바꾸면 `contract.ts` 의 테스트 이름부터 고치고, 메모리 · 파일 · Postgres 구현이 모두 지나게 한다.
- ⚠ 자격 증명의 봉인한 글(`sealed` · `pending`)은 장부가 풀지 않고 받은 그대로 돌려준다. 봉인과 풀기는 커널의 몫이다.
- ⚠ 장부의 드라이브는 바이트를 들지 않고 판마다 바이트의 자리만 든다. 바이트를 두고 받는 일은 커널이 바이트 저장소로 한다. 옮기기 전의 판(`inline`)을
  자리로 바꾸는 `moveDriveVersion` 이 판의 줄을 고치는 유일한 길이다.
- ⚠ 장부는 참조가 맞는지(그 테넌트의 팀 · 사람 · 배포인지)만 지킨다. 누가 무엇을 읽고 쓰고 맡는지는 `team.ts` · `drive.ts` 가 판정한다.
- ⚠ 공유는 파일의 번호를 가리키고 경로는 읽을 때 지금 파일에서 싣는다. 파일을 지우면 공유도 함께 지운다. 누가 공유하고 공유받은 파일을 읽는지는 `drive-share.ts` 가 판정한다.
- ⚠ 템플릿의 지난 버전은 고치지 않는다. 팀이 도는 템플릿은 출처를 번호로만 적고 채운 내용을 통째로 들어, 출처가 바뀌거나 사라져도 넣은 버전으로 돈다.
- ⚠ 장부는 기본 환경이 조직마다 하나인지와, 배포가 새로 가리키는 환경이 그 테넌트의 보관하지 않은 것인지만 지킨다. 기본 환경을 언제 세우고 세션이 어느 환경을 적는지는 커널이 정한다.
- ⚠ 자격 증명의 줄은 (테넌트, 앱, 주인)마다 하나이고 잠금도 주인마다다. 주인을 싣기 전의 줄은 조직 공개(`org`)로 읽는다.
- ⚠ 자격 증명의 잠금(`lockAppCredential`)은 서버가 여럿이어도 하나씩 들여야 한다. 메모리 · 파일 장부는 프로세스 안에서, Postgres 는 DB 의 advisory lock 으로 지킨다.
