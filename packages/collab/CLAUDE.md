# collab

조직 안에서 함께 일하는 자리의 도메인입니다. 팀 · 프로젝트 · 채널(메시지 · 스레드 · 브리핑 · 기억) · 누가 무엇을 보고 쓰는지(공개 범위와
청중) · 드라이브(공간 · 파일 · 공유 · 바이트) · 팀 템플릿 · 받은편지함을 둡니다(팀 · 드라이브는
`docs/decisions/2026-11-05-팀-프로젝트-드라이브-v0-의-표.md`, 팀 템플릿은 `docs/decisions/2026-11-05-팀-템플릿-v0-의-모양.md`).
표는 `collab` 스키마에 있습니다. `effect` 밖의 런타임 의존을 넣지 않습니다.
도메인 패키지끼리의 의존은 `ledger → collab → agents → org` 한 방향이고, 그 아래에 `apps` · `session` 이 있습니다. 표는 같은 이름의 스키마에 둡니다(`ledger` 의 세션 표만 `sessions` 스키마).

| 파일 | 맡는 것 |
|---|---|
| `team.ts` | 팀 · 프로젝트의 참여와 채널의 공개 여부(`ChannelVisibility`, 없으면 공개) · 팀의 목적(`purpose`, 없으면 아직 적은 적이 없다), 판정에 쓰는 조직의 명부(`Roster` · `inOrg` · `isOrgOwner`). 프로젝트를 열 때의 팀과 진행 담당(`planProject`), 누가 참여하는가(`isParticipant` · `canCoordinate`), 채널의 코디네이터인가(`isCoordinator`: 팀장 · 진행 담당). 판정받는 쪽(`Actor`)과 조직의 사람(`Member`)은 `@os-playground/org` 에 있다 |
| `project.ts` | 프로젝트 한 줄(`Project`: 참여한 팀 · 연 팀 · 진행 담당 · 초대한 이 · 공개 여부 · 목적)과 코디네이터에게 한 말(`ProjectMessage`), 열 때 받는 칸(`NewProject`) |
| `channel.ts` | 채널(팀 · 프로젝트)의 본문 메시지, 구성원과 코디네이터(`channelAgents` · `coordinatorOf` · 배포가 코디네이터인 채널 `coordinatedChannels`), 멘션과 받는 이(`routeOf`: 부른 이 · 코디네이터(코디네이터를 부른 말도) · 코디네이터 v0 · 아무도, `replyOf`: (스레드, 배포)마다 세션 하나, `threadReplyOf`: 코디네이터를 부르거나 코디네이터가 마지막으로 받은 스레드면 채널 세션), 끝난 스레드의 기록(`ThreadClosure`) |
| `channel-memory.ts` | 채널의 기억: 요약 · 그날 일지 · 설정의 경로(`.channel/`), 채널을 모델과 주고받는 글(`team:<번호>` · `project:<번호>`), 어림 토큰(`roughTokens`, 실물에 맞춘 비율)과 요약의 상한(`summaryVerdict`), 일지의 날짜를 세는 시간대(`rhythmOf`, 설정은 시간대 하나) |
| `channel-purpose.ts` | 채널의 목적(2026-11-06, 걷은 캔버스의 자리): 200자 상한(`purposeVerdict`, 앞뒤 빈칸을 걷고 빈 글은 비운 것) · 고치는 사람(`canEditPurpose`: 그 채널 공간에 쓸 수 있는 사람, 드라이브의 `canWrite`) · 지난 캔버스의 첫 단락을 목적으로 옮기기(`purposeFromCanvas` · `LEGACY_CANVAS_PATH`) |
| `channel-briefing.ts` | 스레드에서 멘션되거나 불린 에이전트의 브리핑(`composeBriefing`). 첫 차례는 채널(목적 포함) · 요약 · 위임 · 스레드의 지금까지 · 더 꺼내 볼 도구, 다음 차례는 지난 차례 뒤 다른 세션에 새로 온 말, 코디네이터가 전한 말로 시작한 차례는 보낸 이와 사슬. 첫 차례는 이 채널 공간에 공유받은 파일도 싣는다(`sharedFilesWithin`: 스레드가 800 을 먼저 지킨 뒤 많아야 400, 넘치면 가장 먼저 줄인다). 어림 4천 토큰 안이고(넘으면 `withinLimit` 이 몫을 줄여 다시 짓는다) 자른 것을 적는다. 채널 세션의 브리핑이 함께 쓰는 조각(채널 · 문서 · 일지 · 사슬 · 도구)도 여기 있다 |
| `channel-digest.ts` | 그날 일지의 한 줄(`digestLine`: 때 · 스레드로 가는 링크(`threadHref`)를 단 제목 · 끝낸 이 · 결과 · 쓴 파일)과 덧붙이기(`appendDigestLine`, 하루 상한을 넘으면 더하지 않는다). 스레드가 끝날 때 쓴다 |
| `channel-session.ts` | 코디네이터의 채널 세션(채널마다 하나): 제목(「마케팅 · 팀장」) · 답이 설 스레드(`replyThreadOf`) · 아직 실리지 않은 스레드 끝 알림(`pendingNotes`) · 압축 뒤 첫 차례(`compactedSince`) · 알림으로 지금 깨울지(`wakesNow`) · 알림에 실을 마지막 답(`noteEnding`) · 스레드에 서는 코디네이터의 말(`coordinatorThreads`) |
| `channel-session-briefing.ts` | 코디네이터의 채널 세션의 브리핑(`composeChannelBriefing`). 첫 차례와 압축 뒤 첫 차례는 채널(목적 포함) · 요약 · 최근 일지 · 이 채널 공간에 공유받은 파일, 차례마다 받은 말 · 답이 설 스레드 · 끝난 스레드(결과 · 마지막 답) · 「채널의 상태가 바뀌었으면 요약을 고친다」 |
| `channel-relay.ts` | 에이전트끼리 전하는 말의 사슬(`chainOf` · `nextRelay`): 처음 차례의 번호와 몇 번째로 전한 말인지, 사람의 말 하나 뒤 세 번의 상한(`RELAY_LIMIT`) |
| `visibility.ts` | 조직 안에서 채널 · 스레드 · 세션을 볼 수 있는지(12b). 채널의 구성원(`isChannelMember`)과 보는지(`seesChannel`: 공개는 조직의 사람 모두, 비공개는 구성원, 에이전트는 구성원인 채널만, 소유자는 모두) · `canSeeChannel` · 에이전트를 부를 수 있는지(`canCallAgents`: 구성원) · 들어올 수 있는지(`canJoinChannel`), 세션이 선 자리(`SessionSeat`)와 대화를 보는 사람들(`Audience`: 채널 · 사람 · 조직, `audienceOf`) · `canSeeSession`, 승인할 수 있는 사람(`canApprove`: 그 차례를 시작한 사람) |
| `audience.ts` | 청중이 함께 볼 수 있는 채널 · 드라이브 공간(`audienceSeesChannel` · `audienceSeesSpace`)과 그 대화의 에이전트가 읽어도 되는지(`agentReadsChannel` · `agentReadsSpace`), 기억의 범위(`MemoryScope`: 조직 공개 · 비공개 채널마다 · DM 의 사람마다)와 열쇠, 적는 범위(`memoryWriteScope`)와 펼치는 범위(`memoryReadScopes`), 사람이 배포의 기억을 들여다볼 때 보는 범위(`personSeesMemory`) |
| `audience-write.ts` | 쓰는 자리가 지금 대화의 청중보다 넓지 않은지(12b 의 쓰기 쪽): 채널(`audienceCoversChannel`) · 드라이브 공간(`audienceCoversSpace`) · 기억(`audienceCoversMemory`)과 그 대화의 에이전트가 써도 되는지(`agentWritesChannel` · `agentWritesSpace`). 비공개 채널은 그 채널에만, DM 은 혼자서는 어느 채널 · 공간에도 쓰지 않는다. 더 넓은 자리에 쓰려 할 때의 판정(`channelWriteVerdict` · `spaceWriteVerdict` · `memoryWriteVerdict`: 쓴다 · DM 을 연 사람이 쓸 수 있는 자리면 묻는다 · 거절한다, 2026-11-06) |
| `credential-holder.ts` | 앱의 자격 증명의 주인: 청중 → 주인(`credentialHolderOf`, 기억의 범위와 같다) · 채널 설정이 맺는 주인(`channelHolderOf`) · 누가 맺고 끊는가(`canConnectHolder`: 사람은 자기 줄, 조직 공개는 소유자, 비공개 채널은 그 사람 구성원, 에이전트 계정의 줄은 아무도) · 누가 배포를 앱에 에이전트로 등록하고 거두는가(`canRegisterAgent`: 조직 소유자, 2026-11-06) |
| `inbox.ts` | 조직의 받은편지함(9단계). 알림의 모양과 보낸 이(`NoticeSource`: 앱 · 배포의 세션) |
| `drive.ts` | 조직 드라이브의 공간 · 파일 · 판의 모양과 **공간의 읽기 · 쓰기 판정 하나(`canRead` · `canWrite`)**, 그 판정으로 고른 읽을 수 있는 공간(`readableSpaces`). 팀 · 프로젝트 공간은 그 채널을 보는 이가 읽고(`seesChannel`) 그 채널의 구성원이 쓴다(12b, 팀원 에이전트도 자기 팀 공간에 쓴다). 공용 공간은 사람만 쓴다. 판의 몸(`DriveBody`: 바이트의 자리 · 옮기기 전의 글)과 같은 몸인지(`sameBody`: 해시와 형식), 파일의 변하지 않는 번호(`fileId`), 경로와 크기(파일 4MB · 글 1MB)의 규칙 |
| `drive-share.ts` | 드라이브 파일의 공유(`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`). 공유 한 줄(`FileShare`: 파일의 번호 · 주인 공간 · 공유받은 공간 · `view`/`edit`)과 공유받은 목록의 줄(`SharedEntry`), 파일 단위의 판정(`canReadFile`: 주인 공간이나 공유받은 공간 하나라도 읽으면, `canEditFile`: 주인 공간이나 고치기로 공유받은 공간에 쓸 수 있으면, 청중을 주면 그 대화의 범위로), 쓰기 쪽 청중(`audienceCoversFile`: 파일을 보는 공간 모두)과 DM 에서 묻는지(`fileWriteVerdict`: 공간의 `spaceWriteVerdict` 를 파일로 넓혔다), 공유하는 사람과 대상(`canManageShares` · `shareVerdict`: 주인 공간에 쓸 수 있는 사람만, 에이전트는 아니고, 다시 공유 · 주인 공간 자신 · 볼 수 없는 공간은 안 된다), 공유 목록에 실을 것(`sharesFor`: 파일을 관리하는 사람에게는 모두, 볼 수 없는 대상 공간은 `visible: false`), 주인 · 공유받은 공간이 남은 공유(`liveShares`) |
| `drive-bytes.ts` | 바이트 저장소의 포트(`ByteStore`: 두기 · 받기 · 지우기 · 서명한 주소)와 메모리 구현(`memoryBytes`), 바이트의 자리(`DriveBlob`), 덮어쓰지 않는 객체 열쇠(`driveObjectKey`: `drive/<조직>/<공간>/<파일 번호>/<판 번호>`)와 받는 열쇠의 모양(`validObjectKey`), 미디어 형식(`mediaTypeOf` · `isTextMedia` · 같은 출처에서 보여도 되는 그림 `inlineSafe`). 계약은 `contract-bytes.ts`(`@os-playground/collab/contract-bytes`) |
| `template.ts` | 팀 템플릿의 칸(Effect Schema: 팀원 · 팀장 · 필요한 앱 · 팀 일정 · 승인 자리 · 팀 공간의 틀 · 프로젝트 템플릿 · 채울 칸, 팀과 프로젝트 템플릿의 목적은 없어도 된다)과 검사(`validateTemplate`, 목적 200자 `purpose_too_long`), 버전 규칙(`templateOutcome`), 팀이 도는 템플릿(`TeamTemplate`) |
| `template-render.ts` | 채울 칸의 값을 `{{이름}}` 에 한 번에 넣는다(`renderTemplate`, 팀 · 프로젝트의 목적에도). 빠진 필수 칸 · 맞지 않는 값 · 선언하지 않은 칸은 막고, 선언하지 않은 자리표시는 그대로 두고 알린다 |
| `template-plan.ts` | 넣을 계획(`planInjection`): 팀(이름 · 칸을 채운 목적, 채워서 200자를 넘으면 `purpose_overflow` 로 서지 않는다) · 정의 · 배포 · 팀장 · 일정 · 틀 · 승인자 · 빠진 앱, 넣는 사람의 판정(`canWrite`), 팀 채널에 올릴 소개(`introductionsOf`) |
| `template-diff.ts` | 템플릿 두 버전의 차이(`diffTemplates`). 바뀐 이름 · 설명 · 목적(프로젝트의 목적은 `project.purpose`)과, 열쇠로 견준 팀원 · 일정 · 틀 · 프로젝트 · 앱 · 승인 자리 · 칸 |
| `testing/seo-geo-team.ts` | 본보기 템플릿 「SEO/GEO 콘텐츠 팀」(`@os-playground/collab/testing/seo-geo-team`). 도메인 · 장부 · 커널 테스트가 함께 쓴다 |

- ⚠ 누가 무엇을 읽고 쓰고 맡는지는 `team.ts` · `drive.ts` · `drive-share.ts` · `visibility.ts` · `audience*.ts` 가 판정한다. 장부는 참조가 맞는지만 지킨다.
