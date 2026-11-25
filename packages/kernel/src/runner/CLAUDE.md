# runner

실물 턴의 실행기입니다(실행 구조 C-1). 서버(`../real.ts`)가 조합한 턴 명세 하나를 받아 Agent SDK 의 `query()` 를 열고, 흐름과 콜백을
연결 하나의 말로 옮깁니다. 왜 이렇게 나눴는지는 `docs/decisions/2026-11-06-에이전트는-자리마다의-샌드박스-안에서-실행되고-서버가-조합하고-지킨다.md` 의
「만들며 더 정한 것」에 있습니다.

| 파일 | 맡는 것 |
|---|---|
| `spec.ts` | 턴 명세(`TurnSpec`, Effect Schema). 작업 폴더 · 모델 입력(글과 base64 그림) · 모델 · 노력 · 권한 방식 · 세션 설정(울트라코드 · 에이전트 정의의 명령 훅 · 자동 메모리 · 묻지 않을 규칙 글 `permissions.allow`) · 덧붙일 시스템 프롬프트 · 도구 허용과 끄기 · 연결로 잇는 MCP 의 이름(`linkedMcp`) · MCP(주소 · 머리) · 플러그인 · 스킬 필터 · 예산 · `resume` · 자리의 드라이브(`SpecDrive`) · 대화 기록 옮겨 적기(`transcripts`) |
| `wire.ts` | 연결의 말(줄마다 JSON). 서버 → 실행기: `start` · `hook.answer` · `permission.answer` · `interrupt` · `stop-task` · `drive.pull` · `drive.saved` · `transcript.saved` · `transcript.loaded` · `mcp`. 실행기 → 서버: `message` · `hook` · `permission`(SDK 가 「항상 허용」으로 제안한 것 `suggestions` 를 함께 싣는다) · `context` · `task.stopped` · `drive.have` · `drive.changed` · `transcript.append` · `transcript.load` · `mcp` · `end` |
| `link-mcp.ts` | 연결로 잇는 MCP 서버(`linkedMcp`, 지금은 `os`)의 실행기 쪽. SDK 의 프로세스 안 서버(`type: "sdk"`)로 세우고 클로드 코드의 JSON-RPC 를 연결의 `mcp` 말로 그대로 옮긴다. 키가 없고 판정하지 않는다 |
| `drive.ts` | 자리의 디스크에 맞춘 드라이브의 디스크 쪽 일(실행 구조 C-3). 턴 앞에 디스크의 버전을 알리고 받은 답대로 받고 삭제한다(`pullDrive`: 서명한 주소면 바로 받는다). 턴 끝에는 해시가 바뀐 파일과 새 파일을 턴 하나의 상한(`batch`)까지 보낸다(`pushDrive`). 맞춘 목록과 잠금 폴더를 두고, 링크와 하드 링크는 따라가지 않는다 |
| `transcript.ts` | 대화 기록 옮겨 적기의 실행기 쪽(SDK 의 `sessionStore`). 쓰기와 읽기를 서버에 묻고, DB 에 없으면 디스크(`~/.claude/projects`)의 기록을 올린 뒤 그것으로 이어 간다. 서버 쪽은 `../transcripts.ts` |
| `execute.ts` | 실행기의 몸통(`executeTurn`). 명세에 드라이브가 있으면 SDK 를 열기 전에 받고 `end` 앞에 올린다. 명세를 SDK 옵션으로 옮기고(`optionsOf`), 훅은 SDK 의 `HOOK_EVENTS` 를 모두(`OBSERVED`) 듣고 서버에 묻는다. 승인은 서버에 묻고 SDK 의 제안을 질문에 실어 보낸다. 넣은 값은 실행기가 들고 있다가 그대로 돌려주고, 서버가 `keepRules` 라고 하면 서버가 승인 카드에 보인 규칙(`rules`)만 그 턴 안에서만 쓰이게(`inTurnOnly`, `session`) 더한다. SDK 의 제안은 돌려주지 않는다. 디스크의 설정은 읽지 않는다(`SETTING_SOURCES` 가 비어 있다). 객관식 질문의 허락에는 서버가 준 사람의 답(`answers`)을 넣은 값에 붙인다. Stop 훅의 답이 재라고 하면 문맥을 재고 결과 뒤에 `context` 로 보낸다 |
| `host.ts` | 「고용한 에이전트 × 자리의 실행기를 띄운다」 포트(`RunnerHost`, 자리마다 기계를 나누는지 `isolatesSeats` · 자리의 규격 `SeatComputer`) · 자리의 이름(`seatKey`) · 실행기에 넘길 환경 선택하기(`runnerEnv`) · 같은 프로세스 어댑터(`inlineHost`, 말을 줄로 옮겼다 다시 읽는다) · 비동기 줄(`messageQueue`) |
| `local.ts` | 로컬 어댑터(`processHost`): 턴마다 `node --import tsx runner/main.ts` 자식 프로세스. 연결을 닫고 5초 안에 나가지 않으면 끝낸다 |
| `select.ts` | 어댑터 선택하기(`runnerHost`. 종류를 정하는 `runnerKind` 는 다른 파일을 호출하지 않는 `kind.ts` 에 두고 `../workspace.ts` 도 읽는다. `KERNEL_RUNNER` 가 없으면 Vercel 은 `sandbox`, 로컬은 `process`. `inline` 은 비상구)와 샌드박스의 배선(꼭 닿을 호스트 `requiredHosts` · 이름의 머리 `sandboxPrefix` · 지역 `sandboxRegion`, 기본 서울 `icn1`, `KERNEL_SANDBOX_REGION`) |
| `sandbox.ts` | 샌드박스 어댑터(C-6, `sandboxHost`): 고용한 에이전트 × 자리마다 지속 샌드박스 하나(`sandboxName`). 처음 여는 자리에 SDK 와 작업 폴더를 깔고, 턴마다 실행기 묶음과 플러그인을 다시 쓰고 환경의 네트워크 정책(규격이 없으면 꼭 닿을 호스트만)을 건 뒤 실행기를 sudo 없는 에이전트 사용자(`os-agent`)의 detached 명령으로 띄워 stdin · stdout 의 줄로 말한다. 실행기 · SDK 는 기본 사용자가 깔아 에이전트가 고치지 못한다. 명세의 경로를 샌드박스의 자리로 바꾸고(`sandboxSpec`) 환경은 턴의 키만 선택한다(`sandboxEnv`). 샌드박스의 포트(`SandboxApi`)는 테스트가 가짜를 넣는다 |
| `sandbox-port.ts` | 샌드박스 어댑터의 디스크 배치(`SANDBOX_PATHS` · `SANDBOX_AGENT`)와 포트(`SandboxApi` · `SandboxMachine`), 명령 하나의 실패를 오류로 바꾸는 `ensured`. 실행기 · 플러그인 · 브라우저가 함께 쓴다 |
| `sandbox-plugins.ts` | 명세의 플러그인 폴더를 기본 사용자의 자리(`.plugins/<해시>`)로 올린다(`ensurePlugins`). 턴마다 삭제하고 다시 쓰며, 32MB 를 넘는 폴더는 싣지 않는다 |
| `sandbox-install.ts` | 자리에 까는 일: 에이전트 사용자와 그 자리(`ensureAgent`) · 실행기 묶음과 SDK(`ensureRunner`) · 작업 폴더(`ensureWork`). 까느라 정책을 넓히는 동안은 설치의 잠금을 쥐고 에이전트 사용자의 프로세스를 멈춘다(`frozenWhileWidened`). 에이전트 사용자로 띄우는 명령은 그 잠금이 풀릴 때까지 기다린다(`vercel-sandbox.ts` 의 `asUser`) |
| `sandbox-browser.ts` | 자리의 브라우저(13b, `sandboxBrowserHost`). 같은 자리의 샌드박스에 agent-browser 를 처음 쓸 때 깔고(그동안만 설치 호스트를 연다), 데몬 · 스트림(127.0.0.1:9223)은 에이전트 사용자(`os-agent`)로, 문지기는 기본 사용자로 띄운 뒤 보기 목록에 키의 해시와 만료를 쓰고 문지기 포트(9224)의 주소를 돌려준다. 넓힌 설치 호스트는 실패해도 `finally` 로 되돌린다. 열 주소가 막히면 그 호스트와 이유(`navigationReason`)를 `failed` 로, 포트 없이 세운 옛 샌드박스는 `unavailable` 로 답하고, 오류의 글은 창에 싣지 않는다 |
| `sandbox-desktop.ts` | 자리의 데스크톱(2026-11-20). 모든 자리에 Xvfb · openbox · D-Bus · AT-SPI 와 agent-desktop(`AGENT_DESKTOP_VERSION`)을 root 로 깔고(`ensureDesktop`, 실행기 묶음과 같은 설치의 잠금 안, Ubuntu 저장소와 npm 만 연다, 깔지 못해도 턴은 실행되고 이유는 서버 기록에만), 턴마다 에이전트 사용자로 띄운다(`startDesktop`, 이미 떠 있으면 두지 않는다). 띄운 턴에만 화면 번호와 D-Bus 주소(`DESKTOP_ENV`)를 실행기의 환경에, 쓰는 법(`DESKTOP_GUIDE`)을 시스템 프롬프트의 맨 뒤에 싣는다(`withDesktop`, 어댑터가 명세의 안내를 고치는 자리는 이것뿐이다). 띄웠는지는 화면의 소켓이 섰는지로 가린다. 기본 앱(편집기 · 파일 관리자 · 계산기 · 터미널 · LibreOffice)과 사람이 보는 x11vnc 둘(에이전트 사용자, `127.0.0.1` 의 누르는 5900 · 보기 전용 5901)도 함께 깔고 띄우며, 표지(`DESKTOP_STAMP`)가 꾸러미 목록을 담아 바뀌면 다시 깐다(2026-11-23) |
| `sandbox-desktop-host.ts` | 자리의 데스크톱 화면 열기(2026-11-23, `sandboxDesktopHost`). 깔린 자리에서만 데스크톱(VNC 포함)을 띄우고 보기 목록에 키의 해시 · 만료 · 조작 여부(`target: "desktop"`)를 적은 뒤 문지기 주소를 돌려준다. 깔지 않는다(아니면 `unavailable`). 브라우저와 같은 줄(`seatTurns`) · 보기 목록 · 문지기(`ensureGate`, 옛 묶음으로 떠 있으면 내려간 것을 확인하고 다시 띄운다)를 쓴다 |
| `browser-gate.ts` | 브라우저 스트림과 데스크톱의 문지기(13b, `runner.mjs browser-gate`). 샌드박스의 9224 에서 첫 메시지의 보기 키를 보기 목록의 해시와 견주고, 맞으면 `Origin: http://127.0.0.1` 로 스트림에 이어 양쪽의 말을 그대로 넘긴다. 첫 메시지가 `target: "desktop"` 이면 그 자리의 키로만 VNC 에 잇는다(`desktop-bridge.ts`, 2026-11-23). 만료(4401) · 입력 없음(4408)에 끊는다. 판정하지 않는다 |
| `desktop-bridge.ts` · `rfb-filter.ts` | 데스크톱 문지기의 다리(2026-11-23). 키를 확인한 WebSocket 을 `127.0.0.1` 의 VNC(TCP)에 잇고, 보기만 하는 키는 보기 전용 VNC 에 잇는다. 클라이언트 → VNC 의 RFB 를 손잡기(`RFB 003.008` · 보안 없음만)부터 메시지 하나씩 나눠 읽어 보기만 하는 키의 키보드 · 마우스 · 클립보드 · 화면 크기 바꾸기를 넘기지 않는다. 모르는 메시지면 닫는다(1008). 유휴 시간은 입력만 되돌린다 |
| `vercel-sandbox.ts` | 샌드박스 포트의 Vercel Sandbox 구현(`vercelSandboxes`). 이미지는 Vercel 의 `universal`(Ubuntu, `SANDBOX_IMAGE`)이고 기본 사용자는 `ubuntu` 다(2026-11-19). 이미지를 바꾸면 `sandbox.ts` 의 `SANDBOX_LAYOUT` 을 올려 새 이름으로 세운다. Vercel 에서는 OIDC, 로컬은 `VERCEL_TOKEN` · `VERCEL_TEAM_ID` · `VERCEL_PROJECT_ID` |
| `bundle.ts` | 샌드박스에 싣는 실행기 묶음(`scripts/build-runner.mjs` 가 짓는 `packages/kernel/dist/runner/`)과 본보기 저장소의 파일 |
| `serve.ts` · `main.ts` | 실행기 프로세스의 입구. 첫 메시지 `start` 로 턴을 열고 끝나면 나간다. stdout 은 연결만 쓴다 |
| `sdk.ts` | 실행기가 쓰는 SDK 의 자리(`SdkQuery`). 테스트는 녹화를 다시 내는 가짜(`../testing/fake-sdk.ts`)를 넣는다 |

## 지킬 것

- ⚠ **실행기는 판정하지 않는다.** DB · 허락의 DB · 사람의 답이 드는 일은 모두 서버가 하고, 실행기는 서버의 답을 SDK 에 그대로 돌려준다.
  실행기가 서버의 모듈(DB · 설정 · 앱)을 호출하지 않아야 샌드박스로 옮길 수 있다. 실행기 쪽 파일(`execute.ts` · `serve.ts` · `main.ts` ·
  `spec.ts` · `wire.ts` · `sdk.ts` · `drive.ts` · `transcript.ts` · `link-mcp.ts` · `browser-gate.ts` · `desktop-bridge.ts` · `rfb-filter.ts`)이 호출하는 커널 파일은 `../context-usage.ts` 하나다. `host.ts` · `local.ts` · `select.ts` · `sandbox.ts` · `sandbox-port.ts` · `sandbox-plugins.ts` · `sandbox-browser.ts` · `sandbox-desktop.ts` · `sandbox-desktop-host.ts` · `vercel-sandbox.ts` · `bundle.ts` 는 서버 쪽 어댑터다. 실행기 쪽 파일을 바꾸면 묶음의 해시가 바뀌어 자리마다 SDK 를 다시 깐다.
- ⚠ **실행기에는 진짜 비밀을 주지 않는다**(C-5). 모델의 키 · 앱 API 의 키 · 금고의 OAuth 토큰은 서버의 대리 창구(`../turn-proxy.ts`)가 붙인다.
  실행기는 턴마다 짧게 사는 대리 키 하나와 창구의 주소만 받는다(모델의 길은 `ANTHROPIC_BASE_URL`, 앱 서버는 명세의 MCP 주소). `runnerEnv` 는 `ANTHROPIC_*` 를
  넘기지 않는다. ⚠ 예외는 환경의 **환경 변수**(사람이 셸에 넣으라고 적은 값, 2026-11-08)다. 샌드박스 어댑터만 받아 실행기의 환경 앞에 더하고(`withSeatEnv`, 실행기의 키가 이긴다) 모델이 읽어도 된다. 자리를 나누지 않는 어댑터에는 서버가 싣지 않는다(다른 턴이 프로세스 환경을 읽는다).
  **네트워크 시크릿**은 실행기에 가지 않고 샌드박스 바깥 프록시가 그 호스트의 요청에 헤더로 붙인다(`vercelPolicy` 의 `transform`). 대리 키는 어댑터가 실행기 프로세스의 환경으로 주고, 명세의 MCP 머리에는 `${…}` 자리만 적는다. ⚠ **`os` 서버는 키를 두지 않는다**
  (2026-11-08). 실행기의 환경은 모델의 셸도 읽으므로 서버 쪽 쓰기를 하는 도구의 키를 거기에 두면 모델이 창구를 직접 호출한다. 연결로 잇는다(`link-mcp.ts`). 명세를 녹화 · 기록에 남겨도 비밀이 없다.
- ⚠ **실행기가 보낸 메시지는 믿지 않는다.** 실행기 안의 모델이 무엇이든 보낼 수 있다고 보고, 서버는 받은 말을 화면의 이벤트와 그 세션 아래의 대화 기록(모양 · 크기를 다시 확인한다, `../transcripts.ts`)으로만 옮긴다.
  권한은 서버가 쥔다. `os` 서버는 연결로 와도 훅으로 알린 호출만 처리하고(`../system-tools/remote.ts`), 훅의 판정이 실패하면 묻는다.
- ⚠ **이벤트의 턴은 나누기 전과 같아야 한다.** `../real-order.test.ts` 가 녹화를 가짜 SDK 로 다시 내 같은 프로세스 · 자식 프로세스 둘 다 잰다.
  말을 더하거나 서버가 받는 차례를 바꾸면 그 테스트부터 실행한다.
- 작업 폴더의 원본(`Seed`)은 서버가 정해 자리의 규격으로 넘긴다. 환경이 저장소를 선택했으면 서버가 받아 펼친 파일이고, 아니면 본보기 저장소다.
  어댑터는 자리의 작업 폴더가 처음 설 때만 펼친다. 깃허브의 토큰은 원본에 싣지 않는다(`../repository-seed.ts`).
- 재생은 실행기를 지나지 않는다(`../replay.ts`). 녹화의 모양 · DB · 이벤트 흐름은 실물 모드에서도 그대로다.
