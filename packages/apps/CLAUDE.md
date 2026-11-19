# apps

앱의 도메인입니다. 앱은 MCP 서버 하나와 우리가 주는 웹훅 · 읽기 API · MCP Events 구독 · 앱 API(메모리 · 드라이브 · 알림 · 재실행)로
섭니다(`docs/decisions/2026-11-05-앱은-MCP-서버와-웹훅과-읽기-API-로-선다.md`, 7c 의 커넥터 등록부 · 묶음 · 스토어는
`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`, 9단계는
`docs/decisions/2026-11-05-앱에게-더-주는-것은-설치할-때-동의받고-호출할-때마다-판정한다.md`). 순수 규칙만 두고 `effect` 밖의 런타임 의존을 넣지 않습니다.
앱 서버를 호출하고 서명을 확인하는 일은 커널이 합니다.

| 파일 | 맡는 것 |
|---|---|
| `manifest.ts` | 매니페스트의 칸과 읽기, 앱 번호의 규칙(`validAppId`), 앱이 청하는 권한(`conversation.read` · `memory.read` · `memory.write` · `drive.read` · `drive.write` · `notify` · `schedule` · `agent.wake` · `drive.open`), 열 수 있는 링크(`opens`: 패턴과 도구, 2026-11-06), 인가 서버에 미리 등록한 클라이언트 번호(`oauth.clientId`), 에이전트의 계정을 받는지(`agents`: 등록 범위 · 권한 화면의 주소) |
| `consent.ts` | 설치할 때의 동의(9단계): 동의의 모양(`AppGrant`, (조직, 사람, 앱)마다 하나이고 그 사람은 실행 주체다, 2026-11-18), 앱이 가진 권한 = 청한 것 ∩ 동의한 것(`effectivePermissions`, 동의 기록이 없으면 `conversation.read` · `agent.wake` 만), 동의 화면의 줄(`consentItems`)과 권한의 해요체 이름 · 설명, **어느 권한이 어느 API 를 허용하는지(`permissionFor` · `judgeApi`)** · 7d-3 의 「개발자에게 대화 공유」(`shareConversations`) |
| `app-api.ts` | 앱 API 의 요청 읽기(메모리 쓰기 · 드라이브 쓰기 · 알림 · 재실행), 메모리의 앱 폴더(`appMemoryPath`), 재실행의 모양(`AppWake`)과 그것을 실행하기의 이벤트로 옮기기(`appWakeEvent`) |
| `audit.ts` | 앱이 한 일 한 줄(`AppCall`)과 그 결과(허용 · 거절 · 실패) |
| `records.ts` | 개발자 기록: 가명표(`pseudonymTable`)와 글 속 이름 바꾸기(`scrub`), 세션 하나의 기록(`developerSession`), 세션의 이벤트에서 그 앱의 도구 호출 모으기(`modelToolFacts`), 도구 · API 의 사용량(`toolUsage` · `apiUsage`) |
| `tools.ts` | 클로드 코드의 도구 이름(`mcp__<앱>__<도구>`)과 그 앱 |
| `webhooks.ts` | DB 의 이벤트를 번호와 종류만 실은 앱 웹훅으로 옮긴다 |
| `conversation.ts` | 읽기 API 가 돌려주는 범위. 앱의 권한이 정한다 |
| `widget.ts` · `bridge.ts` | 화면 프레임 선택하기(MCP Apps · ChatGPT), CSP(창과 화면 출처는 열지 않는 `CspGuard`), 화면의 설명 · 실행되는 동안의 글, 화면과 호스트 사이 다리의 메시지(파일 · 모달 · 목록 · 진행 · 취소 · `tool-input-partial` · `tool-cancelled` 까지, ChatGPT 의 앱에서 열기 · 화면 안의 이동 · `openExternal` 의 되돌아올 곳). 옛 이름 `openai/visibility: "private"` 도 모델에게 숨긴다 |
| `place.ts` | 앱 화면이 서는 자리(2026-11-09): 사람이 보는 자리(`WidgetPlace`: 대화 · 사이드 패널 · 크게 보기 · 작은 창)와 앱에게 알리는 표시 방식의 대응(`displayModeOf`, 사이드 패널은 `fullscreen`) · 사람이 옮길 수 있는 자리(`switchPlaces`) · 화면이 요청한 방식으로 옮길 자리(`nextPlace`) · 칸의 크기(`containerDimensionsOf`) · 자리마다 화면 하나(`withPlace`) |
| `comment.ts` | 앱 화면의 댓글(2026-11-09, 2a · 2b): 고정점(`WidgetAnchor`: 글 4,000자 · 요소의 이름표 80자와 참조 200자 · 점의 가로 · 세로 %, `readAnchor`)과 사각형 · 댓글의 글(2,000자, `readCommentBody`) · 스레드와 댓글의 모양(`WidgetCommentThread` · `WidgetThreadView`) · 「댓글」 목록의 거르기와 턴(`threadsInView`: 이 화면 · 모든 화면, 해결한 댓글 보기) · 화면 안의 핀(`pinsOf`: 해결하지 않은 스레드, 번호와 자리만). 2b 의 에이전트 멘션하기: 호출하는 댓글인지(`mentionsAgent`) · 보낼 말과 발췌(`commentCall`, 4,000자) · 「{에이전트} · {이름} 님이 호출해서」(`viaLabel`) · 댓글 칸의 이름 채우기(`completeMention`) · 답을 기다리는 스레드(`awaitingAgent`). 다리의 `os/anchor` · `os/pin-open` · `os/pins-offscreen` · `os/comments-ready` 와 창이 보내는 `commentMode` · `showPins` 는 `bridge.ts` 에 있다 |
| `share.ts` | 앱 화면의 공유(2026-11-10, 3a): 공유한 때의 복사본(`WidgetSnapshot`: 도구 입력 · 결과 · 화면 상태 · 프레임의 HTML, `snapshotOf`, 1MB `SNAPSHOT_MAX`, 프레임의 연결 · 프레임 도메인과 권한은 걷는다)과 다시 읽기(`WidgetSnapshotSchema` · `readSnapshot`) · 끝내고 공개 링크를 켜고 끌 수 있는 사람(`canManageShare`: 만든 사람 · 조직 소유자) · 공개 링크로 보일 모양(`publicShareView`: 앱 이름 · 공유한 때 · 복사본만, 3b) · 조직 공유에 확인이 필요한 자리(`shareNeedsConfirm`: DM · 비공개 채널) · 보기만 하는 화면이 받는 다리의 동작(`sharedViewAllows`: 바깥 링크만 묻고 나머지는 거절) |
| `sandbox.ts` | 화면의 출처(7b-1): 이름 짓기(`ui.domain` · `openai/widgetDomain` 이나 `app--<앱 번호>`) · 출처의 프레임 · Host 에서 이름 읽기, `ui.permissions` → `allow`, 테두리, 목록과 읽은 답의 `_meta` 합치기, 프록시에 보내는 리소스 알림 |
| `catalog.ts` | 앱 서버의 목록 여러 쪽(`nextCursor`)과 리소스 프레임이 주소에 맞는지 |
| `files.ts` | ChatGPT 의 파일 칸(`openai/fileParams`)을 서버의 파일로 다시 채우는 규칙과, 쓰는 중인 넣은 값을 닫아 읽기(`recoverJson`) |
| `events.ts` | MCP Events(8b): `events/list` 읽기, 구독 · 끊기의 매개변수, 콜백이 받은 본문 읽기와 challenge, 거절의 이유(`subscribeFailureOf`). 구독은 프로젝트의 앱 이벤트 트리거 줄이 갖는다(2026-11-18, `@os-playground/agents` 의 `project-trigger.ts`). 옛 실행 기록의 출처 모양(`AppEventSource`)만 남겼다 |
| `oauth-discovery.ts` | OAuth 발견(7b-2): 401 의 Bearer 도전 읽기, 보호 자원 · 인가 서버 메타데이터의 주소 턴과 읽기(`resource` · `issuer` · S256 · https 검사), 정준 자원 주소 |
| `oauth-flow.ts` | OAuth 흐름(7b-2): 등록 선택하기(미리 받은 번호 → CIMD → 동적 등록), 범위와 단계 올리기 · 모자란 범위(`scopeShortfall`), 인가 주소, 콜백 확인(state → iss → error), 토큰 요청과 답, 갱신 규칙(`freshness`) |
| `credential.ts` | 자격 증명 금고의 한 줄(`AppCredential`: 주인 `holder` · 인가 서버의 사용자 `subject`)과 화면의 연결 상태(`connectionView`), 봉인의 문맥(`sealContext`, 주인마다), 주인의 키(`org` · `team:` · `project:` · `person:` · 고용한 에이전트의 에이전트 계정 `agent:`)와 줄을 보는 턴(`holderChain`: 주인 → 조직 공개, 고용한 에이전트의 부름은 `callChain`: 에이전트 계정 → 주인 → 조직 공개, DM 은 빼고) · 자격 증명의 종류(`kind`: `oauth` · 에이전트 계정 `agent` . 2026-11-18 전에 붙여 넣은 API 키의 줄 `token` 은 같은 날 지웠고 파일 DB 는 열 때 `withoutRetiredKeys` 로 걷는다) · 범위가 모자란 도구(2026-11-06): 모자란 범위와 막힌 도구 적기(`noteShortfall`, 연결은 그대로) · 다시 인가한 뒤 남는 것(`shortfallAfterGrant`) · 「권한 더 받기」의 범위(`stepUpScope`) · 지난 「다시 연결(scope)」 줄 읽기(`fromLegacyScope`) |
| `oauth-identity.ts` | 사람의 줄을 맺을 때 `openid` 를 청할지(`withOpenId`)와 토큰 끝점이 준 ID 토큰의 `sub`(`idTokenSubject`, iss · aud · exp 를 견준다) |
| `agent-client.ts` | 에이전트의 계정(2026-11-06): 인가 서버가 받는지(`acceptsAgentClients`: 등록 끝점 · `private_key_jwt`), 소유자의 토큰으로 보낼 등록 본문(`agentRegistrationRequest`: 이름 · `jwks_uri` 만, RFC 7591) · 답 읽기(`readAgentRegistration`: 비밀은 버리고 https 가 아닌 관리 주소는 관리 토큰과 함께 버린다) · 증서의 칸(`clientAssertionClaims`: iss = sub = 클라이언트 번호, aud = issuer, 5분) · 토큰 요청 본문(`clientCredentialsBody`) |
| `openai-tools.ts` | ChatGPT 의 도구 칸: 도구의 `securitySchemes`(`securitySchemesOf` · `toolAccess`: 열림 · 연결부터 · 단계 올리기, 도구 이름을 주면 막힌 도구도 단계 올리기) · 오류 결과의 `mcp/www_authenticate`(`resultChallenge`) · 화면 번호(`withWidgetSession`) · 연결한 계정(`profileToolOf` · `readProfile`) · 호출의 힌트(`callHints` · `userLocationOf`, 좌표 없이 시간대와 나라만) |
| `external-link.ts` | 화면이 여는 바깥 링크(`externalLink`): `openai/widgetCSP.redirect_domains` 에 든 곳만 바로 열고 `redirectUrl` 을 붙인다. 그 밖은 사람에게 묻는다 |
| `installation.ts` | 사람이 추가한 앱 한 줄(`AppInstallation`, DB 의 표)과 DB 로 옮기기 전의 파일(`{ apps: [...] }`)을 읽는 규칙(`legacyAppsOf`) · 설치의 출처(`InstallationSource`: 커넥터 · 스토어의 목록 · 써 보는 버전 · 조직 앱 · 플러그인 업로드 `upload` · 커스텀 커넥터 `custom`, 없으면 옛 붙여 넣은 앱) · 화면에서 앱이 온 곳(`addedFrom`: 사람이 직접 더하는 것은 업로드와 커스텀 커넥터 둘(`SELF_ADDED`)이고 나머지는 스토어, 2026-11-18) |
| `custom-connector.ts` | 커스텀 커넥터(2026-11-18): 원격 MCP 주소와 이름 읽기(`readCustomConnector`, https · 루프백 http 만) · 호스트에서 지은 앱 번호(`customConnectorId`) · 권한 없는 매니페스트(`customConnectorManifest`) |
| `link.ts` | 드라이브의 링크(2026-11-06): 링크 파일의 모양과 읽기(`readLink` · `checkLink`: `{ url, title? }`, http · https 만, 아이디 · 비밀번호 거절) · 형식(`LINK_MEDIA_TYPE`) · 새 파일 이름(`linkFileName`) · 「항상 이 앱으로 열기」의 키(`linkPreferenceKey`: 호스트) · `opens` 의 패턴(`validOpenPattern` · `matchesOpenPattern`: 호스트 맨 앞 `*.` 과 경로의 `*` 만) · 열 수 있는 앱(`linkOpenersFor`: `drive.open` 을 가진 앱의 첫 맞는 줄)과 선택하기(`chooseOpener`) |
| `tool-permission.ts` | 커넥터의 도구 권한(2026-11-08): 조직이 앱의 도구마다 정하는 정책(`ToolPolicy`: 허용 · 승인 필요 · 막기)이 에이전트 정의의 도구 칸이 넘지 못하는 위 한계다. 읽기 · 쓰기 가르기(`toolKind`, `readOnlyHint`) · 정하지 않은 도구는 화면에서도 정책 없이 보이고 지금 동작 그대로다 · 한계와 에이전트 선택의 더 좁은 쪽(`narrowToolPolicy`) · 세션에 싣는 갈래(`gateOfTools`) |
| `connector.ts` | 커넥터 등록부(7c-1): 정준 주소(`connectorKey`) · 주소 프레임 채우기(`fillUrl`, origin 을 벗어나지 못한다) · 스캔 읽기(`scannedTool` · `authOfStatus`) · 도구 검사(`toolIssues`: 제목과 세 힌트) · 도메인 도전(`challengeUrl` · `challengeMatches`) · 커넥터 → 매니페스트(`connectorManifest`, 스킬 없는 앱) · 인증은 `none` · `oauth` 둘이고 연결 방식은 로그인 하나다(`connectMethods`, 등록부가 `none` 이어도 마지막 스캔이 로그인을 읽었으면 로그인, DB 에 남은 옛 `api_key` · `apiKey` 는 `readConnectorAuth` 가 로그인으로 읽는다, 2026-11-18) · 운영 커넥터의 비밀 환경 변수 이름 · 개발자의 등록 읽기 |
| `connection.ts` | 커넥터의 연결(2026-11-06): 같은 커넥터를 여러 계정으로 설치할 때의 연결 이름 읽기(`readConnectionLabel`, 40자) · 앱 이름(「커넥터 이름 · 연결 이름」) · 둘째 연결부터의 앱 번호(`newConnectionId`: `<슬러그>-<무작위 4자>`, 그 조직의 번호와 겹치면 다시 뽑는다) · 커넥터의 연결들(`connectionsOf`) · 턴 앞에 붙일 연결 목록(`connectionNote`) |
| `connector-catalog.ts` | 운영이 미리 넣는 기본 커넥터 카탈로그(`CONNECTOR_CATALOG`, 문서로 확인한 공개 MCP 서버, 로고는 svgl 에서 받은 창의 `/connector-logos/` 경로)와 그 줄을 커넥터로 옮기기(`catalogConnector`) |
| `publisher.ts` | 개발자 프로필(사람 하나에 하나)의 모양과 칸 읽기(`readPublisher`) |
| `bundle.ts` | 앱 패키지(7c-2): Agent Plugins 포터블 형식의 ZIP 을 풀어 둔 글을 읽고 검사(`readBundle`: 서버 하나 · 훅 없음 · 스킬 머리 · 우리 칸 `extensions["os-playground"]`), 묶음 → 매니페스트, 버전의 모양(`AppVersion`) |
| `bundle-review.ts` | 묶음이 정하는 리뷰와 게시의 칸(ChatGPT 의 제출과 같다): `com.openai.review.test_cases` 의 성공 · 실패 케이스 · 데모 영상과 `publication` 의 나라 · 번역 · 릴리스 노트(`readReviewPackage`). 모자란 케이스는 ZIP 을 막지 않고 제출이 막으며, 리뷰 계정(`test_credentials` · `reviewer_instructions`)은 거절한다 |
| `review-account.ts` | 리뷰 계정(ChatGPT 의 Reviewer credentials): 아이디 · 비밀번호(로그인 URL https · 아이디 · 비밀번호, 테넌트 · 순서 2000자는 선택할 수 있다)와 심사용 메일(`OS_REVIEW_EMAIL`)을 초대해 두는 메일 방식(`readReviewAccount`) · 비워 저장한 비밀번호는 앞서 봉인한 것을 잇기(`mergeAccount`) · 빠진 것(`accountMissing`) · 비밀번호 없는 화면용 모양(`accountView`) · 심사자가 읽는 글(`accountText`). 봉인은 커널이 한다 |
| `bundle-logo.ts` | 묶음의 로고: 버전에 담는 모양(`BundleLogo`) · 바이트 검사(`checkLogo`: 머리로 PNG · JPEG · WebP · SVG, 256KB, 안전하지 않은 SVG 거절) · 화면이 그릴 로고의 자리(`AppLogo`: 정적 파일 · 스토어 목록의 버전) |
| `analytics.ts` | 콘솔의 애널리틱스(7d-2): 설치한 조직들의 사용량을 UTC 의 날마다 · 도구마다 · 버전마다 모은다(`appAnalytics`). 조직을 가리는 칸은 받지 않는다 |
| `shared-conversations.ts` | 콘솔의 공유된 세션(7d-3): 세션 거르기(`filterSessions`: 도구 · 실패 · 글)와 요약(`conversationInsights`) |
| `evals.ts` | 콘솔의 평가(7d-4): 케이스와 실행의 모양, 케이스 읽기(`readEvalCase`) · 제출의 테스트 케이스 옮기기(`reviewCases`), 도구로만 하는 판정(`gradeCase`), 요약(`runSummary`)과 지난 실행과 견주기(`compareRuns`) |
| `submission.ts` | 제출 · 심사 · 게시(7c-3 · 7c-4): 리뷰 정보(성공 5 · 실패 3) · 상태 기계(`move`) · 사람이 볼 버전(`needsReviewer`) · 제출의 검사(`submissionChecks`, 도메인 확인 포함) · 스킬 검사 · 1차 검토(`firstReview`, 규칙) · 스토어의 목록(`AppListing`)과 보일 도구(`approveTools`) |

- ⚠ 자격 증명 · 설치한 앱의 모양은 여기서 정하고 Store 포트(`@os-playground/agents` 의 `Store`)가 그 모양을 둔다. 의존은 `agents` → `apps` 한 방향이다.
- ⚠ 화면의 출처 이름은 앱 번호에 없는 하이픈 둘(`app--`)로 기본값을 나눈다. 앱이 적은 출처에서 하이픈 둘이 나오면 버린다
  (`docs/decisions/2026-11-05-화면은-앱마다-다른-하위-도메인의-샌드박스-프록시에-선다.md`).
- ⚠ 파일 칸의 `download_url` 은 늘 서버가 다시 짓는다. 넣은 값에서 믿는 것은 `file_id` 하나다.
- ⚠ OAuth 의 판정은 여기의 순수 함수가 하고, 주소를 호출하고 봉인하는 일은 커널이 한다
  (`docs/decisions/2026-11-05-원격-앱의-OAuth-와-자격-증명-금고와-MCP-2026-07-28.md`).
- ⚠ 앱 이벤트의 data 는 말에 넣지 않는다. 실행한 세션의 말은 그 트리거 줄의 말이고 data 는 파일로 붙는다
  (`docs/decisions/2026-11-05-앱이-배포를-실행하는-길은-MCP-Events-의-웹훅-하나다.md`). 재실행의 메모도 같다.
- ⚠ 커넥터 · 묶음 · 버전 · 제출 · 목록은 조직의 경계를 지나는 전역 객체다. 누가 고칠 수 있는지(`ownsConnector` · `move`)는 여기서 정하고 커널이 호출한다
  (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`).
- ⚠ 묶음은 훅 · 로컬 서버 · API 키 인증 · 프레임 주소를 받지 않는다. 비밀은 묶음에 두지 않는다.
- ⚠ 앱의 자격 증명은 대화가 열린 자리(청중)의 것이다(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
  고용한 에이전트가 채널 · 조직의 자리에서 호출하면 소유자가 앱에 등록한 그 고용한 에이전트의 에이전트 계정이 먼저이고, 등록과 증서에는 이름 · 이메일 · 비밀을 싣지 않는다
  (`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`).
- ⚠ 호출의 힌트(`openai/subject` · `openai/session` · `openai/organization` · `openai/userLocation`)는 판정에 쓰지 않는다. `securitySchemes` 도 선택하기일 뿐이고
  앱 서버가 호출할 때마다 토큰을 확인한다(`docs/decisions/2026-11-06-ChatGPT-확장의-칸은-표준을-먼저-읽고-힌트는-판정에-쓰지-않는다.md`).
- ⚠ 새 API 를 앱에게 열면 `consent.ts` 의 `APP_APIS` 와 그 API 를 허용하는 권한을 먼저 적는다. 표에 없는 API 는 동의 없이 호출할 수 없어야 한다.
