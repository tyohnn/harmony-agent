# apps

앱의 도메인입니다. 앱은 MCP 서버 하나와 우리가 주는 웹훅 · 읽기 API · MCP Events 구독 · 앱 API(메모리 · 드라이브 · 알림 · 다시 깨우기)로
섭니다(`docs/decisions/2026-11-05-앱은-MCP-서버와-웹훅과-읽기-API-로-선다.md`, 9단계는
`docs/decisions/2026-11-05-앱에게-더-주는-것은-설치할-때-동의받고-부를-때마다-판정한다.md`). 순수 규칙만 두고 `effect` 밖의 런타임 의존을 넣지 않습니다.
앱 서버를 부르고 서명을 확인하는 일은 커널이 합니다.

| 파일 | 맡는 것 |
|---|---|
| `manifest.ts` | 매니페스트의 칸과 읽기, 앱 번호의 규칙(`validAppId`), 앱이 청하는 권한(`conversation.read` · `memory.read` · `memory.write` · `drive.read` · `drive.write` · `notify` · `schedule` · `agent.wake`), 인가 서버에 미리 등록한 클라이언트 번호(`oauth.clientId`), 채널의 신원을 받는지(`identity`) |
| `consent.ts` | 설치할 때의 동의(9단계): 동의의 모양(`AppGrant`), 앱이 가진 권한 = 청한 것 ∩ 동의한 것(`effectivePermissions`, 동의 기록이 없으면 `conversation.read` · `agent.wake` 만), 동의 화면의 줄(`consentItems`)과 권한의 해요체 이름 · 설명, **어느 권한이 어느 API 를 허용하는지(`permissionFor` · `judgeApi`)** |
| `app-api.ts` | 앱 API 의 요청 읽기(메모리 쓰기 · 드라이브 쓰기 · 알림 · 다시 깨우기), 메모리의 앱 폴더(`appMemoryPath`), 다시 깨우기의 모양(`AppWake`)과 그것을 깨우기의 사건으로 옮기기(`appWakeEvent`) |
| `audit.ts` | 앱이 한 일 한 줄(`AppCall`)과 그 결과(허용 · 거절 · 실패) |
| `records.ts` | 개발자 기록: 가명표(`pseudonymTable`)와 글 속 이름 바꾸기(`scrub`), 세션 하나의 기록(`developerSession`), 도구 · API 의 쓰임새(`toolUsage` · `apiUsage`) |
| `tools.ts` | 클로드 코드의 도구 이름(`mcp__<앱>__<도구>`)과 그 앱 |
| `webhooks.ts` | 장부의 사건을 번호와 종류만 실은 앱 웹훅으로 옮긴다 |
| `conversation.ts` | 읽기 API 가 돌려주는 범위. 앱의 권한이 정한다 |
| `widget.ts` · `bridge.ts` | 화면 틀 고르기(MCP Apps · ChatGPT), CSP(창과 화면 출처는 열지 않는 `CspGuard`), 화면의 설명 · 도는 동안의 글, 화면과 호스트 사이 다리의 메시지(파일 · 모달 · 목록 · 진행 · 취소 · `tool-input-partial` · `tool-cancelled` 까지, ChatGPT 의 앱에서 열기 · 화면 안의 이동 · `openExternal` 의 되돌아올 곳). 옛 이름 `openai/visibility: "private"` 도 모델에게 숨긴다 |
| `sandbox.ts` | 화면의 출처(7b-1): 이름 짓기(`ui.domain` · `openai/widgetDomain` 이나 `app--<앱 번호>`) · 출처의 틀 · Host 에서 이름 읽기, `ui.permissions` → `allow`, 테두리, 목록과 읽은 답의 `_meta` 합치기, 프록시에 보내는 리소스 알림 |
| `catalog.ts` | 앱 서버의 목록 여러 쪽(`nextCursor`)과 리소스 틀이 주소에 맞는지 |
| `files.ts` | ChatGPT 의 파일 칸(`openai/fileParams`)을 서버의 파일로 다시 채우는 규칙과, 쓰는 중인 넣은 값을 닫아 읽기(`recoverJson`) |
| `events.ts` | MCP Events 구독(8b): 구독의 모양(`AppSubscription`), `events/list` 읽기, 구독 · 끊기의 매개변수, 콜백이 받은 본문 읽기와 challenge, 사건을 깨우기로 옮기기(`appEventWake`) |
| `oauth-discovery.ts` | OAuth 발견(7b-2): 401 의 Bearer 도전 읽기, 보호 자원 · 인가 서버 메타데이터의 주소 차례와 읽기(`resource` · `issuer` · S256 · https 검사), 정준 자원 주소 |
| `oauth-flow.ts` | OAuth 흐름(7b-2): 등록 고르기(미리 받은 번호 → CIMD → 동적 등록), 범위와 단계 올리기, 인가 주소, 콜백 확인(state → iss → error), 토큰 요청과 답, 갱신 규칙(`freshness`) |
| `credential.ts` | 자격 증명 금고의 한 줄(`AppCredential`: 주인 `holder` · 인가 서버의 사용자 `subject`)과 화면의 연결 상태(`connectionView`), 봉인의 문맥(`sealContext`, 주인마다), 주인의 열쇠(`org` · `team:` · `project:` · `person:`)와 줄을 보는 차례(`holderChain`: 주인 → 조직 공개) |
| `oauth-identity.ts` | 사람의 줄을 맺을 때 `openid` 를 청할지(`withOpenId`)와 토큰 끝점이 준 ID 토큰의 `sub`(`idTokenSubject`, iss · aud · exp 를 견준다) |
| `assertion.ts` | 채널의 신원 증서(RFC 7523 JWT bearer)의 칸(`assertionClaims`: 채널의 신원 · 부른 배포 · 구성원의 `sub` · 맺지 않은 사람의 수)과 구성원의 지문(`audienceMark`), 토큰 끝점에 보낼 본문 |
| `openai-tools.ts` | ChatGPT 의 도구 칸: 도구의 `securitySchemes`(`securitySchemesOf` · `toolAccess`: 열림 · 연결부터 · 단계 올리기) · 오류 결과의 `mcp/www_authenticate`(`resultChallenge`) · 화면 번호(`withWidgetSession`) · 연결한 계정(`profileToolOf` · `readProfile`) · 호출의 힌트(`callHints` · `userLocationOf`, 좌표 없이 시간대와 나라만) |
| `external-link.ts` | 화면이 여는 바깥 링크(`externalLink`): `openai/widgetCSP.redirect_domains` 에 든 곳만 바로 열고 `redirectUrl` 을 붙인다. 그 밖은 사람에게 묻는다 |
| `installation.ts` | 조직이 설치한 앱 한 줄(`AppInstallation`, 장부의 표)과 장부로 옮기기 전의 파일(`{ apps: [...] }`)을 읽는 규칙(`legacyAppsOf`) |

- ⚠ 구독 · 자격 증명 · 설치한 앱의 모양은 여기서 정하고 장부의 포트(`@os-playground/agents` 의 `Store`)가 그 모양을 둔다. 의존은 `agents` → `apps` 한 방향이다.
- ⚠ 화면의 출처 이름은 앱 번호에 없는 하이픈 둘(`app--`)로 기본값을 나눈다. 앱이 적은 출처에서 하이픈 둘이 나오면 버린다
  (`docs/decisions/2026-11-05-화면은-앱마다-다른-하위-도메인의-샌드박스-프록시에-선다.md`).
- ⚠ 파일 칸의 `download_url` 은 늘 서버가 다시 짓는다. 넣은 값에서 믿는 것은 `file_id` 하나다.
- ⚠ OAuth 의 판정은 여기의 순수 함수가 하고, 주소를 부르고 봉인하는 일은 커널이 한다
  (`docs/decisions/2026-11-05-원격-앱의-OAuth-와-자격-증명-금고와-MCP-2026-07-28.md`).
- ⚠ 앱 이벤트의 data 는 말에 넣지 않는다. 깨운 세션의 말은 배포의 초기 메시지이고 data 는 파일로 붙는다
  (`docs/decisions/2026-11-05-앱이-배포를-깨우는-길은-MCP-Events-의-웹훅-하나다.md`). 다시 깨우기의 메모도 같다.
- ⚠ 앱의 자격 증명은 대화가 열린 자리(청중)의 것이다. 증서에는 이름 · 이메일을 싣지 않고 상대가 준 사용자 번호만 싣는다
  (`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
- ⚠ 호출의 힌트(`openai/subject` · `openai/session` · `openai/organization` · `openai/userLocation`)는 판정에 쓰지 않는다. `securitySchemes` 도 고르기일 뿐이고
  앱 서버가 부를 때마다 토큰을 확인한다(`docs/decisions/2026-11-06-ChatGPT-확장의-칸은-표준을-먼저-읽고-힌트는-판정에-쓰지-않는다.md`).
- ⚠ 새 API 를 앱에게 열면 `consent.ts` 의 `APP_APIS` 와 그 API 를 허용하는 권한을 먼저 적는다. 표에 없는 API 는 동의 없이 부를 수 없어야 한다.
