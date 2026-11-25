# 실물에서 본 것

복제본을 실물(Agent SDK · Claude Code 2.1.318)로 실행하며 본 것과, 실물 앱(claude.ai/code)의 화면 사진을 따라 만든 것을 적습니다.
3단계에서 사람이 쓰며 느낀 불편과 함께 이 표를 채우고, 줄마다 근거를 답니다. 근거는 넷입니다.

- **녹화**: `recordings/` 의 실물 녹화에서 확인했습니다. 녹화 파일 이름을 함께 적습니다.
- **화면 사진**: 사람이 보내 준 실물 앱의 화면 사진에서 확인했습니다(2026-11-04).
- **문서**: Agent SDK · Claude Code 문서에 적혀 있습니다.
- **추측**: 아직 확인하지 못했습니다. 녹화나 화면 사진이나 문서로 바꿀 때까지 흉내일 뿐입니다.

## SDK 와 클로드 코드가 하는 일

| 본 것 | 근거 |
|---|---|
| 읽기만 하는 Bash 명령(`ls` · `cat` · `grep` · `git diff`)과 Read 는 묻지 않고, 고치는 명령(`sed -i`)과 Edit 는 `canUseTool` 로 묻는다 | 녹화 `20261104-143902` · `20261104-144920` |
| 승인을 물을 때 `PermissionRequest` 훅이 `canUseTool` 보다 먼저 호출되고, 빈 답이면 승인은 그대로 `canUseTool` 로 간다 | 녹화 `20261104-144920` |
| `resume` 으로 이어 간 턴은 같은 SDK 세션 번호로 열리고, 에이전트는 지난 턴에 한 일을 기억한다 | 녹화 `20261104-144920` |
| 이어 간 턴의 `total_cost_usd` 는 그 턴이 아니라 세션 전체의 누적이다. 둘째 턴이 첫 턴보다 짧은데 비용은 더 크다 | 추측(녹화 `20261104-144920` 의 수치) |
| AI Gateway 를 지나면 메시지 번호가 `msg_` 가 아니라 `gen_` 으로 시작한다 | 녹화 `20261104-143902` |
| AI Gateway 를 지나면 assistant 메시지의 `usage` 가 0 으로 온다. 그래서 문맥 크기는 흐름의 `message_start` 에서 잰다 | 0 은 녹화 `20261104-143902`, `message_start` 의 값은 추측 |
| 작업 폴더가 다른 저장소 안에 있으면 그 저장소의 CLAUDE.md 를 읽고(`InstructionsLoaded`), git 의 뿌리를 그 저장소로 본다 | 녹화(삭제한 첫 녹화, 2026-11-04). `packages/kernel/src/workspace.ts` 의 이유 |
| `permissionMode` 를 비우면 `auto` 로 시작해 사람에게 묻지 않는다 | 문서(`Options.permissionMode`) |
| 「항상 허용」으로 `suggestions` 를 `updatedPermissions` 로 돌려주면 SDK 는 그 규칙(`Bash(node src/index.js)`)을 작업 폴더의 `.claude/settings.local.json` 에 적는다. 다음 턴이 그 파일을 읽어야(`settingSources` 의 `local`) 다시 묻지 않는다. 2026-11-11 부터는 그 파일에 적지 않고 읽지도 않는다(아래 「DB 에 둔 「항상 허용」」) | 녹화 `20261105-002404` |
| `query.interrupt()` 뒤에 SDK 는 실행되는 도구에 거절 결과(「The user doesn't want to proceed with this tool use…」)를 주고, `[Request interrupted by user]` 라는 user 메시지를 보낸 뒤, `error_during_execution` 결과(`[ede_diagnostic] …`)로 끝낸다. 이어 말하면 멈춘 명령을 기억한다 | 녹화 `20261105-002531` |
| 이 버전의 클로드 코드는 앞에서 실행되는 `sleep 30 && …` 을 실행하지 않고 막는다(「Blocked: sleep 30 followed by … use Monitor」) | 실물에서 본 것(녹화는 삭제했다) |
| 그림은 흐름 입력(`SDKUserMessage`)의 `image` 블록으로 보내고, 모델은 도구 없이 바로 읽는다(「파란색 원 옆에 숫자 37」) | 녹화 `20261105-002551` |
| 살아 있는 백그라운드 작업은 `background_tasks_changed` 가 목록 전체를 보내고(`task_type: local_bash`), 따로 `task_started` 가 온다 | 녹화 `20261105-002634` |
| 백그라운드 작업이 남으면 SDK 는 결과(`result`)를 낸 뒤에도 흐름을 닫지 않는다. 작업이 끝나면 `task_updated`(완료) → `task_notification` → 빈 `background_tasks_changed` 가 오고, 새 `init` 으로 다시 깨어 답한 뒤 둘째 결과를 낸다. 둘째 결과의 비용은 같은 흐름의 누계다 | 녹화 `20261105-002634` |
| 「자동」은 묻지 않고 Bash 와 Edit 를 실행한다. 같은 고침이 Haiku 5.5 · 낮음은 $0.002, Opus 5.5 · 중간은 $0.050 이다. 자동의 판정에는 `claude-haiku-5-5` 가 따로 불려 비용(`modelUsage`)에 함께 잡힌다 | 녹화 `20261105-002601` · `20261105-002619` · `20261105-002531` |
| 생각하는 동안 `system` · `thinking_tokens` 메시지가 여러 번 온다 | 녹화 `20261105-002601` |
| `query.getContextUsage()` 는 `/context` 의 표를 준다. 항목의 색은 hex 가 아니라 클로드 코드 테마의 키(`promptBorder` · `inactive` · `purple_FOR_SUBAGENTS_ONLY` 등)이고, 창은 `rawMaxTokens`(Opus · Haiku 5.5 모두 1M)다. `detail: 'summary'` 는 Messages 줄을 빼고 다르게 어림한다 | 실물 호출 둘(Haiku) · `packages/kernel/src/context-usage.fixture.json` |
| 결과(`result`) 바로 뒤에 `getContextUsage()` 를 호출하면 흐름이 닫혀 「Query closed before response received」로 실패할 수 있다. Stop 훅 안에서 호출하면 클로드 코드가 훅을 기다리고 있어 확실히 답한다(약 0.4초) | 실물 호출 |
| 클로드 코드에는 제 자동 메모리가 있다. 폴더마다 `projects/<폴더>/memory/` 에 색인 `MEMORY.md` 와 frontmatter(`name` · `description` · `metadata.type`)를 단 파일을 두고, 세션을 열 때 `MEMORY.md` 를 읽는다. 자리는 `autoMemoryDirectory` 로 바꿀 수 있다 | 녹화 `20261105-003021` · `20261105-003036` · SDK 의 설정 칸 |
| 배포의 메모리를 그 자리로 넘기면, 같은 배포의 다음 세션은 폴더를 뒤지지 않고 기억한 파일을 바로 열고, 같은 정의의 다른 배포는 비어 있다고 답한다 | 녹화 `20261105-003021` · `20261105-003036` · `20261105-003045` |
| 지금 클로드 코드는 작업 목록을 `TaskCreate` · `TaskUpdate` 로 고친다. 번호는 세션 안에서 1 부터 차례로 붙고, 답은 `Task #1 created successfully: <제목>` · `Updated task #1 status` 다. `TaskList` 는 `#1 [pending] <제목>` 줄을, `TaskGet` 은 `Task #1: <제목>` · `Status:` · `Description:` 줄을 준다. 다만 「작업 목록을 세워서 차례로 해 줘」라고 해도 모델이 그 도구를 쓰지 않고 글로 목록을 적기도 한다 | 테이프 `recordings/task-tools`(2026-11-12, 도구의 답은 그 세션의 사건) · 녹화 `20261105-002634`(쓰지 않았다) |
| MCP 도구의 결과를 실은 SDK 메시지(`type: user`)의 `tool_use_result` 에 MCP 의 `structuredContent` 와 `_meta` 가 남는다. PostToolUse 훅의 `tool_response` 와 `tool_result` 블록에는 글만 있다 | 녹화 `20261105-013642` · `20261105-024210` |
| 도구가 `structuredContent` 를 주면 클로드 코드는 도구가 낸 글 블록 대신 `structuredContent` 의 JSON 글 하나를 모델에 넘긴다. 본보기 앱이 낸 「카드를 만들었어요」 글은 모델에 가지 않았다 | 녹화 `20261105-013642` · `20261105-024210` |
| 클로드 코드는 `_meta.ui.visibility` 가 `["app"]` 인 도구를 모델의 도구 목록에 넣지 않는다. 본보기 앱의 `read_conversation` 이 `init` 의 `tools` 에 없다 | 녹화 `20261105-013642` · `20261105-024210` |
| 「자동」에서 `allowedTools` 에 없는 앱 도구(`add_card`)는 자동의 판정(`reason_type: classifier`)으로, `allowedTools` 에 넣은 도구(`list_cards`)는 규칙(`rule`)으로 허용된다. 이유는 도구 결과 메시지의 `tool_result_meta` 에 온다 | 녹화 `20261105-024210` |
| `alwaysLoad` 를 켠 MCP 서버의 도구는 도구 검색 뒤로 미뤄지지 않고 첫 턴에 바로 호출된다 | 녹화 `20261105-013642` · `20261105-024210` |
| 모델 입력 앞에 붙인 `<app-context>` 프레임은 UserPromptSubmit 훅의 `prompt` 에 그대로 보이고, 모델은 그 글을 읽고 답한다(앱 서버에서는 카드를 끝내지 않았으므로 「아직 미완료」라고 짚었다) | 녹화 `20261105-024210` |
| `createSdkMcpServer` 는 `{ type: "sdk", name, instance }` 를 돌려주고, 그것을 `query()` 의 `mcpServers` 에 넣으면 HTTP 없이 커널 프로세스 안에서 붙는다. `init` 의 `mcp_servers` 에 `{ name: "os", status: "connected", source: "sdk" }` 로 서고, 도구는 `mcp__os__<도구>` 로 보인다 | 녹화 `20261105-042952`. 2026-11-06 에 프로세스 안 서버를 걷고 HTTP 창구로 옮겼다(git 기록) |
| `tool()` 은 입력 모양을 zod 의 칸 모양(v3 · v4 모두)으로 받는다. SDK 는 zod 와 JSON Schema 변환기를 제 안에 묶어 두어 실행할 때 zod 를 호출하지 않고, 타입만 `zod/v4` · `zod/v3` 를 호출한다. 저장소에 깔린 zod 3.25.76 이 그 두 길을 모두 내므로, SDK 가 적은 짝 의존(`zod@^4`)과 버전이 달라도 실행된다(`legacy-peer-deps`) | 문서(SDK 의 `sdk.d.ts` · `package.json`) · `packages/kernel/src/system-tools/sdk.test.ts`(2026-11-06 에 프로세스 안 서버와 함께 걷었다. git 기록에 있다) |
| 프로세스 안 서버의 도구 목록에서 `inputSchema` 는 zod 에서 옮긴 draft-07 이다. `alwaysLoad` 를 켜면 도구마다 `_meta["anthropic/alwaysLoad"]` 가 붙고, `execution.taskSupport` 는 `forbidden` 이다. 선택 칸의 설명은 zod 에서 `optional()` 을 씌운 뒤에 붙여야 목록에 남는다 | `packages/kernel/src/system-tools/sdk.test.ts`(걷었다, git 기록). 지금은 HTTP 창구가 Effect Schema 의 JSON Schema 를 그대로 싣는다(`system-tools/mcp.test.ts`) |
| SDK 의 서버는 처리기를 호출하기 전에 zod 로 입력을 확인한다. 맞지 않으면 처리기를 호출하지 않고 영어 오류(`MCP error -32602: Input validation error …`)를 `isError` 로 돌려준다. 입력 모양을 JSON Schema 로 옮기지 못한 도구는 경고 하나만 내고 목록에서 빠진다 | 실물 호출(프로세스 안 MCP 클라이언트) · 문서(`createSdkMcpServer`). 2026-11-06 에 프로세스 안 서버를 걷고 HTTP 창구로 옮겼다(git 기록) |
| `allowedTools` 에 이름 그대로 넣은 도구는 `canUseTool` 을 거치지 않고 허용되고, SDK 가 그 이름들을 `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED` 경고로 알린다. 허용의 이유는 `tool_result_meta` 에 규칙(`rule`)으로, 사람이 허락한 호출은 `user_temporary` 로 온다. sdk 서버에는 서버 설정의 도구별 정책 가운데 `always_allow` 가 듣지 않는다 | 녹화 `20261105-042952` · 문서(`McpSdkServerConfig.tools`). 2026-11-06 에 프로세스 안 서버를 걷고 HTTP 창구로 옮겼다(git 기록) |
| 프로세스 안 서버의 도구도 앱 서버처럼 도구 결과 메시지의 `tool_use_result` 에 `structuredContent` 가 남는다 | 녹화 `20261105-042952`. 2026-11-06 에 프로세스 안 서버를 걷고 HTTP 창구로 옮겼다(git 기록) |
| 클로드 코드는 MCP 도구를 호출할 때마다 `tools/call` 의 `_meta["claudecode/toolUseId"]` 에 그 도구 호출의 번호를 싣는다. `os` 창구는 이 번호로 훅이 알린 호출을 찾는다 | 실물 호출(2026-11-06, SDK 0.3.318 에 묶인 CLI · 도구 호출 하나를 내는 가짜 모델 주소 · 요청을 적는 시험 MCP 서버. `{"claudecode/toolUseId":"toolu_probe1","progressToken":2}` 가 왔다) |
| SDK 는 `type: "sdk"` 서버의 `instance.connect(전송)` 만 호출한다. `connect` 만 바꾼 `McpServer` 를 넘기면 클로드 코드의 MCP 말(`initialize` · `tools/list` · `tools/call`)이 그 전송으로 오고, 답을 `send` 로 돌려주면 도구가 실행된다. `tools/call` 의 `_meta["claudecode/toolUseId"]` 도 HTTP 서버와 같이 실린다. `os` 서버를 실행기의 연결로 잇는 근거다 | 실물 호출(2026-11-08, SDK 0.3.318, 가짜 모델 서버로 토큰 없이). `sdk.mjs` 의 `connectSdkMcpServer` |
| 클로드 코드는 `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` 을 읽는다. 켜면 Bash · 훅 같은 하위 프로세스의 환경에서 `ANTHROPIC_AUTH_TOKEN` 등과 키처럼 생긴 이름을 빼고, bubblewrap 이 없으면 시작하지 않는다 | 추측(CLI 바이너리의 문자열을 읽었다. 켜서 돌려 보지는 않았다) |
| 클로드 코드는 `--mcp-config` 로 받은 HTTP 서버의 머리에 적은 `${이름}` 을 자기 환경의 값으로 채워 보낸다. 그래서 키를 인자(프로세스 목록) 대신 환경에 둘 수 있다 | 실물 호출(2026-11-06, SDK 0.3.318 에 묶인 CLI · 머리를 적는 시험 서버 · 닿지 않는 모델 주소) |
| `alwaysLoad` 를 끄면 MCP 서버의 도구는 도구 검색 뒤로 미뤄진다. 이 도구들은 프롬프트 앞머리(시스템 · 도구)에 들지 않고, `init` 의 `tools` 에는 그대로 서며, 모델이 `ToolSearch` 로 찾아 호출한다. 계정이 둘인 것처럼 같은 도구 열 개를 단 서버 둘(`github-acme` · `github-beta`)을 두고 「beta 로 이슈 만들어 줘」라고 하자 `ToolSearch` 한 번 뒤에 `mcp__github-beta__create_issue` 를 호출했다 | 실물 호출(Sonnet 5.5, `scripts/probe-tool-search-cache.mjs`) · 문서(`McpHttpServerConfig.alwaysLoad`) |
| **턴 사이에 미룬 서버를 더해도 캐시한 앞머리는 그대로다.** 커널처럼 턴마다 `query()` 를 새로 열어 `resume` 으로 이을 때, 둘째 턴에 서버를 더한 쪽과 그대로 둔 쪽 모두 앞머리 12,881 토큰을 캐시에서 읽었다. 새로 쓴 토큰은 3,670 과 3,472 로, 더한 서버 때문에 늘어난 것은 약 200 토큰(새 도구 이름을 알리는 몫)이다. 셋째 턴은 16,316 을 읽었다 | 실물 호출(같은 스크립트, `deferred` · `deferred-same`) |
| `alwaysLoad` 를 켜면 도구 정의가 앞머리에 들어간다(도구 열 개에 약 2,400 토큰, 앞머리 12,881 → 15,305). 둘째 턴에 서버를 더하면 새로 쓰는 토큰이 3,321 에서 5,916 으로 늘고, 셋째 턴에도 2,689 를 다시 쓴다. 더한 서버가 뒤에 붙어 앞머리 전체가 깨지지는 않았지만, 서버를 빼거나 순서가 바뀌면 깨진다고 추측한다 | 실물 호출(같은 스크립트, `always` · `always-same`) · 빼거나 바꾸는 쪽은 추측 |
| 턴마다 `query()` 를 새로 열면, 아무것도 바꾸지 않아도 첫 턴 뒤 둘째 턴은 앞머리만 캐시에서 읽고 첫 턴의 대화 몫(약 3,400 토큰)을 다시 쓴다. 셋째 턴부터는 앞 턴을 거의 모두 읽는다 | 실물 호출(같은 스크립트, `-same` 둘) |

## 화면 사진에서 따른 것

| 자리 | 따른 것 | 근거 |
|---|---|---|
| 사이드바 | 새로 만들기 · 검색 · 프로젝트(베타) · 예약됨 · 사용자 지정 · 고정됨 · 최근 항목. 아티팩트는 뺐다(사람의 요청) | 화면 사진 |
| 머리의 「…」 메뉴 | 백그라운드 작업(살아 있는 수) · 계획. 켜 둔 사이드 패널에 ✓ 가 선다. 실물의 아티팩트는 뺐다 | 화면 사진 |
| 계획 사이드 패널 | 머리 「계획」과 크게 보기 · 닫기, 머리말 「작업」, 끝난 작업은 ✓ 와 줄 긋기, 진행 중은 점선 원, 할 일은 빈 원 | 화면 사진(11-05) |
| 백그라운드 작업 사이드 패널 | 머리의 휴지통 · 크게 보기 · 닫기, 「완료 N」 묶음, 줄마다 ▸ · 설명 · 걸린 시간(「1분 27초」). 앞에서 실행된 셸 명령도 줄이 된다 | 화면 사진(11-05) |
| 백그라운드 작업 사이드 패널 | 「실행 중 N」 묶음, 실패 · 멈춤 표시, 줄을 펼치면 명령과 출력 | 추측 |
| 대화의 작업 카드 | 실행되는 턴의 맨 아래 「마지막 메시지 이전의 플랜」, 끝낸 작업(채운 체크)과 진행 중인 작업(점선 원) | 화면 사진(11-05). 무엇을 선택하는지(마지막에 끝낸 것 하나 + 진행 중, 진행 중이 없으면 다음 할 일)는 추측 |
| 실행되는 중 표시 | 주황 점 셋, 생각할 때 「32분 48초 · 19.5k 토큰 · 생각 중」, 도구가 실행될 때 「<도구 설명> 32분 23초 ▸」, 설명 없는 명령은 「실행 중 명령어」 | 화면 사진(11-05). ▸ 가 무엇을 펼치는지는 모른다 |
| 대기열 | 줄 선 말의 말풍선 아래 오른쪽에 작은 「지금 보내기」. 대기열은 실행되는 줄 아래에 선다 | 화면 사진(11-05) · 자리는 추측 |
| 백그라운드 사이드 패널의 하위 에이전트 | 하위 에이전트는 한 줄(설명 › · 걸린 시간 · ■)이고, 그 아래 「작업 N개 · M개 실패」 아코디언에 실행되는 작업(■)과 실패, 끝난 것은 「종료됨 N개」로 접힌다. 줄을 누르면 사이드 패널 안에 「‹ 설명」 페이지가 한 겹 들어가 그 에이전트의 대화(종류별 요약 · 중간 글 · 실행되는 표시)를 보인다 | 화면 사진(11-05) |
| 대화의 백그라운드 칩 | 「백그라운드 명령어 1개 완료, 2개 실행 중 ›」. 누르면 백그라운드 사이드 패널이 열린다 | 화면 사진(11-05) · 무엇을 세는지는 추측 |
| 접힌 도구 묶음 | 「생성됨 파일 8개, 실행됨 명령 11개, 3개 실패 +1230 −0 ▸」처럼 종류별로 세고, 더하고 뺀 줄 수를 초록 · 빨강으로 단다 | 화면 사진(11-05). 종류가 하나일 때 괄호에 넣는 실패(「(1개 실패)」), 파일 이름을 보이는 때, 검색 · 하위 에이전트 · 그 밖의 도구의 말은 추측 |
| 검색 창 | 검색칸과 ×, 유형 탭, 「최근 항목」 다섯, 「작업」, 키 안내(닫기 Esc · 유형 변경 ← → · 필터 / · 작업 ⌥↵ · 작성 Tab) | 화면 사진 |
| 검색 창 | 키마다 하는 일(← → 는 검색칸이 비었을 때, / 는 유형 탭으로, Tab 은 적던 글로 새 세션) | 추측 |
| 입력칸의 안내 | 쉴 때 · 실행되는 동안 · 실행되는 동안 첨부나 발췌를 붙였을 때의 세 가지 문구 | 화면 사진 |
| 모델 메뉴 | 모델 넷, 노력 다섯과 그 설명, 최대의 「3.5× 이상 사용량」, Ultracode, 더 많은 모델 | 화면 사진 |
| 권한 방식 | 단추의 「자동」 | 화면 사진 |
| 권한 방식 | 메뉴 안의 나머지 이름(승인 요청 · 편집 자동 수락 · 계획 · 모든 권한 허용)과 설명 | 추측 |
| 「+」 메뉴 | 파일 또는 사진 추가(⌘U) · 슬래시 명령어 · 커넥터 ▸ | 화면 사진. 커넥터의 하위 메뉴는 추측. 복제본은 「슬래시 명령어」 줄을 사람의 결정으로 걷었다(2026-11-09). 「/」 를 적으면 뜨던 슬래시 명령 목록도 걷었다 |
| 대화 | 「1분 25초 · 생각 중」 · 말풍선 위의 첨부 그림과 「발췌」 카드 · 바뀐 파일 카드의 +/− 와 「모두 보기」 | 화면 사진 |
| 제목 메뉴 | 다음에서 열기 · 이름 변경(R) · 링크 복사(C) · 트랜스크립트 보기 · 클라우드 환경 편집 · 보관(A) · 삭제(D) | 화면 사진 |
| 세션 레일 | 다른 사이드 패널이 하나도 열려 있지 않을 때 오른쪽에 서고, 사이드 패널을 열면 그 자리를 사이드 패널들이 위아래로 나눠 쓴다. 머리의 첫 단추(세션 정보)가 눌린 모양이 된다 | 화면 사진(11-05) · 사람의 설명 |
| 세션 레일 | 환경(환경 이름과 설정 · 저장소 · 브랜치), 컨텍스트(「26% 사용됨 · 261.9k / 1M」, 항목별 막대와 표, 창 밖 도구는 「—」, MCP 도구 · 메모리 파일 · 커스텀 에이전트의 수, 「마지막 업데이트」), 커넥터(접힘 · 「N개 연결됨」), 결과물(파일과 「더 보기」) | 화면 사진(11-05) |
| 사이드 패널 | 파일(빈 화면 문구 · 파일 필터링) | 화면 사진 |
| 사이드 패널 | 머리의 아이콘 셋의 턴(세션 정보 · 변경 사항 · 파일)과 그 뒤의 「…」 · 공유 | 화면 사진 |
| 프로젝트 | 코디네이터의 보고 모양(상태 표시 · 스레드 이름 · 한 줄), 「새로운」 줄, 스레드 칸(아티팩트 · 고정됨 · N · 내 답변 대기 중 · N) | 화면 사진 |
| 프로젝트 | 보고의 문구(「…가 승인을 기다려요. 스레드에서 「허용」이 보이면 눌러 주세요.」 등) | 추측 |

## Console 의 에이전트 화면에서 따른 것

| 자리 | 따른 것 | 근거 |
|---|---|---|
| 만들기 | 「무엇을 만들고 싶으신가요?」, 설명 칸, 템플릿 카드, 「빈 에이전트에서 시작하세요」 | 화면 사진 |
| 상세 머리 | 이름 · 설명 · 에이전트 번호 · 마지막 업데이트 · 만든 사람, 「세션 시작」 · 「…」, 탭(구성 · 세션 · 배포 · 관찰 가능성) | 화면 사진 |
| 구성 | 「버전: N 최신」, 「렌더링됨 · 원본」, 왼쪽 제목과 설명 · 오른쪽 칸의 단락(일반 · 도구 · Skills · 멀티에이전트) | 화면 사진 |
| 도구 | 기본 제공 도구 카드(`agent_toolset_20260401`, 도구 여덟마다 자동 · 늘 허용 · 늘 묻기 · 끄기, 「사용자 지정」 모두 바꾸기), MCP 서버 카드(주소 · 연결 · 제거하기 · 도구 권한), 「MCP 서버 추가」 · 「커스텀 도구 추가」 | 화면 사진 · 문서(칸의 모양) |
| 멀티에이전트 | Workflows · Subagents · 어드바이저 체크(`multiagent_20261001`) | 화면 사진 · 문서 |
| 배포 만들기 | 일반(이름 · 에이전트와 버전 · 환경 · 초기 메시지 · 예산), 트리거(수동 · 일정), 리소스, 「취소 · 배포 만들기」 | 화면 사진 · 문서(배포의 칸) |
| 에이전트 목록 · 세션 탭 · 관찰 가능성 탭 | 표와 빈 화면 | 추측(사진이 없다) |

공식 문서(platform.claude.com/docs 의 Managed Agents 쪽)에는 Console 의 화면 사진이 없어서, 칸의 모양만 문서에서 가져왔습니다.

## 복제본이 실물과 다른 것

| 다른 것 | 지금 · 다음 |
|---|---|
| 턴이 실행되는 동안 ↵ 로 보낸 메시지를 실행하는 턴에 끼워 넣지 못한다. 실물은 ↵ 로 끼워 넣고 ⌘↵ 로 대기열에 넣는다(입력칸의 안내 문구) | 이 창은 둘 다 대기열에 넣고, 「지금 보내기」는 실행되는 턴을 멈춘 뒤 그 말을 보낸다. 세션마다 흐름 입력 하나를 열어 두는 구조로 바꾸면 끼워 넣을 수 있다 |
| 권한 방식의 기본이 「자동」이라 실물 세션은 승인을 묻지 않는다 | 실물과 같게 두었다. 승인 카드를 보려면 「승인 요청」을 선택한다. 11-04 녹화와 「항상 허용」 녹화는 「승인 요청」, 나머지 11-05 녹화는 「자동」으로 떴다 |
| 코디네이터가 규칙으로 실행된다. 말 하나가 스레드 하나가 되고, 보고는 상태가 바뀔 때마다 정해진 문구로 선다 | 모델 코디네이터는 실물 키로 녹화를 뜬 뒤에 들인다 |
| 마지막 턴의 비용과 턴, 선택한 모델의 창은 실물 화면에 없다 | 세션 레일의 컨텍스트 아래에 작게 둔다 |
| 실행되는 줄의 토큰은 어림이다. 턴 중의 출력 토큰이 이벤트에 없어 모델이 쓴 글과 도구 입력을 네 글자에 한 토큰으로 센다. 생각한 글은 오지 않아 실물보다 작게 나온다 | 커널이 흐름의 `message_delta` 사용량을 이벤트로 내면 정확해진다 |
| 세션 레일의 폭을 끌어서 바꿀 수 있다. 사이드 패널과 같은 자리를 써서 레일과 사이드 패널을 오가도 대화와 입력칸이 다시 서지 않게 했다. 사이드 패널이 열린 채 「세션 정보」를 누르면 사이드 패널을 닫고 레일을 보인다 | 실물이 어떤지 모른다 |
| 크게 보기 단추가 오른쪽 위 화살표다(아이콘 묶음에 넓히기 모양이 없다). 레일의 주황 · 청록은 차트 색 둘을 섞었다 | 아이콘 묶음을 다시 받을 때 |
| 컨텍스트 표와 대화의 작업 카드, 줄 그은 작업은 e2e 가 재지 않는다. `TaskCreate` 를 담은 테이프(`background-task` · `task-tools`)는 있지만 작업 카드의 단언은 아직 없다 | 작업 카드를 손볼 때 `task-tools` 테이프로 잰다 |
| 하위 에이전트의 마지막 보고는 `SubagentHandback` 도구의 입력으로 온다(이 녹화의 Haiku 하위 에이전트는 글을 쓰지 않았다). 페이지는 그 호출을 빼고 보고를 그 에이전트의 마지막 메시지로 그린다 | 하위 에이전트가 글을 쓰는 녹화를 뜬 뒤 다시 본다 |
| 칩은 마지막 사람의 메시지 뒤에 백그라운드로 띄운 셸 작업만 센다. 앞에서 실행된 명령과 하위 에이전트는 세지 않고, 칩은 지금 턴의 맨 아래에 서서 다음 메시지를 보내면 사라진다 | 실물의 규칙을 모른다 |
| 앞에서 실행된 셸 명령 줄에는 ■ 가 없다. 그 명령은 SDK 의 작업이 아니라 멈출 수 없다(`stopTask` 가 false). 멈추기가 실패해도 화면에 알리지 않는다 | 실물이 앞에서 실행되는 명령을 어떻게 멈추는지 사진으로 확인한 뒤 |
| 실패한 줄은 걸린 시간 대신 「실패」만 보이고, 하위 에이전트 줄에 에이전트의 종류(Explore 등)를 보이지 않는다. 요약 안의 「N개 실패」는 빨갛지 않다 | 화면 사진과 견줘 다시 맞춘다 |
| 공유는 링크 복사뿐이고, 아티팩트 · 예약됨 · 사용자 지정은 빈 화면이다. 환경은 로컬(sample-todo · main)로 고정되어 있다 | 화면 사진을 받은 뒤 |
| 받아쓰기는 브라우저의 음성 인식(Web Speech API)이다 | 실물이 무엇을 쓰는지 모른다 |
| 「설명으로 만들기」는 설명을 이름 · 설명 · 프롬프트로 옮길 뿐이다. Console 은 모델이 초안을 짓는다 | 실물 키가 생기면 모델이 초안을 짓게 한다 |
| 원격 앱의 「연결하기」(OAuth)는 앱 목록과 띄우지 못한 앱 화면에 선다. 세션 레일의 커넥터는 SDK 가 알린 상태만 보이고 도구 수를 세지 않는다 | 실물의 커넥터 화면 사진을 받은 뒤(아래 「7b-2」) |
| 앱 화면은 앱마다 다른 하위 도메인(`<이름>.sandbox.localhost`)의 샌드박스 프록시 안에 선다. Claude 는 `{hash}.claudemcpcontent.com`, ChatGPT 는 `web-sandbox.oaiusercontent.com` 이나 `ui.domain` 에서 지은 출처를 쓴다 | 7b-1 에서 지었다(아래 「7b-1」). 다른 브라우저가 `*.localhost` 를 푸는지는 재지 않았다 |
| `window.openai.callTool` 의 답 모양이 OpenAI 문서에 없다. CallToolResult(`content` · `structuredContent` · `_meta`)에 글 블록을 이은 `result` 를 더해 돌려준다 | 추측. ChatGPT 에서 화면을 띄워 본 뒤 맞춘다 |
| 앱 화면을 둘러싼 창의 글(「여기로 실행하기」 · 「크게 보는 중이에요」 · 「작은 창」)과, 크게 보기가 대화 칸만 덮고 입력칸은 남는 자리는 추측이다 | Claude 앱의 화면 사진을 받은 뒤 |
| 대화 · 사이드 패널 · 크게 보기 · 작은 창 사이를 옮겨도 iframe 이 다시 뜨지 않는다(2026-11-11, 아래 「대화 안 화면을 층에 세우기」). 새 이벤트, 화면 상태 저장에도 다시 뜨지 않는다 | 실물이 옮길 때 다시 띄우는지 모른다 |
| 화면을 내릴 때 `ui/resource-teardown` 을 보내지만 답을 기다리지 않는다. React 가 요소를 삭제하는 일을 늦출 수 없다 | 남은 일. 내릴 iframe 을 잠시 다른 층에 맡겨 두는 길이 있다 |
| 앱 도구가 실행되는 동안과 끝난 뒤의 줄은 도구 설명의 `openai/toolInvocation/invoking` · `invoked` 글이다. Claude 앱이 이 글을 쓰는지는 모른다 | ChatGPT 의 문서를 따랐다. Claude 앱의 화면 사진을 받은 뒤 |
| 모달(`requestModal`)은 대화 상자이고 제목은 앱의 이름이다. 파일 선택하기(`selectFiles`)는 이 대화의 첨부에서 선택한다 | 추측. ChatGPT 의 화면 사진이 없다 |
| 읽기 API 는 그 앱의 도구가 호출된 턴만 돌려준다. 그 앱의 화면이 보낸 메시지로 연 턴이라도 앱의 도구를 호출하지 않았으면 빠진다 | 사람의 메시지에 「화면이 보냈다」는 표시를 더할지 정한 뒤 |
| 스킬 · 멀티에이전트 · 커스텀 도구는 정의에만 적고 클로드 코드 실행에는 넘기지 않는다 | 실물 녹화로 SDK 의 `skills` · `agents` · SDK MCP 도구를 확인한 뒤 |
| 배포의 일정은 서버 안의 30초 시계가 실행하고, 예약 시각에 흔들림(jitter)을 두지 않는다. Managed Agents 는 간격의 15%(5초~9분)만큼 흔든다 | 배포할 때 Vercel Cron 이나 Workflow 로 바꾼다 |
| 접힌 도구 묶음의 머리는 블록(`packages/blocks`, tyohnn 원본)의 것이 아니라 창이 같은 모양으로 그린다. 블록의 `labels.count` 가 글 하나만 받아 줄 수를 넣을 자리가 없다. 「작업 완료됨 N회」는 아직 세지 않는다 | 도구 호출 블록(`packages/blocks`, tyohnn 원본)을 다시 받거나 창에서 요약을 지을 때 |
| 검색 창의 「작업」이 새 세션 · 새 프로젝트다. 실물은 새 채팅 · 새 작업 · 새 문서 · 새 프레젠테이션이다 | 이 창에 그것들이 생길 때 |
| 실물 사이드바(다른 계정의 사진)에는 온콜 · 더 보기가 있고 프로젝트가 위에 없다 | 계정마다 다른지 확인한 뒤 |
| 턴마다 SDK 를 새로 열어서, 백그라운드 작업이 남은 동안 턴이 끝나지 않는다. 그 사이에 보낸 메시지는 대기열에 섰다가 작업이 끝나고 모델이 다시 답한 뒤에 나간다. 실물은 그 사이에도 말을 받는다 | 세션마다 흐름 입력 하나를 열어 두는 구조로 바꾸면 같아진다 |

## 3단계: 불편한 점 셋(후보)

설계 노트의 열린 질문 1번은 「클로드 데스크탑에서 불편했던 점 세 가지」입니다. 사람이 쓰며 느낀 것이 정본이고, 아래는 복제본을
지으며 실물과 SDK 의 경계에서 드러난 후보입니다. 사람의 셋으로 바꾸거나 선택하면 이 절을 닫습니다.

| 후보 | 근거 | 이 저장소의 답 |
|---|---|---|
| 세션이 폴더에 묶여 기억이 세션마다 끊긴다. 같은 일을 맡겨도 지난 세션에서 배운 것을 다시 말해야 한다 | 문서(클로드 코드의 기억은 프로젝트 폴더의 CLAUDE.md 와 세션 기록이다) · 추측 | 5단계의 인스턴스. 정의 하나에 자기 홈과 메모리 저장소를 붙이고, 차례마다 맞춘다 |
| 여러 스레드를 사람이 돌봐야 한다. 승인을 기다리는 스레드를 찾아다니고, 끝난 스레드의 결과를 사람이 모은다 | 화면 사진(실물의 프로젝트 화면이 「내 답변 대기 중」을 따로 모은다) | 프로젝트의 코디네이터와 스레드 칸. 모델 코디네이터는 실물 녹화 뒤 |
| 에이전트는 사람이 말을 걸어야만 일한다. 정해진 때나 바깥 이벤트에 스스로 깨지 않는다 | 설계 노트(「앱이 먼저 실행하기」) · 추측 | 8단계의 실행하기. 일정과 웹훅이 배포의 세션을 연다(아래 「Managed Agents 의 예약 배포와 견준 것」) |

## Managed Agents 의 예약 배포와 견준 것

8단계(실행하기)는 Managed Agents 의 예약 배포(`/v1/deployments` · `/v1/deployment_runs`)와 그 웹훅 이벤트를 따랐습니다. 근거는 모두
문서(`platform.claude.com/docs/en/managed-agents/scheduled-deployments` · `…/webhooks`, 2026-11-05 에 읽음)입니다. 실물 키로
Managed Agents 를 호출해 보지는 않았습니다.

| Managed Agents 가 주는 것 | 우리가 지은 것 |
|---|---|
| `schedule: { type: "cron", expression, timezone }`. 다섯 칸 POSIX cron, IANA 시간대, 분 단위, 벽시계로 맞춘다 | 같다. `Intl` 로 맞추고 서머타임 규칙(봄의 없는 시각은 건너뛰고 가을의 두 번은 두 번)까지 테스트로 잰다 |
| 응답의 `schedule.upcoming_runs_at`(다음 세 번)과 `last_run_at` | 화면이 다음 실행 하나를 그 시간대의 벽시계로 보인다. 지난 실행은 실행 기록이 보인다 |
| `status: active · paused · archived`, `paused_reason: { type: "manual" }` 이나 실패의 오류. `pause` · `unpause` · `archive` | 같은 이름과 같은 규칙. 멈춰도 수동 실행은 되고, 되살리면 다음 시각부터 실행되며, 보관은 끝이다 |
| 실행(`deployment_run`): `trigger_context`(`schedule` 과 `scheduled_at` · `manual`), `session_id` 나 `error`, 에이전트와 버전 | `trigger`(`schedule` · `webhook` · `manual`) · `scheduledAt` · `eventId` · `status`(`started` · `succeeded` · `failed`) · `sessionId` 나 `error`. 버전은 세션이 고정한 것을 본다 |
| 지난 실행은 몰아서 실행하지 않는다. 실행에 흔들림(간격의 15%, 5초~9분)을 둔다 | 몰아서 실행하지 않는다(90초 유예 안의 마지막 시각 하나). 흔들림은 두지 않았다 |
| 고쳐야 다시 실행되는 실패(보관한 환경 · 하위 에이전트 등)는 실패한 실행을 남기고 배포를 멈춘다. 세션 만들기의 속도 제한은 멈추지 않는다 | 일정이 실행했는데 초기 메시지가 없으면 실패한 실행을 남기고 멈춘다. 그 밖의 실패는 멈추지 않는다 |
| 웹훅 이벤트 `deployment.created · updated · paused · unpaused · archived · deleted`, `deployment_run.started · succeeded · failed`(예약 실행만). 봉투는 번호와 종류만 싣는다 | `paused` · `unpaused` · `archived` 와 실행 셋을 같은 봉투로 커널의 갈고리에 낸다. 웹훅으로 깬 실행도 알린다. 보내는 일은 7단계의 앱 웹훅 발신이 맡는다 |
| 들어오는 웹훅이 없다. 나가는 웹훅은 Standard Webhooks 로 서명한다 | 들어오는 웹훅을 더했다(「앱이 먼저 실행하기」). 같은 Standard Webhooks 로 받고, 본문을 파일로 붙여 새 세션을 열거나 마지막 세션에 이어 말한다 |
| 예산(`budget.max_list_cost`)을 실행마다 세션에 옮긴다 | 배포의 예산(`budgetUsd`)을 실물 턴에 넘긴다(5단계부터 같다) |
| 조직마다 예약 배포 1,000개 | 상한을 두지 않았다 |

## 7단계: App SDK v0

본보기 앱「할 일 카드」(`examples/sample-app`)를 설치해 실물로 두 번 실행했습니다. 결정은
`docs/decisions/2026-11-05-앱은-MCP-서버와-웹훅과-읽기-API-로-선다.md` 에 있습니다.

| 녹화 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-013642` 첫 메시지 하나(Haiku · 낮음, $0.003) | 화면은 섰지만 `add_card` 답의 `_meta`(`sample-todo/size`)가 빠졌다. 훅의 `tool_response` 만 읽었다 | 도구 결과 메시지의 `tool_use_result` 를 읽는다. 이 녹화의 SDK 메시지로 화면을 다시 세워 `_meta` 가 남는 것을 테스트로 잰다 |
| `20261105-024210` 세 턴(Haiku · 낮음, 턴마다 $0.0033 · $0.0035 · $0.0042) | 첫 메시지 → 화면이 보낸 메시지(정리 부탁) → 화면이 붙인 문맥과 화면이 보낸 메시지. 위 표의 앱 줄 넷을 이 녹화로 보았다 | 앱 서버를 통째로 `allowedTools` 에 넣지 않고 `readOnlyHint` 인 도구만 넣는다. 화면이 보낸 메시지가 사람이 선택한 모델로 나간다 |

창의 e2e(`apps/shell/e2e/apps.spec.ts`)는 `20261105-024210` 의 앞 두 턴을 재생합니다. 두 방식의 화면(MCP Apps · `window.openai`),
화면의 단추가 호출한 도구와 그 답, 화면만 호출하는 도구가 읽기 API 로 읽은 대화, 화면이 보낸 메시지, 상태를 저장해도 새 턴이 와도 다시
뜨지 않는 iframe, 앱이 받은 웹훅의 수를 잽니다. 고치기 전의 화면 코드로 실행하면 상태를 저장한 뒤 실패합니다.

### 7b 로 미룬 것

7b 는 둘로 나눴다. 화면을 ChatGPT · Claude 처럼 서게 하는 일은 7b-1(아래)이 했고, OAuth 2.1 과 MCP 2026-07-28 은 7b-2 가 맡는다.

| 미룬 것 | 지금 |
|---|---|
| 원격 MCP 서버의 OAuth 2.1(연결 · 토큰 갱신 · 자격 증명 보관소) | 7b-2 에서 지었다(아래 「7b-2」) |
| 화면의 다른 출처 · `ui.domain` · `widgetDomain` · iframe 의 `allow` | 7b-1 에서 지었다 |
| ChatGPT 의 파일 API(`fileParams` · `uploadFile` · `selectFiles` · `getFileDownloadUrl`) | 7b-1 에서 지었다 |
| `requestModal` | 7b-1 에서 지었다 |
| `widgetState.modelContent` 를 모델에 보이기 | 7b-1 에서 지었다. `imageIds` 는 번호만 글로 적고 그림은 보내지 않는다 |
| 도구가 실행되는 동안의 글(`openai/toolInvocation/invoking` · `invoked`) | 7b-1 에서 지었다 |
| 넣은 값이 흘러드는 동안의 알림(`ui/notifications/tool-input-partial`) | 7b-1 에서 지었다. 실물 녹화로는 아직 재지 않았다 |
| `resources/list` 와 리소스 프레임(templates) | 7b-1 에서 지었다 |
| `tools/list` 의 여러 쪽(`nextCursor`) | 7b-1 에서 지었다 |
| 화면 프레임 · 화면의 도구를 읽는 길의 고정된 8초 제한과 진행 알림 | 7b-1 에서 지었다. 목록과 화면 프레임은 8초 그대로다 |
| 읽기 API 토큰의 비밀이 서버를 다시 띄우면 바뀐다 | 그대로. `KERNEL_APP_SECRET` 이 없으면 프로세스마다 새로 만든다. 7b-1 의 프록시 주소와 다운로드하기 주소도 같은 비밀에서 키를 뽑는다 |
| 나가는 웹훅의 서명과 재시도 | 그대로 |
| 8단계의 배포 이벤트를 앱 웹훅으로 잇기 | 그대로 |
| 화면이 호출한 도구를 DB 에 남기기 | 그대로. 파일만 `app.file` 이벤트로 남는다 |
| MCP 2026-07-28 의 상태 없는 프로토콜 | 7b-2 에서 커널의 클라이언트가 먼저 묻고 옛 서버로 돌아간다. 본보기 앱도 SDK 2.x 서버로 옮겨 2026-07-28 과 옛 버전을 함께 받는다 |
| `ui/resource-teardown` 의 답을 기다렸다가 내리기 | 그대로 |

## 7b-1: 화면을 ChatGPT · Claude 처럼

ChatGPT 와 Claude 에 붙이던 앱이 고치지 않고 실행되도록 화면의 호스트를 채웠습니다. 근거는 MCP Apps 명세 초안(`github.com/modelcontextprotocol/ext-apps`
의 `specification/draft/apps.mdx` 와 참조 구현 `examples/basic-host`, `src/app-bridge.ts` · `src/app.ts`)과 OpenAI 문서
(`developers.openai.com/plugins/reference.md` · `plugins/build/chatgpt-ui.md`)이고 모두 2026-11-05 에 읽었습니다. 실물 ChatGPT ·
Claude 에 붙여 보지는 않았고 실물 녹화도 뜨지 않았습니다. 결정은
`docs/decisions/2026-11-05-화면은-앱마다-다른-하위-도메인의-샌드박스-프록시에-선다.md` 에 있습니다.

| 문서에서 확인한 것 | 근거 |
|---|---|
| 명세는 이제 이중 iframe 을 요구하지 않는다. 창과 화면의 출처가 다르고, 화면 iframe 에 `allow-scripts allow-same-origin` 을 주고, 창이 다스리는 서버가 CSP 를 HTTP 머리로 걸면 된다. 이중 iframe 의 `sandbox-proxy-ready` · `sandbox-resource-ready` 는 그 구조를 위해 잡아 둔 이름으로 남았다 | 문서(명세 「Rendering the MCP App」 · 「Reserved Messages」) |
| `_meta.ui` 는 `resources/list` 의 줄에도, `resources/read` 의 답에도 적을 수 있고, 호스트는 둘 다 보되 읽은 답을 앞세운다 | 문서(명세 「Metadata Location」) |
| `ui.permissions` 는 카메라 · 마이크 · 위치 · 클립보드 쓰기 넷이고 iframe 의 `allow` 로 옮긴다. 호스트는 준 권한을 `hostCapabilities.sandbox` 에 적는다 | 문서(명세, `buildAllowAttribute`) |
| `ui.domain` 의 모양은 호스트가 정한다. Claude 는 `{hash}.claudemcpcontent.com`, ChatGPT 는 주소에서 지은 `www-example-com.oaiusercontent.com` 을 예로 든다. ChatGPT 의 기본 출처는 `https://web-sandbox.oaiusercontent.com` 이다 | 문서(명세 · OpenAI) |
| `tool-input-partial` 은 0번 이상, `tool-input` 앞에만 보낸다. 닫히지 않은 JSON 을 닫아 읽은 값이고 화면은 미리 그리는 데만 쓴다. `tool-cancelled` 는 어떤 까닭으로든 도구가 끝나지 못하면 보낸다(MUST) | 문서(명세) |
| ext-apps 의 `callServerTool` 은 `onprogress` 와 `resetTimeoutOnProgress` 를 켠다. 호스트가 진행을 보내면 화면의 기다림이 늘어난다 | 코드(`src/app.ts`) |
| `openai/fileParams` 의 칸은 `{ download_url, file_id, mime_type?, file_name? }` 이고 ChatGPT 가 채운다. `getFileDownloadUrl` 은 잠깐 듣는 주소를 준다 | 문서(OpenAI 「File APIs」) |
| 화면 상태를 `modelContent` · `privateContent` · `imageIds` 모양으로 저장하면 모델은 `modelContent` 와 그림 번호만 본다 | 문서(OpenAI 「Make images visible to the model」) |
| `openai/widgetDescription` 은 화면이 뜰 때 모델에 보인다. `openai/toolInvocation/invoking` · `invoked` 는 64자까지다 | 문서(OpenAI) |
| ChatGPT 는 도구 호출에 `openai/locale` · `openai/userAgent` 를 `_meta` 로 싣는다. 판정에는 쓰지 않는 힌트다 | 문서(OpenAI 「_meta fields the client provides」) |
| `requestModal({ params, template })` 은 템플릿을 주지 않으면 지금 화면을 띄운다. 모달 안의 화면이 `view.params` 로 값을 받는지는 지금 문서에 없다 | 문서 · 추측(옛 문서의 `view: { mode, params }`) |
| Chromium 은 `*.localhost` 를 제 컴퓨터로 풀고, 그 출처의 교차 사이트 iframe 은 (나뉜) localStorage 를 쓰며 창의 쿠키를 보지 못한다 | 시험(Playwright Chromium 1243) |

그래서 이렇게 지었습니다.

| 지은 것 | 자리 |
|---|---|
| 앱마다 다른 하위 도메인의 이중 iframe. 서버가 CSP 를 지어 서명한 프록시 주소를 주고, 프록시 응답의 머리에 `frame-ancestors` 와 함께 건다. 화면의 출처로 온 다른 요청은 404 다 | `widget-sandbox.ts` · `app/sandbox/route.ts` · `sandboxProxy.ts` · `next.config.ts` |
| 앱이 적어도 창의 출처와 화면 출처들은 CSP 에 열지 않는다. 와일드카드는 맨 앞 이름 하나만 받는다 | `cspOf` 의 `CspGuard` |
| 실물 턴이 앱 도구의 호출 블록이 흐르기 시작할 때 `app.call`, 넣은 값이 흐를 때 `app.input` 을 낸다. 창은 답을 기다리지 않고 화면을 띄워 `tool-input-partial` → `tool-input` → `tool-result` 를 보내고, 실패 · 거부 · 멈춤에는 `tool-cancelled` 를 보낸다 | `app-calls.ts` · `view.ts` · `frameSync.ts` |
| 화면이 호출한 도구는 NDJSON 으로 흘려 받아 진행을 건넨다. 앱이 알리지 않으면 10초마다 진행을 보낸다. 화면이 `notifications/cancelled` 를 보내거나 화면이 내려가면 끊는다. 기다림은 진행 없이 60초, 모두 10분이다 | `app-catalog.ts` · `widgetActions.ts` · `api/apps/[id]/tools` |
| 화면의 `tools/list`(화면이 호출할 수 있는 것만) · `resources/list` · `resources/templates/list` 를 그 앱 서버로 넘긴다. 커널은 모든 목록을 `nextCursor` 끝까지 읽는다 | `widget-calls.ts` · `api/apps/[id]/lists` |
| 화면이 올린 파일은 세션의 `.attachments/` 에 두고 `app.file` 이벤트와 서버가 지은 번호를 남긴다. 다운로드하기 주소는 서버가 서명하고 5분 뒤에 끝난다. 파일 칸은 화면이 호출하든 모델이 호출하든 서버가 그 세션의 파일로 다시 채우고, 모르는 파일이면 호출하지 않는다 | `app-files.ts` · `api/files/[fileId]` · `api/sessions/[id]/attachments` |
| 화면 상태의 `modelContent` 는 다음 메시지 앞에 `<widget-state>` 프레임으로, `openai/widgetDescription` 은 PostToolUse 의 덧붙일 문맥으로 모델에 간다 | `view.ts` · `app-turn.ts` |
| 화면이 호출한 도구의 `_meta` 에 `openai/locale` · `openai/userAgent` 를 싣는다 | `widget-calls.ts` |

| 아직 열린 것 | 이유 |
|---|---|
| 모델이 호출한 도구의 파일 칸은 PreToolUse 훅의 `updatedInput` 으로 고친다. 묻기 · 허용을 정하지 않은 `updatedInput` 을 SDK 가 따르는지 실물로 재지 않았다 | 추측. 따르지 않아도 모델이 지은 주소는 서명이 없어 받지 못한다(닫힌 쪽으로 실패한다) |
| 모델이 호출한 도구에는 `openai/locale` · `openai/userAgent` 를 싣지 못한다 | SDK 가 앱 서버를 바로 호출한다. 머리(`x-os-playground-*`)로 줄 수는 있다 |
| `app.call` · `app.input` 과 화면의 `tool-input-partial` 을 실물 녹화로 재지 않았다 | 녹화 `20261105-024210` 에는 그 이벤트가 없다. 재생은 7단계처럼 답이 온 뒤에 화면을 띄운다 |
| `imageIds` 의 그림을 모델에 그림으로 보내기 · `ui/download-file` · `openai/widgetCSP.redirect_domains` · `requestCheckout` | 지은 것이 없다 |
| 진행의 값은 앱이 보낸 값과 창이 보낸 값이 섞이면 줄어들 수 있다 | 앱이 첫 진행을 보내면 창의 진행은 멈춘다 |

창의 e2e(`apps/shell/e2e/widgets.spec.ts`)가 다른 출처 · 저장소 · 쿠키 · Origin · 막는 길, 모달, 올린 파일과 다운로드하기 주소와 파일 칸, 끝난 줄의 글을 잽니다.
`modelContent` 가 다음 메시지에 붙는 것과 `widgetDescription` · `tool-input-partial` 은 재생으로 보이지 않아 단위 테스트(`app-calls.test.ts` ·
`app-view.test.ts` · `frameSync.test.ts`)가 잽니다.

## 8b: 앱 이벤트(MCP Events)

설치한 앱의 MCP Events 를 구독해 배포를 실행하는 길을 지으려고 초안과 ChatGPT 의 문서를 읽었습니다(2026-11-05). 실물 ChatGPT 나 실물
MCP 서버에 붙여 보지는 않았고, 본보기 앱이 문서의 모양대로 이벤트를 냅니다. 결정은
`docs/decisions/2026-11-05-앱이-배포를-실행하는-길은-MCP-Events-의-웹훅-하나다.md` 에 있습니다.

| 확인한 것 | 근거 |
|---|---|
| MCP 2026-07-28 의 본문에는 이벤트가 없다. 바뀐 것은 상태 없는 프로토콜(`initialize` 를 걷고 `server/discover` 를 더함) · `subscriptions/listen` · 오류 번호의 나눔(-32020~-32099 는 명세의 몫)이다 | 문서(modelcontextprotocol.io/specification/2026-07-28/changelog) |
| 이벤트는 확장 SEP-3415(「Events Extension」, 2026-10-05 제안, 검토 중)다. 능력은 `capabilities.extensions["io.modelcontextprotocol/events"]` 에 적는다 | 문서(github.com/modelcontextprotocol/modelcontextprotocol/pull/3415, hookdeck.com 의 두 안내) |
| ChatGPT 는 SEP 이전의 모양인 `capabilities.events` 를 읽는다. 2025-03-26 이면 `initialize` 의 능력에, 2026-07-28 이면 `server/discover` 의 능력에 적는다 | 문서(developers.openai.com/plugins/build/mcp-events) |
| 메서드는 `events/list` · `events/subscribe` · `events/unsubscribe` 이고, 초안에는 `events/poll` · `events/stream` 이 더 있다. ChatGPT 는 웹훅과 콜백 확인만 받고 poll · stream · `gap` · `terminated` 는 받지 않는다 | 문서(OpenAI · hookdeck · svix) |
| `events/list` 의 줄은 `name` · `description` · `delivery`(예: `["webhook"]`) · `inputSchema`(구독의 인자) · `payloadSchema`(이벤트의 `data`)다. 쪽이 넘으면 `nextCursor` 를 준다 | 문서(OpenAI · apidog) |
| `events/subscribe` 의 매개변수는 `name` · `arguments` · `delivery: { mode: "webhook", url, secret }` · `cursor`(없으면 `null`) · `ttlMs`(선택, `null` 이면 끝나지 않음)다. 비밀은 `whsec_` 로 시작하고 24~64바이트로 풀린다. 답은 `id` · `refreshBefore` · `cursor` · `truncated` 다 | 문서(OpenAI) |
| 구독은 (주체, 콜백 주소, 이름, 정준 JSON 의 인자)로 정해지고 같은 것을 다시 보내면 하나를 고친다. `events/unsubscribe` 는 구독 번호가 아니라 같은 이름 · 인자 · 콜백으로 가리키고 빈 결과를 준다 | 문서(OpenAI · hookdeck) |
| 콜백 확인은 서버가 보낸다. 구독을 받기 전에 `{ "type": "verification", "challenge": "…" }` 를 Standard Webhooks 로 서명해 콜백에 보내고, 콜백은 2xx 와 `{ "challenge": "…" }` 로 같은 값을 돌려준다. 서버는 시간이 일정한 견주기로 잰다 | 문서(OpenAI · svix · hookdeck) |
| 확인에 실패하면 JSON-RPC 오류 -32015(`CallbackEndpointError`, `data.reason` 은 `challenge_failed` · `timeout` 등)다. SEP-3415 는 같은 오류에 -32027 을 쓰고, -32023(NotFound) · -32024(Forbidden) · -32026(Unsupported) 과 함께 「임시 번호」라고 적었다 | 문서(OpenAI · PR #3415 · hookdeck) |
| 이벤트의 본문은 `eventId` · `name` · `timestamp`(ISO 8601) · `data` · `cursor` 이고 256KiB 까지다. 머리는 `webhook-id`(지금은 `eventId` 와 같다) · `webhook-timestamp`(초) · `webhook-signature`(`v1,<base64 HMAC-SHA256>`) · `X-MCP-Subscription-Id` 다 | 문서(OpenAI · apidog · hookdeck) |
| 다시 보낼 때는 같은 번호로 시각과 서명만 새로 짓고, 410 · 413 은 다시 보내지 않는다. 받는 쪽은 `webhook-id` 로 겹친 것을 거르고 5분 밖의 시각은 받지 않는다 | 문서(OpenAI · hookdeck · svix) |
| MCP TS SDK 1.31.0 에는 `events/*` 가 없고, 클라이언트는 `initialize` 의 답을 zod 로 읽으며 모르는 능력(`events`)을 버린다(`extensions` 는 남는다) | 코드(`node_modules/@modelcontextprotocol/sdk/dist/esm/types.js` 의 `ServerCapabilitiesSchema`) |
| SDK 서버는 생성자에 준 능력을 `initialize` 의 답에 그대로 싣는다. 본보기 앱의 `events: {}` 가 답에 남는다 | 본보기 앱을 띄워 `initialize` 를 보낸 답 |

그래서 이렇게 지었습니다.

| 지은 것 | 이유 |
|---|---|
| 능력은 `events` 와 `extensions["io.modelcontextprotocol/events"]` 를 함께 읽는다. SDK 가 버리는 `events` 는 전송의 `onmessage` 를 먼저 걸어 첫 답에서 읽는다 | ChatGPT 에 붙이던 서버와 SEP 를 따르는 서버가 모두 실행된다 |
| `events/*` 는 SDK 클라이언트의 `request` 로 보내고 답은 모양을 묻지 않는 `ResultSchema` 로 받는다 | zod 를 쓰지 않고 SDK 의 전송(세션 · SSE)을 그대로 쓴다 |
| 구독할 때 `cursor: null` · `ttlMs: null` 을 보낸다. 지난 이벤트는 받지 않고 끝나는 때를 두지 않는다 | 다시 구독하는 일(refresh)을 아직 짓지 않았다. 서버가 끝나는 때를 주면 그 뒤로는 이벤트가 오지 않는다 |
| 실패의 번호는 -32015 와 -32027 을 함께 「콜백 확인 실패」로 읽는다 | 두 문서가 다르고 SEP 의 번호는 임시다 |
| 실행의 이벤트 번호는 `<앱>/<webhook-id>` 다 | SEP 가 `webhook-id` 를 이벤트가 아니라 보낸 메시지의 번호로 바꾸는 중이라, 어느 쪽이든 다시 보낸 것은 같은 번호로 온다 |

아직 하지 않은 것은 다시 구독하기(refresh) · 비밀 바꾸기 · 구독의 인자(`arguments`) · poll 과 stream · `gap` 과 `terminated` 에 따른 처리 · 콜백
주소가 https 인지와 사설 주소인지 보는 일(앱 쪽의 몫) · 서버가 준 구독 번호(`X-MCP-Subscription-Id`)를 견주는 일입니다.

## 9: 앱에게 더 주기

앱이 7단계의 키로 배포의 메모리 · 드라이브 · 받은편지함 · 재실행을 호출하게 했습니다. 결정은
`docs/decisions/2026-11-05-앱에게-더-주는-것은-설치할-때-동의받고-호출할-때마다-판정한다.md` 에 있습니다. 이번 단계는 실물 모델을 실행하지 않았고,
창의 e2e(`apps/shell/e2e/app-permissions.spec.ts`)는 7단계의 앱 녹화 `20261105-024210` 를 배포의 세션으로 재생해 화면의 단추로 새 도구를 부릅니다.

| 확인한 것 | 근거 |
|---|---|
| 화면이 호출한 도구의 `_meta["os-playground/session"]` 에 실린 키는 창이 지은 객체 그대로 간다. 칸(`apiUrl`)을 더해도 호스트를 고치지 않고 앱 서버까지 닿는다 | e2e(앱 화면의 「취향 기억하기」가 배포의 메모리에 쓴다) |
| 배포의 세션이 재생한 앱 녹화의 화면도 그 세션 번호로 키를 받는다. 배포가 초대받은 프로젝트 공간이 그 앱의 「쓸 수 있는 공간」으로 선다 | e2e |
| 동의를 거두면 이미 화면에 있던 키로 호출한 다음 요청이 403 과 해요체 글로 돌아오고, 앱은 그 글을 도구의 답으로 그대로 보인다 | e2e · 커널 테스트(`app-api.test.ts`) |
| 모델이 호출한 도구는 MCP 요청의 머리로 키를 받으므로 `x-os-playground-api-url` 이 앱에 닿아야 한다 | 추측. SDK 가 `mcpServers` 의 `headers` 를 요청마다 싣는 것은 7단계 녹화로 보았지만, 새 머리는 실물로 보지 않았다 |
| 재실행이 연 세션의 첫 메시지에 `app-schedule.json` 이 붙고 앱의 메모가 말에 들어가지 않는다 | 커널 테스트(녹화 재생) |

### 9단계에서 미룬 것

| 미룬 것 | 지금 |
|---|---|
| 개발자 기록의 문(개발자 계정 · 조직의 「개발자에게 기록 보이기」 동의) | 로그인이 없어 누구나 호출한다. 늘 가명이다 |
| 받은편지함의 사람마다 읽음 · 받는 이 선택하기 · 메뉴의 자리 | 조직 하나에 읽음 하나다. `/inbox` 에 홀로 선다 |
| 앱 폴더만 읽는 메모리 권한 | `memory.read` 는 저장소 전체를 읽는다 |
| 재실행의 한도 · 거두기 · 앱 쪽의 목록 | 30일 안이라는 것만 본다 |
| 앱이 한 일의 보존 기간 | 덧붙이기만 한다 |
| 실물 녹화 | 모델이 새 도구를 호출한 녹화가 없다 |

## 10c: 시스템 도구

시스템 도구를 커널 프로세스 안의 MCP 서버 `os` 로 붙이고(`packages/kernel/src/system-tools/`), 배포가 연 세션에서 실물로 한 번
실행했습니다. 결정은 `docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 에 있습니다.

| 녹화 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-042952` 첫 메시지 하나(Haiku · 낮음 · 승인 요청, $0.0026) | 마케팅팀의 카피 배포가 연 세션이다. 모델이 `drive_list` 를 공간 없이 호출해 공간의 번호를 알아내고(묻지 않음), 쓸 수 있다고 답한 프로젝트 공간에 `drive_write` 로 `brief.md` 버전 1 을 썼다. 쓰기만 사람에게 물었다. 같은 차례에 자기 메모리의 `MEMORY.md` 를 Bash 로 먼저 열어 보았다(없어서 실패) | 없음. 공간 번호를 모델이 알 길이 필요해서 `drive_list` 를 공간 없이 호출하면 읽을 수 있는 공간을 돌려주게 미리 만들었다 |

### 채널 도구로 미룬 것

| 미룬 것 | 지금 |
|---|---|
| `inbox.report` | 10c-3 에서 `system-tools/inbox.ts` 로 더했다(아래). 채널 도구 넷은 10c-2 에서 더했다 |
| 파일을 삭제하는 도구 | `drive.write` 는 삭제하지 않는다. 삭제하는 도구를 두면 되돌릴 수 없는 일(`destructive`)인지 다시 정한다 |
| 정의의 도구 정책으로 `os` 도구를 끄거나 늘 묻기 | 콘솔의 도구 권한 줄에 서지 않는다. 정의에 `mcp__os__…` 이름을 적으면 `disallowedTools` 와 늘 묻기(PreToolUse 훅)가 걸릴 것이다(추측). `allowedTools` 에 없는 쓰기 도구는 자동 방식에서도 훅의 「묻기」로 `canUseTool` 을 거친다(녹화 `20261106-005657`). 읽기 도구는 `allowedTools` 에 있어 늘 묻기가 이기는지 실물로 봐야 한다 |
| 앱 번호 `os` 를 막기 | 앱이나 정의가 `os` 라는 서버를 적으면 시스템 도구가 덮어 이긴다. 매니페스트에서 그 번호를 거절하지는 않는다 |

## 10c-2: 채널 컨텍스트

채널 도구 넷(`channel.read` · `channel.search` · `thread.open` · `summary.update`), 멘션된 에이전트의 브리핑, 코디네이터의 층진
채널 요약을 더하고 깨어난 코디네이터를 실물로 한 번 실행했습니다. 결정은 `docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`
와 `…-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 에 있습니다.

| 녹화 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-075601` 깨어난 코디네이터(Haiku · 낮음 · 자동, $0.0048 · 4턴 · 12초) | 카피의 스레드를 모델 없이 DB 에 적고 커널이 일지와 스레드 파일을 쓴 뒤 팀장을 `wakeByEvent` 로 실행했다. 팀장의 세션은 붙은 `thread-finished.json` 을 Read 로 읽고, 자기 메모리의 `MEMORY.md` 를 Read 로 열어 본 뒤(없어서 실패, 앞 녹화와 같다) `summary_update` 를 한 번 호출해 버전 1 을 썼다. 요약은 목표 · 진행 중인 일 · 결정 · 열린 질문 · 최근 스레드 · 최근 일지의 여섯 묶음이고, 스레드의 답에 적힌 「2번을 메인 카피로」를 결정으로 올렸다. 쓰는 도구인데 자동의 분류기(`classifier`)가 묻지 않고 허용했다. 문맥은 23,206 → 25,408 토큰이었다 | 없음 |

| 본 것 | 근거 |
|---|---|
| 처음 쓴 어림(한글 한 글자에 1, ASCII 네 글자에 1)은 한국어를 절반 가까이 모자라게 센다. 요약 425자가 어림 242, 실물 405 토큰이었다. 한글 사이의 빈칸과 부호가 따로 토큰이 되기 때문이다. 한글 1.5 · 영문과 숫자 0.3 · 빈칸과 부호 0.6 으로 고치자 요약 398(실물 405), 한국어 문장 122(103), 영어 문장 41(40)이 되었다 | 실물 `count_tokens`(Haiku 5.5) · `packages/agents/src/channel-memory.ts` |
| 첫 턴 브리핑은 고정 부분(머리 · 채널 · 더 꺼내 보기)이 450 토큰쯤이고, 위 녹화의 요약(400)과 짧은 캔버스와 스레드의 말 셋을 실으면 어림 1,113 · 실물 1,124 토큰이다. 상한은 4천(어림)이고 요약 2천의 몫을 넘으면 자르고 무엇을 잘랐는지 적는다. 캔버스(몫 600)는 2026-11-06 에 걷었고, 그 자리의 목적은 200자(어림 300 토큰까지)라 자르지 않는다 | 실물 `count_tokens` · `packages/agents/src/channel-briefing.test.ts` |
| 브리핑은 사람의 메시지 앞에 `<channel-briefing>` 프레임으로 붙고 `user.said` 는 그대로다. 재생은 같은 말로 녹화를 찾고 브리핑은 지금의 DB 로 다시 짓는다(`channel.briefed`) | `packages/kernel/src/channel-briefing.test.ts` |

| 지은 것 | 이유 |
|---|---|
| ~~채널의 목적 칸은 없다. 목적은 캔버스가 맡는다~~ 2026-11-06 에 뒤집었다. 캔버스를 걷고 팀 · 프로젝트에 목적 칸(200자)을 두며, 브리핑의 「채널」이 `- 목적: …` 으로 싣는다. 지난 채널은 처음 읽을 때 `캔버스.md` 의 첫 단락을 옮긴다 | 사람의 결정. 결정 노트의 「다시 정한 것: 캔버스를 걷고 목적 칸을 둔다」 |
| 위임장은 브리핑에 다시 싣지 않는다. 코디네이터가 연 스레드면 「위임」에 누가 넘겼는지만 적고, 위임장은 첫 메시지로 간다 | 같은 글이 두 번 들어가면 크기만 는다 |
| 코디네이터가 연 스레드는 뿌리 메시지를 코디네이터가 쓴다(`@팀원 제목`, `author_instance_id`) | 본문에서 누가 누구에게 넘겼는지 보이고, 브리핑이 뿌리 메시지의 쓴 이로 위임을 안다 |
| 일지와 스레드 파일은 커널이 쓰고 버전의 쓴 이는 그 스레드의 세션이다 | 팀원 에이전트는 팀 공간에 쓰지 못한다. 에이전트가 선택한 글이 아니라 세션의 기록을 옮긴 것이다 |
| 스레드의 턴이 끝날 때마다 코디네이터를 새 세션으로 실행한다. 코디네이터 자신의 스레드가 끝나도 실행한다 | 마지막 세션을 이으면 그 세션이 스레드일 때 끝날 때마다 다시 실행하는 고리가 선다. 줄이는 일(몇 분 모아 한 번)은 열린 질문이다 |
| 하루 한 번 실행하는 일정은 채널 공간의 `.channel/설정.json` 에 8단계 일정의 모양으로 둔다. 없으면 서울의 밤 11시 50분이고, `daily: null` 이면 실행하지 않는다. 그날 일지가 없으면 실행하지 않는다 | 표를 더하지 않고 사람이 「파일 및 링크」에서 고친다. 버전이 남는다 |
| 일지 · 스레드 파일은 본문의 파일 카드로 세우지 않고, 「요약」 탭과 「파일 및 링크」에서 본다(캔버스 탭 안에 있던 「요약」 보기가 2026-11-06 에 탭이 됐다) | 스레드가 끝날 때마다 버전이 올라 본문이 카드로 덮인다 |

아직 하지 않은 것은 주간 묶음(`요약/<연도>-W<주>.md`)과 코디네이터 실행하기를 몇 분씩 모으기입니다. `inbox.report` 와 배포한 서버의 시계 창구는
10c-3 에서 더했습니다(아래).

## 10c-3: 받은편지함 보고와 배포한 서버의 시계

코디네이터가 사람에게 보고하는 시스템 도구 `inbox.report` 와, Vercel Cron 이 매분 호출하는 시계 창구(`/api/cron/tick`)를 더했습니다. 결정은
`docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 「10c-3」과
`…-실행하기는-실행을-먼저-잡고-Standard-Webhooks-로-받는다.md` 「배포한 서버의 시계」에 있습니다.

| 녹화 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-090646` 코디네이터의 보고(Haiku · 낮음 · 자동, $0.0039 · 2턴 · 6초) | 채널 요약에 결정 하나와 열린 질문 하나를 적어 둔 마케팅팀 채널에 사람이 아무도 호출하지 않고 「오늘 정한 것과 내가 정해야 할 것을 받은편지함으로 보고해 줘」를 남겼다. 팀장의 스레드 세션이 브리핑의 요약만 보고 다른 도구 없이 `inbox_report` 를 한 번 호출했고, 제목은 「마케팅: 오늘 정한 것 1건, 사람이 정할 것 1건」, 본문은 정한 것 · 사람이 정할 것 · 출처의 세 단락이었다. 쓰는 도구인데 자동의 분류기(`classifier`)가 묻지 않고 허용했다. 문맥은 캐시 쓰기 24,740 · 읽기 24,043 토큰이었다 | 없음 |
| (삭제한 녹화) 같은 실행에서 이어 깨어난 팀장 | 팀장 자신의 스레드가 끝나자 커널이 팀장을 `THREAD_FINISHED_TEXT` 로 다시 실행했고(10c-2 의 규칙), 녹화를 뜨던 테스트가 끝나며 그 세션은 첫 메시지만 적힌 채 멈췄다. SDK 의 첫 훅(`UserPromptSubmit`)도 적히지 않아 모델을 호출하기 전에 멈춘 것으로 본다(추측: 청구서로 확인하지 않았다). 같은 말의 녹화 `075601` 과 겹치므로 삭제했다 | 없음. 녹화를 뜨는 스크립트는 실행한 세션까지 기다리거나 실행하기를 끄고 떠야 한다 |

| 본 것 | 근거 |
|---|---|
| Vercel Cron 은 프로젝트의 `vercel.json` 의 `crons`(`path` 는 `/` 로 시작, `schedule` 은 다섯 칸)로 정하고, 운영 배포의 주소에 HTTP `GET` 으로 호출한다. 사용자 에이전트는 `vercel-cron/1.0` 이고, 머리 `x-vercel-cron-schedule` 에 그 식이 실린다. 시간대는 늘 UTC 다 | 문서 `vercel.com/docs/cron-jobs` · `…/project-configuration/vercel-json`(mcp__Vercel__search_vercel_documentation 과 문서 원문, 2026-11-05 에 읽음) |
| 프로젝트에 환경 변수 `CRON_SECRET` 을 두면 Vercel 이 그 값을 `Authorization: Bearer <값>` 으로 실어 보낸다. 문서는 16자 이상의 무작위 글을 권하고, 본보기 처리기는 비밀이 없거나 틀리면 401 을 돌려준다 | 문서 `vercel.com/docs/cron-jobs/manage-cron-jobs` 「Securing cron jobs」 |
| 플랜마다 최소 주기가 다르다. Hobby 는 하루 한 번이고 그보다 잦은 식은 배포가 실패하며, 정한 시의 한 시간 안 아무 때나 호출한다(±59분). Pro · Enterprise 는 매분이고 그 분 안에 호출한다. 프로젝트마다 100개까지 둔다 | 문서 `vercel.com/docs/cron-jobs/usage-and-pricing` |
| 부름은 최선의 노력이다. 실패하면 다시 보내지 않고, 빠지는 분이 있으며, 같은 분을 두 번 호출할 수도 있다. 리다이렉트는 따르지 않는다. 문서는 겹침에 잠금을, 두 번에 멱등을 권한다 | 문서 `vercel.com/docs/cron-jobs/manage-cron-jobs` 「Cron job delivery and idempotency」 |

| 지은 것 | 이유 |
|---|---|
| 창구는 `GET /api/cron/tick` 하나이고 커널의 `tickClock`(배포의 일정 → 채널의 하루)을 호출한다. 실행한 수(`deployments` · `channels` · `woke`)를 돌려준다 | 둘을 따로 두면 Vercel 의 cron 이 둘이 되고, 문서의 「한 분에 두 번」을 둘 다 견뎌야 한다 |
| `vercel.json` 은 `apps/shell/vercel.json` 에 두고 매분(`* * * * *`)이다 | Vercel 프로젝트의 뿌리를 창(`apps/shell`)으로 둘 것이라 그 자리에 둔다(추측: 아직 배포하지 않았다). 배포의 일정은 90초 유예 안의 마지막 시각만 실행되므로 매분 호출해야 한다 |
| 비밀은 SHA-256 으로 같은 길이로 만든 뒤 `timingSafeEqual` 로 견주고, 서버에 비밀이 없거나 비었으면 늘 401 이다 | 문서의 본보기는 `!==` 로 견주어 맞은 글자 수가 시간으로 샐 수 있다. 비밀 없이 열어 두면 누구나 매분 배포를 실행한다 |
| 두 번 실행하지 않는 것은 DB 가 지킨다. 로컬의 30초 시계와 창구가 같은 때 호출해도 같은 예약 시각 · 같은 이벤트 번호의 실행은 하나다 | 문서가 권하는 멱등이 8단계의 「실행을 먼저 잡기」로 이미 서 있다. 따로 잠금을 두지 않았다(`packages/kernel/src/scheduler.test.ts`) |
| Hobby 에서는 매분 cron 을 배포할 수 없다 | 이 창을 Hobby 에 올리면 `vercel.json` 의 식을 하루 한 번으로 바꿔야 하고, 그러면 배포의 일정은 90초 유예에 걸려 거의 실행되지 않는다. 그때는 Workflow 로 잠들었다 깨는 길을 다시 본다 |

## 10c-4: 채널 세션과 말 전하기

스레드가 끝나도 코디네이터를 실행하지 않고 그날 일지에 한 줄만 쓰며, 코디네이터의 「채널 세션」(채널마다 하루에 하나)이 하루 끝 정리와 세션 사이의
말 전하기(`thread.send` · `coordinator.send`)를 맡게 했습니다. 결정은 `docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`
「다시 정한 것」과 「만들며 더 정한 것(10c-4)」에 있습니다.

| 녹화 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-101839` 카피의 스레드(Haiku · 낮음 · 자동, 첫 턴 $0.0038 · 2턴 · 5초) | 사람이 「@카피 … 코디네이터에게 리서처한테서 근거를 받아 달라고 전해 줘. 카피는 아직 쓰지 마」를 남겼다. 카피는 다른 도구 없이 `coordinator_send` 를 한 번 호출했고, 모델이 쓴 글의 첫머리에 「카피(나)가 전합니다」를 스스로 붙였다. 답은 「팀장에게 전했습니다」였다. 팀장이 `thread_send` 로 돌려보낸 말이 이 세션의 둘째 턴($0.0044)으로 이어졌고, 그 턴의 브리핑은 「전한 말」 단락 하나(어림 203 토큰)였다 | 없음 |
| `20261105-101844` 팀장의 채널 세션(같은 방식, $0.0054 · 4턴 · 12초) | 카피가 전한 말 그대로로 열렸고 첫 턴 브리핑은 어림 1,217 토큰이었다. 팀장은 자기 메모리를 Bash 로 열어 본 뒤(없음, 앞 녹화들과 같다) 리서처에게 `thread_open` 으로 새 스레드를 열어 조사를 맡기고, 카피의 스레드에 `thread_send` 로 맡겼다고 돌려보냈다. 그날 일지에 리서처의 끝난 스레드(트렌드 자료)가 있었지만 그 스레드에 `thread_send` 로 잇지 않고 새 일로 보았다. 쓰는 도구 셋 모두 자동의 분류기가 묻지 않고 허용했다 | 없음. 선택하는 기준은 도구의 설명(「새 일은 thread_open」)이 이끈다 |
| `20261105-101852` 리서처의 새 스레드(같은 방식, $0.0067 · 12턴 · 46초) | 위임장에 사슬의 꼬리표(두 번째로 전한 말)가 실렸다. 리서처는 드라이브를 읽고, 바깥 통계 사이트를 curl 로 두드리다 자동의 분류기에 막혔다(「위험하다고 판단」). 결과를 팀 공간에 쓰려던 `drive_write` 는 팀원이라 거절됐고 홈 폴더에 썼다 | 없음. 팀원이 결과를 드라이브에 남길 길이 없는 것은 열린 질문이다 |
| `20261105-101942` 콘텐츠팀의 하루 끝 정리(같은 방식, $0.0044 · 8턴 · 19초) | 일지가 있는 채널의 하루를 닫자 팀장의 그날 채널 세션이 정리하는 지시로 열렸다. 팀장은 일지의 링크에 있는 `thread=` 번호로 `channel_read` 를 호출해 보고(본보기라 그 스레드가 없었다), 요약 · 일지를 `drive_read` 로 다시 읽은 뒤 `summary_update` 로 버전 2 를 썼다(어림 372 토큰). 받은편지함에는 보고하지 않았다 | 없음 |
| (삭제한 녹화) `20261105-075601` | 스레드가 끝나 깨어난 코디네이터가 요약을 쓴 10c-2 의 턴이다. 그 실행하기와 지시(`THREAD_FINISHED_TEXT`)가 걷혀 재생할 길이 없어 삭제했다. 그 자리는 `101942` 가 맡는다 | 녹화를 재생하던 테스트를 하루 끝 정리의 녹화로 옮겼다 |

말 전하기 장면 셋을 합치면 $0.0202, 하루 끝 정리까지 $0.0246 입니다. 리서처가 바깥 자료를 찾느라 12턴을 돌아 목표(2센트)를 조금 넘었습니다.

| 본 것 | 근거 |
|---|---|
| 채널 세션의 첫 턴 브리핑(채널 · 캔버스 · 요약 · 그날 일지 · 받은 말 · 더 꺼내 보기)은 어림 1,100~1,200 토큰이고, 다음 턴(받은 말만)과 전한 말로 이어진 스레드 턴(전한 말 단락)은 200 토큰쯤이다 | 녹화 `101844` · `101839` 의 `channel.briefed` |
| 모델은 전할 말의 글에 자기 이름을 스스로 붙이기도 한다. 커널은 글을 고치지 않고 보낸 이를 꼬리표에 따로 싣는다 | 녹화 `101839` 의 `coordinator_send` 입력 |
| 일지의 링크(`?thread=<뿌리 메시지>`)를 모델이 `channel_read` 의 `thread` 로 그대로 쓴다 | 녹화 `101942` |
| 한 프로세스에서 연 세션은 녹화가 열려 있어, 다른 세션이 전한 말로 이어진 턴도 같은 녹화에 이어 적힌다. DB 에만 있던 세션을 이으면 녹화가 서지 않는다 | 녹화 `101839` 의 둘째 턴, `registry.ts` |

| 지은 것 | 이유 |
|---|---|
| 채널 세션의 표시는 세션 기록의 머리(`header.channel`)에 두고 표를 고치지 않았다 | DB 셋이 머리를 그대로 돌려준다. 환경(13단계)과 조직 레일(12단계)이 같은 때 마이그레이션을 더하고 있어 겹치지 않게 했다 |
| 채널의 하루는 하루 끝 정리에서 다음 정리까지다 | 정리한 일지에 줄이 더 붙거나, 마지막 턴을 마친 채널 세션이 다시 깨어나지 않게 하려는 것이다 |
| 사슬은 깊이로 센다. 넘으면 거절하고 같은 사슬은 받은편지함에 한 번만 알린다 | 코디네이터가 여럿에게 나눠 맡기는 것은 막지 않고, 둘이 서로 주고받는 고리만 막는다. 모델이 거절을 읽고 다시 호출해도 받은편지함이 덮이지 않는다 |
| 전한 말의 글에는 이름 · 번호를 넣지 않고 꼬리표에 싣는다 | 재생이 같은 말로 녹화를 찾는다. 받는 턴의 브리핑이 꼬리표를 읽어 알린다 |
| 「팀장에게 전했어요」는 도구의 답으로 화면이 세운다 | 새 이벤트를 만들면 재생에서 녹화의 이벤트와 처리기의 이벤트가 겹친다 |
| 몇 분씩 모아 코디네이터를 실행하는 장치(10c-2 의 열린 질문)는 짓지 않았다 | 스레드가 끝나도 실행하지 않게 되어 필요가 없어졌다 |

## 10c-5: 코디네이터의 채널 세션(채널마다 하나)

코디네이터의 채널 세션을 채널마다 하나로 두고, 코디네이터에게 가는 말(멘션 없는 말 · 코디네이터를 멘션한 말 · `coordinator.send`)을 모두 그 세션으로
보냈습니다. 스레드가 끝나면(`thread.done` · 사람의 「완료」) 그 세션을 곧바로 실행하고, 하루 끝 정리는 걷었습니다. 결정은
`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것 2」와 「만들며 더 정한 것(10c-5)」에 있습니다.

| 녹화 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-213334` 팀장의 채널 세션, 첫 차례(Haiku · 낮음 · 자동, $0.0047 · 1턴 · 3초) | 사람이 본문에 멘션 없이 남긴 「이번 주에 할 일을 한 줄로 알려 줘」로 채널 세션이 열렸다. 첫 차례 브리핑(채널 · 캔버스 · 요약 · 받은 말 · 할 일 · 더 꺼내 보기)은 어림 1,207 토큰이었다. 팀장은 도구 없이 브리핑의 요약만 보고 한 줄로 답했고, 그 답이 그 메시지의 스레드에 팀장의 말로 섰다 | 없음 |
| `20261105-213338` 카피의 스레드(같은 방식, $0.0049 · 2턴 · 3초) | 사람이 「@카피 … 다 쓰면 그 한 줄을 결과로 thread_done 을 호출해 끝내 줘」를 남겼다. 카피는 다른 도구 없이 `thread_done` 을 한 번 호출했고 자동의 분류기가 묻지 않고 허용했다. 마지막 답은 도구 뒤에 왔다 | 알림을 도구를 호출할 때가 아니라 그 턴이 끝날 때 보낸다(마지막 답을 싣는다) |
| `20261105-213334` 팀장의 채널 세션, 실행한 턴(Haiku · 기본 노력 · 자동, $0.0064 · 3턴 · 6초) | 카피의 턴이 끝나자 늘 같은 말(`WAKE_TEXT`)로 깨어났다. 브리핑은 「끝난 스레드」 하나(어림 631 토큰)였다. 팀장은 요약을 `drive_read` 로 다시 읽고 `summary_update` 로 버전 2 를 썼다(진행 중 → 완료, 147 토큰). 받은편지함에는 보고하지 않았다 | 알림의 줄에 결과가 함께 들어가 브리핑에 결과가 두 번 섰다. 알림의 줄에서 결과를 뺐다 |

셋을 합치면 $0.0160 입니다. 실행한 턴은 말에 선택한 것이 없어 커널의 기본 노력(중간)으로 실행됐습니다.

| 본 것 | 근거 |
|---|---|
| 채널 세션의 첫 턴 브리핑은 어림 1,200 토큰쯤이고, 스레드 끝 알림 하나의 턴은 600 토큰쯤이다 | 녹화 `213334` 의 `channel.briefed` |
| 브리핑에 「채널의 상태가 바뀌었으면 요약을 고친다」 한 줄이 있으면, 스레드가 끝난 턴에서 모델이 스스로 요약을 고친다. 첫 턴(사람에게 한 줄로 답한 턴)에서는 고치지 않았다 | 녹화 `213334` 의 두 차례 |
| 재생은 같은 말로 녹화를 찾으므로, 채널 세션처럼 턴이 어떤 말로 올지 모르는 세션은 세션의 첫 메시지가 아니라 턴의 말로 찾아야 한다. 10c-3 의 `090646` 과 10c-4 의 `101844` 를 그대로 다시 쓴다 | `packages/kernel/src/recordings.ts` 의 `findTurn`, `inbox-recorded.test.ts` · `relay-recorded.test.ts` |

### 압축을 알아채는 길(SDK 0.3.318)

| 자리 | 확인한 것(문서 · 타입) | 추측 |
|---|---|---|
| 훅 | `sdk.d.ts` 의 `HOOK_EVENTS` 에 `PreCompact` · `PostCompact` 가 있다. `PostCompactHookInput` 은 `trigger`(`manual` · `auto`)와 `compact_summary` 를 든다. 커널은 `HOOK_EVENTS` 를 모두 듣고 `hook` 이벤트로 남긴다(`real.ts`) | 이어 가기(`resume`)로 연 `query()` 안에서 문맥이 차서 스스로 압축할 때도 같은 차례의 흐름에서 이 훅이 호출된다 |
| 시스템 메시지 | `SDKCompactBoundaryMessage`(`type: "system"`, `subtype: "compact_boundary"`, `compact_metadata.trigger` · `pre_tokens`)가 `SDKMessage` 에 있다. 커널은 이 메시지를 `sdk.other` 이벤트로 남긴다(`normalize.ts`) | 압축할 때마다 한 번 온다 |
| 실물 녹화 | 압축이 일어난 녹화는 아직 없다. 채널 세션 하나를 압축까지 채우려면 비용이 크다 | 셋 가운데 하나만 와도 압축으로 보도록 지었다(`compactedSince`). 실물에서 무엇이 오는지 보면 하나로 줄인다 |

| 지은 것 | 이유 |
|---|---|
| 코디네이터의 답을 스레드의 메시지 표로 두지 않고 채널 세션의 이벤트에서 모았다 | 스레드의 말은 이미 세션들의 이벤트에서 모은다(10c-2). 표를 더하면 같은 글이 두 곳에 산다 |
| 스레드의 끝남은 DB 에 표를 하나 더해 두었다(`os.thread_closure`) | 사람의 「완료」는 기록할 세션이 없고, 다시 열기와 화면의 끝난 한 줄을 표 하나로 읽는다. `channel_message` 는 덧붙이기만 하는 표다 |
| 스레드 끝 알림은 시계를 쓰지 않고 그 턴의 끝에서 곧바로 넘긴다 | Claude Code 의 agent teams 처럼 알림이 받는 쪽의 우편함에 쌓였다가 자동으로 간다. 시간으로 모으면 팀장이 결과를 늦게 안다 |
| 알림(`channel.noted`)은 녹화 파일에 적지 않는다 | 재생하는 커널이 지금의 DB 로 다시 낸다. 적으면 재생에서 알림이 둘 선다 |
| 말 전하기의 사슬이 상한을 넘어도 받은편지함에 알리지 않는다 | 사람의 결정. 도구가 해요체로 거절하고 모델이 그 결과를 대화의 답으로 남긴다 |

## 10b: 조직 레일 · 사이드바 · 채널 화면(추측)

결정은 `docs/decisions/2026-11-05-사이드바는-조직-먼저-루트-메뉴와-팀-채널-DM-으로-짠다.md` 와 `…-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 에
있습니다. 아래는 화면 사진으로 확인하지 못해 추측으로 정한 것입니다.

| 자리 | 추측 | 근거 |
|---|---|---|
| 루트 메뉴를 누르면 가는 곳 | 에이전트는 개요, 팀은 모든 팀, 앱은 설치한 앱, 드라이브는 공용 공간 | Console 의 에이전트 메뉴가 개요에서 시작한다 |
| 「나」와의 DM | 배포 없는 새 세션으로 간다. 배포 없이 연 세션은 그 아래 접힌 「최근 세션」에 모인다 | Slack 의 나에게 보내는 메시지 |
| 답글 수 | 사람의 답과 끝난 턴의 에이전트 답을 함께 세고 본문의 메시지는 세지 않는다. 실행되는 턴은 「답하는 중」으로 적는다 | 스레드의 답이 메시지가 아니라 세션이라 차례로 센다 |
| 반응 | 사람이 다는 반응은 아직 없고, 스레드 세션마다 그 상태의 반응 하나(👀 · ✋ · ✅ · ⚠️)를 단다 | Slack 의 봇이 이모지로 처리 상태를 알리는 관례 |
| 파일 카드 | 그 채널 공간의 지금 버전마다 카드 하나가 그 버전을 쓴 때에 선다 | 채널 본문에 파일을 붙이는 길이 아직 없다 |
| ~~캔버스~~ | 2026-11-06 에 걷었다. 채널 탭은 「메시지 · 요약 · 파일 및 링크」이고, 목적은 팀 설정 · 프로젝트 설정에서 고친다 | 캔버스를 걷고 목적 칸을 둔다는 사람의 결정 |
| 알림 · 채널에서 찾기 · 탭 더하기 | 2026-11-08 에 꺼 둔 단추를 걷었다. 쓸 수 있게 되면 세운다 | 눌러도 아무 일 없는 단추는 두지 않는다는 사람의 결정 |
| 첨부 · 이모지 | 자리만 세우고 꺼 두었다 | 아직 할 일이 없다 |
| 스레드에서 다른 에이전트를 멘션할 때 | 그 에이전트의 세션이 같은 스레드에 새로 서고, 첫 턴의 브리핑으로 앞서 스레드에 온 말을 받는다(10c-2). 다음 턴부터는 지난 턴 뒤 다른 세션에 새로 온 말만 받는다 | 브리핑의 차이는 `packages/agents/src/channel-briefing.test.ts` · `packages/kernel/src/channel-briefing.test.ts` |

## 11b: 팀 템플릿 화면(추측)

템플릿 화면의 사진은 없습니다. 사람이 「템플릿 구성쪽은 Claude Console 의 에이전트 화면을 참고하기」라고 했고, Console 의 에이전트 상세
(이동 경로 · 아이콘과 큰 제목 · 한 줄 설명 · 고정폭 번호 · 마지막 업데이트 · 만든 사람 · 주 단추와 ⋯ · 탭 · 「버전: N 최신」 ·
「렌더링됨 | 원본」 · 왼쪽 제목과 설명 · 오른쪽 칸)는 에이전트 상세가 이미 따른 것을 그대로 씁니다. 아래는 그 밖에서 추측으로 정한 것입니다.

| 자리 | 추측 | 근거 |
|---|---|---|
| 자리와 주소 | 「팀」 겹의 「템플릿」 메뉴, `/teams/templates`. 템플릿 목록은 표(이름과 설명 · 팀원 · 버전 · 마지막 업데이트) | 팀이 템플릿의 단위다(결정 노트). 목록은 에이전트 목록과 같은 모양 |
| 주 단추 | 「넣기」(다운로드하기 아이콘). Console 의 「▷ 세션 시작」 자리 | 템플릿으로 하는 첫 일이 넣기다 |
| ⋯ 메뉴 | 새 버전으로 저장 · 복제 · 원본 복사. 삭제하기는 없다 | DB 에 템플릿을 삭제하는 연산이 없다 |
| 탭 | 구성 · 팀원 · 일정 · 공간 프레임 · 버전 내력. 「버전」과 「렌더링됨 · 원본」은 앞의 네 탭에 함께 서고, 원본은 템플릿 JSON 전체다 | 지시. 정의의 원본이 정의 JSON 인 것과 같게 |
| 구성의 단락 | 일반(이름 · 설명) · 채울 칸(이름 · 표시 이름 · 종류 글/주소/목록/선택하기 · 기본값 · 선택할 것 · 꼭 채워야 해요) · 필요한 앱(앱 번호 · 권한 셋 · 쓰는 이유) · 승인 자리(키 · 자리 이름 · 하는 일) | 템플릿의 칸(`Template`) 그대로 |
| 팀원 탭 | 팀원마다 단락 하나(제목은 역할). 칸은 에이전트 상세의 일반 단락(이름 · 모델과 노력 · 설명 · 시스템 프롬프트)에 역할 · 팀장으로 정하기 · 첫 메시지 · 예산을 더하고, 도구 · Skills · MCP 서버는 수와 「정의 원본 보기」로만 보인다 | 지시(「에이전트 화면처럼 고치는 칸」) |
| 일정 · 공간 프레임 탭 | 일정 줄마다 팀원 · cron · 시간대 · 보낼 말과 「다음 실행」. 템플릿 파일은 왼쪽 경로 목록과 오른쪽 경로 · 내용 편집기. 프로젝트 템플릿은 폴더(칩) · 파일 · 첫 메시지 · 일정 | 배포 만들기의 일정 칸 · 드라이브의 파일 칸 |
| 버전 내력 | 왼쪽 버전 목록, 오른쪽 「앞 버전 → 뒤 버전」과 렌더링됨(단락마다 더함 · 뺌 · 바뀜 배지) · 원본(JSON 의 통합 차이) | 「변경 사항」 사이드 패널의 차이 보기 |
| 넣기 | 네 걸음의 쪽(조직 · 채울 칸 · 승인자 · 계획 보기). 조직은 지금 「로컬」 하나지만 선택하는 칸을 둔다. 걸음을 넘길 때 그 걸음의 고칠 곳만 칸 아래에 적는다 | 배포 만들기가 쪽이다. 단계 표시는 블록 `Stepper` |
| 계획 보기 | 팀 · 팀원 표(역할 · 정의 · 모델 · 일정) · 승인자 · 팀 공간의 프레임 · 필요한 앱(빠진 앱마다 「설치하기」) · 그대로 남는 자리 · 팀 채널의 소개 미리 보기 | 도메인의 계획(`planInjection`)이 돌려주는 것 그대로 |
| 소개 글 | 「안녕하세요, (역할)을 맡은 (이름)이에요. 이 팀의 팀장이에요.」 다음 줄에 「하는 일: (설명을 접은 한 줄)」. 이름과 역할이 같으면 「안녕하세요, (이름)이에요.」 | Block 의 Buzz 에서 기본 에이전트가 환영 채널에 자기를 소개한다(조사). 실제 글은 보지 못했다 |
| 팀 설정 | 머리에 「이 팀으로 템플릿 만들기」. 템플릿으로 만든 팀이면 「(템플릿) vN 템플릿에서 넣은 팀이에요.」 띠와 「템플릿으로 프로젝트 열기」 | 지시 |

## 7b-2: 원격 앱의 OAuth 와 MCP 2026-07-28

원격 앱 서버를 OAuth 2.1 로 잇는 클라이언트와 자격 증명 금고, 그리고 2026-07-28 프로토콜을 지으려고 명세와 npm 의 SDK 를 읽었습니다
(2026-11-05). 실물 인가 서버(GitHub · Linear 등)나 실물 클로드 코드에 붙여 보지는 않았고, 본보기 앱의 시험용 인가 서버(`examples/sample-app/oauth.mjs`)와
커널 테스트의 시험 앱 서버(`packages/kernel/src/testing/oauth-app.ts`)로 쟀습니다. 결정은
`docs/decisions/2026-11-05-원격-앱의-OAuth-와-자격-증명-금고와-MCP-2026-07-28.md` 에 있습니다.

### 명세가 요구하는 것과 한 것

| 명세(클라이언트 쪽) | 한 것 | 근거 |
|---|---|---|
| PRM(RFC 9728)으로 인가 서버를 찾는다. `WWW-Authenticate` 의 `resource_metadata` 를 먼저 쓰고, 없으면 경로를 끼운 주소 → 뿌리 주소 차례로 만든다(MUST) | 같다. 머리의 주소가 https 도 루프백도 아니면 버린다 | 문서(「Authorization Server Discovery」) |
| PRM 의 `resource` 가 요청한 자원과 같아야 한다 | 같거나 같은 출처에서 경로가 마디 단위로 앞을 이룰 때 받는다. 그 `resource` 를 인가 · 토큰 요청에 싣는다 | 문서(RFC 9728 §3.3) · 추측(앞을 이루는 자원을 받는 것은 SDK 2.x 의 `checkResourceAllowed` 와 같게 했다) |
| 인가 서버 메타데이터를 OAuth · OIDC 의 주소 셋(경로가 없으면 둘) 차례로 읽고, `issuer` 가 글자 그대로 같지 않으면 쓰지 않는다(MUST) | 같다. 검사를 지나지 못한 문서가 나오면 다음 주소로 건너가지 않고 멈춘다 | 문서 |
| `code_challenge_methods_supported` 가 없으면 멈추고, S256 을 쓴다(MUST) | `S256` 이 없으면 멈춘다(`plain` 만 있어도 멈춘다) | 문서(「Authorization Code Protection」) |
| 인가 서버의 끝점은 https, 콜백은 localhost 이거나 https(MUST) | 끝점은 https 이거나 루프백(localhost · 127.0.0.1 · [::1])만 받는다. 루프백은 시험용 인가 서버 때문에 둔 예외다 | 문서(「Communication Security」) |
| 등록은 미리 받은 번호 → CIMD → 동적 등록 → 사람에게 묻기(SHOULD). CIMD 의 `client_id` 는 경로가 있는 https 주소(MUST) | 매니페스트의 `oauth.clientId` → CIMD(창이 https 일 때) → 동적 등록. 없으면 「미리 받은 번호를 넣어 주세요」로 끝난다 | 문서(「Client Registration」) |
| 동적 등록은 낡음(Deprecated)이고, 하면 `application_type` 을 적는다(MUST) | 루프백 콜백이면 `native`, 아니면 `web` | 문서(변경 기록 · SEP-837) |
| 클라이언트 번호는 그것을 준 인가 서버(issuer)에 묶고, 인가 서버가 바뀌면 다시 등록한다(MUST) | 금고의 줄에 `issuer` 를 적고, 같은 issuer · 같은 콜백일 때만 받은 번호를 다시 쓴다 | 문서(SEP-2352) |
| `resource`(RFC 8707)를 인가 요청과 토큰 요청에 늘 싣는다(MUST) | 인가 요청 · 코드 교환 · 갱신에 싣는다 | 문서 |
| 범위는 401 도전의 `scope` → PRM 의 `scopes_supported` → 싣지 않음(SHOULD). `offline_access` 는 인가 서버가 받으면 더해도 된다(MAY) | 같다 | 문서(「Scope Selection Strategy」 · 「Refresh Tokens」) |
| 리디렉트 전에 issuer 를 PKCE 와 같은 기록에 적고, 콜백의 `iss` 를 RFC 9207 §2.4 의 표대로 정규화 없이 견준다. 어긋난 응답의 `error` 는 보이지 않는다(MUST) | 봉인한 흐름에 issuer · `authorization_response_iss_parameter_supported` 를 적고 표대로 견준다. 콜백은 화면에 이유의 이름만 붙여 돌려보내고 인가 서버의 글은 싣지 않는다 | 문서(「Authorization Response Validation」, SEP-2468) |
| state 를 쓰고 견준다(SHOULD) | 192비트 state 를 시간이 일정하게 견준다. 다르면 흐름을 삭제하지 않는다 | 문서(「Open Redirection」) |
| `Authorization: Bearer` 를 모든 요청에 싣고, 주소에 싣지 않는다(MUST) | 화면 길은 SDK 의 `authProvider`, 모델 길은 `mcpServers` 의 `headers` 로 싣는다 | 문서(「Access Token Usage」) |
| 그 MCP 서버의 인가 서버가 준 토큰만 보낸다(MUST NOT 다른 토큰) | 금고의 `resource` 가 앱 서버 주소를 덮을 때만 보낸다. 주소가 바뀌면 보내지 않고 「다시 연결」이다 | 문서 |
| 갱신 토큰을 전송 · 저장에서 비밀로 둔다(MUST). 갱신 토큰을 기대하지 않는다 | AES-256-GCM 으로 봉인해 DB 에 둔다. 갱신 토큰이 없으면 끝날 때까지 쓰고 「다시 연결(expired)」이다 | 문서(「Refresh Tokens」 · 「Token Theft」) |
| 403 `insufficient_scope` 면 받은 범위와 도전의 범위를 합쳐 다시 인가하고(SHOULD), 다시 시도에 한도를 둔다 | 합친 범위를 `required_scope` 에 적고 「다시 연결(scope)」로 둔다. 사람이 「다시 연결하기」를 눌러야 다시 인가한다(자동으로 되풀이하지 않는다). 2026-11-06 에 바꿨다: 연결은 그대로 두고 그 도구만 막으며, 「권한 더 받기」가 받은 범위와 모자란 범위를 합쳐 다시 인가한다(아래 「범위가 모자란 도구만 막기」) | 문서(「Step-Up Authorization Flow」) |
| 401 이면 토큰을 다시 얻는다 | 한 번 갱신해 다시 호출하고, 그래도 401 이거나 갱신이 `invalid_grant` 면 「다시 연결(revoked)」 | 문서 · SDK 2.x 의 `AuthProvider.onUnauthorized` |

### 2026-07-28 과 SDK

| 확인한 것 | 근거 |
|---|---|
| 2026-07-28 은 `initialize` 를 걷고 요청마다 `_meta` 에 `io.modelcontextprotocol/protocolVersion` · `clientCapabilities`(그리고 SHOULD `clientInfo`)를 싣는다. 서버는 `server/discover` 를 꼭 갖고, 모르는 버전이면 `-32022 UnsupportedProtocolVersion`(`data.supported`)이다. `Mcp-Session-Id` · GET 흐름 · 재개가 없어졌다 | 문서(변경 기록 · 「Versioning and Compatibility」 · 「Streamable HTTP」) |
| HTTP 에서 두 시대를 함께 받는 클라이언트는 새 요청을 먼저 보내고, 400 의 몸이 새 시대의 오류가 아니면 `initialize` 로 돌아간다. POST 마다 `MCP-Protocol-Version` · `Mcp-Method` · `Mcp-Name` 머리가 있어야 한다 | 문서(「Streamable HTTP」 「Backward Compatibility」) |
| `@modelcontextprotocol/sdk` 1.32.2(2026-10-23)는 2025-11-25 까지다. README 가 「2026-07-28 은 v1 에 없고 v2 에 있다」고 적었다 | 코드(npm 의 꾸러미) |
| `@modelcontextprotocol/client` 2.4.0(2026-10-23)의 `versionNegotiation: { mode: "auto" }` 가 `server/discover` 로 두드리고, 새 시대면 요청마다 `_meta` 를, 옛 시대면 `initialize` 를 쓴다. 옛 SDK 1.x 서버(`-32601` 을 준다)에는 옛 시대로 돌아간다 | 코드 · 커널 테스트(`mcp-client.test.ts`) |
| SDK 2.x 클라이언트는 새 시대의 결과에 `resultType` 이 없으면 사용자 정의 메서드(`events/*`)의 결과라도 받지 않는다(「servers implementing protocol revision 2026-07-28 MUST include it」) | 실물에서 본 것(SDK 를 직접 호출해 봄) |
| SDK 2.x 도 능력을 zod 로 읽으며 모르는 칸(`events`)을 버린다. `server/discover` 를 결과 프레임 없이 물으면 SDK 2.x 서버가 적은 `events: {}` 가 남는다 | 실물에서 본 것 · 커널 테스트 |
| SDK 2.x 의 전송은 토큰 없이 401 이면 `UnauthorizedError`, `onUnauthorized` 가 던진 오류는 그대로, 403 `insufficient_scope` 면 (OAuth 공급자가 없을 때) `InsufficientScopeError`(`requiredScope`)를 던진다 | 실물에서 본 것 |
| Agent SDK 0.3.318 은 `@modelcontextprotocol/sdk ^1.29.0` 을 피어 의존으로 둔다. 그래서 1.x 를 걷지 못한다 | 코드(`package.json`) |
| 클로드 코드는 http MCP 서버가 401 을 주면 제 OAuth 흐름으로 「로그인 필요(needs-auth)」 상태가 된다 | 추측(세션 레일의 커넥터 상태 이름이 그 흐름을 가리킨다). 그래서 연결하지 않은 앱은 모델 길에 넘기지 않는다 |

### 본보기 앱을 SDK 2.x 서버로 옮기며 확인한 것

본보기 앱(`examples/sample-app/server.mjs`)을 `@modelcontextprotocol/sdk` 1.31.0 의 `Server` 와 `StreamableHTTPServerTransport` 에서
`@modelcontextprotocol/server` 2.4.0 의 `Server` 와 `createMcpHandler` 로 옮겼습니다(2026-11-05). 도구 열 개와 그 `_meta`, 화면 프레임 둘,
`events/*`, `/secure/mcp` 는 그대로입니다. 본보기 앱을 띄워 커널과 같은 2.x 클라이언트(`versionNegotiation: { mode: "auto" }`)와 1.x
클라이언트로 각각 호출해 보았고, 창의 e2e 로도 쟀습니다.

| 확인한 것 | 근거 |
|---|---|
| `createMcpHandler(공장)` 은 요청마다 시대를 선택한다. `_meta` 에 버전이 실린 요청은 2026-07-28 로, 버전이 없는 요청(`initialize` 로 붙는 옛 클라이언트)은 기본값인 상태 없는 옛 길(`legacy: "stateless"`)로 답하고, 두 길이 같은 공장에서 서버를 세운다 | 코드(`createMcpHandler` 의 d.ts) · 실물에서 본 것 |
| 옛 버전도 함께 받는다. 1.x 클라이언트가 `initialize` 로 2025-11-25 에 붙어 도구 · 화면 프레임 · `events/*` 를 모두 호출했다. 옛 길이 받는 버전은 `SUPPORTED_PROTOCOL_VERSIONS` 의 2024-10-07 ~ 2025-11-25 다 | 실물에서 본 것 · 코드 |
| `server/discover` 의 답에서 `supportedVersions` 는 `["2026-07-28"]` 하나뿐이다. 옛 버전을 받는다는 사실은 알리지 않고, `initialize` 로 돌아온 요청을 옛 길이 받을 뿐이다 | 실물에서 본 것 |
| 옛 길의 답은 JSON 이 아니라 SSE(`text/event-stream`)이고 GET 은 405 다. 1.x 서버는 `enableJsonResponse: true` 로 JSON 을 줬다. 옛 길의 전송은 `sessionIdGenerator: undefined` 만 넘겨 세우므로 선택할 수 없다. 1.x · 2.x 클라이언트는 둘 다 받는다 | 코드(`legacy` 의 설명) · 실물에서 본 것 |
| 사용자 정의 메서드는 `setRequestHandler(메서드, { params }, 처리기)` 의 세 인자 꼴로 건다. `params` 는 Standard Schema 여야 해서 모양을 묻지 않는 프레임을 넘겼다. 새 시대의 답에는 SDK 가 `resultType: "complete"` 를 찍으므로 커널의 2.x 클라이언트가 `events/*` 의 답을 받는다. 옛 시대의 답에는 아무것도 더하지 않는다 | 코드(`Protocol.setRequestHandler`) · 실물에서 본 것 |
| 처리기가 던진 `ProtocolError(번호, 글, 자료)` 는 두 시대 모두 같은 번호로 나간다. 명세의 몫이 아닌 -32015 · -32023 도 그대로다 | 코드(`encodeErrorCode`: 모르는 번호는 그대로 둔다) · 실물에서 본 것 |
| 능력의 모르는 칸 `events` 는 새 시대의 `server/discover` 답과 옛 시대의 `initialize` 답에 그대로 실린다. 커널이 두 시대에서 원래 모양으로 읽는 칸이 사라지지 않는다 | 실물에서 본 것 |
| 새 시대의 결과에는 SDK 가 `_meta["io.modelcontextprotocol/serverInfo"]` 를 늘 더하고, 목록 · 리소스 읽기 · `server/discover` 의 답에는 `ttlMs: 0` · `cacheScope: "private"` 를 채운다. 도구 결과에 앱이 적은 `_meta`(`sample-todo/size`)는 그대로 남는다 | 실물에서 본 것 |
| 처리기의 둘째 인자가 1.x 의 `extra.requestInfo.headers`(node 의 머리 객체)에서 2.x 의 `ctx.http.req`(웹 표준 `Request`)로 바뀌었다. 요청의 `_meta` 는 `io.modelcontextprotocol/*` 칸만 걷히고 남으므로 화면 길의 키(`os-playground/session`)는 두 시대 모두 `request.params._meta` 에서 읽고, 모델 길의 머리(`x-os-playground-*`)는 `ctx.http.req.headers` 에서 읽는다 | 코드(`ServerContext`) · 실물에서 본 것 |
| 없는 리소스는 `ResourceNotFoundError` 로 -32602(자료 `{ uri }`)다. 1.x 에서 던지던 `Error` 는 -32603 이었다. 커널은 둘 다 화면 프레임을 읽지 못한 것으로 본다 | 코드 · 실물에서 본 것 |
| `createMcpHandler` 는 웹 표준 `fetch` 모양이고 node:http 어댑터(`@modelcontextprotocol/node`)는 저장소에 없다. 본보기 앱은 node 의 요청을 `Request` 로 옮기고 답을 흘려보낸다(`bridge.mjs`). `/secure/mcp` 의 문이 몸을 먼저 읽으므로 읽은 글을 다시 싣는다 | 코드 |
| 창의 커널은 본보기 앱에 2026-07-28 로 붙는다. 화면 프레임과 화면의 도구를 호출하는 동안 본보기 앱이 센 새 시대의 수는 늘고 옛 시대의 수는 그대로다(`GET /protocols`) | e2e(`apps.spec.ts`) |

### 아직 하지 않은 것

| 하지 않은 것 | 지금 |
|---|---|
| 지켜지는 앱을 실물 클로드 코드에 붙인 녹화 | 모델 길은 커널 테스트가 `mcpServers` 의 머리로 잰다. e2e 는 녹화를 재생해 모델 길이 서버를 호출하지 않는다 |
| 2.x 로 옮긴 본보기 앱을 실물 클로드 코드로 호출한 녹화 | 앱 녹화 `20261105-024210` 은 1.x 서버(JSON 답) 시절에 떴다. 클로드 코드가 어느 버전으로 붙는지, 옛 길이면 SSE 답을 받는지는 1.x · 2.x 클라이언트로만 쟀다 |
| 실행되는 턴 안에서 끝나는 토큰 | 결정 노트의 「아직 하지 않은 것」. 키 교체하기와 서버가 여럿일 때의 갱신 잠금은 지었다(아래 「배포하면 깨지는 자리」) |
| 실물 인가 서버와의 상호 운용 | 시험용 인가 서버 둘로만 쟀다. OIDC 서버의 `application_type` 거절, 토큰 끝점의 `client_secret_*`, 실행하지 않는 갱신 토큰은 단위 테스트로만 잰다 |

## 13: 환경과 배포의 컴퓨터(샌드박스 없는 몫)

환경을 Managed Agents 의 Environment 모양으로 세우고 배포가 가리키게 했다(`docs/decisions/2026-11-05-환경은-Managed-Agents-모양을-따르고-배포가-가리킨다.md`).
실물 모델의 동작과 상관없는 일이라 녹화는 새로 뜨지 않았다.

### Managed Agents 문서에서 확인한 것

| 본 것 | 근거 |
|---|---|
| Environment 는 `id` · `name`(1~256자) · `description`(1024자까지) · `config` · `metadata` · `scope` · `created_at` · `updated_at` · `archived_at` 을 갖는다 | 문서(Create Environment) |
| `config` 는 `{ type: "cloud", packages?, networking }` 이고 `packages` 는 `apt` · `cargo` · `gem` · `go` · `npm` · `pip` 의 이름 목록이다. 여럿이면 그 알파벳 차례로 설치하고 같은 환경의 세션끼리 캐시한다 | 문서(Environments) |
| Limited 에서 `packages` 를 적고 `allow_package_managers` 가 참이 아니면 400 이다. 허용 호스트에 레지스트리를 적어도 마찬가지다 | 문서(Environments) |
| `allowed_hosts` 는 맨 호스트 이름이나 `*.example.com` 이고 스킴 · 포트 · 경로를 받지 않는다. 맨 이름은 그 호스트에만, `*.example.com` 은 하위 도메인에만 맞고 `example.com` 자체에는 맞지 않는다 | 문서(Environments) |
| Limited 에 아무것도 적지 않으면 어느 호스트도 허용하지 않는다. 막힌 요청은 막힌 호스트를 적은 403 으로 돌아온다 | 문서(Environments) |
| API 는 `networking` 을 빼면 Unrestricted 로 만들고, Console 의 만들기 양식은 Limited 에 아무것도 허용하지 않은 채로 시작한다 | 문서(Environments) |
| `allow_mcp_servers` 가 거짓이면 에이전트가 적은 MCP 서버의 호스트가 허용 호스트에 없을 때 세션 만들기가 400 이다 | 문서(Environments). 우리는 세션을 막지 않는다(로컬 어댑터는 지키지 않는다) |
| 환경에는 버전이 없다. 자주 바꾸면 어느 세션이 어떤 설정으로 실행됐는지 직접 기록하라고 한다 | 문서(Environments) |
| 보관하면 읽기 전용이고 이미 있는 세션은 계속 실행된다. 삭제하기는 가리키는 세션이 없을 때만 된다 | 문서(Environments) |
| 세션을 만들 때 `agent` 와 `environment_id` 를 함께 넘긴다. 같은 환경을 가리켜도 세션마다 샌드박스가 따로 선다 | 문서(Sessions) |

### Vercel Sandbox 로 옮길 수 있는지

13단계의 샌드박스 어댑터가 커널의 `ComputerHost`(`start` · `stop`)와 컴퓨터 한 줄(뜬 환경 · 설정 · 때 · 상태)로 옮겨지는지 Vercel 문서로
확인했다. 계정에 쓰는 일은 하지 않았다.

| 본 것 | 우리 모양으로는 | 근거 |
|---|---|---|
| `Sandbox.create({ name })` 의 샌드박스는 기본으로 지속(persistent)이고 이름으로 다시 찾는다(`Sandbox.get({ name, resume })`). 멈추면 파일 시스템을 스냅숏으로 남긴다 | 배포 번호를 이름으로 쓰면 「배포 하나에 컴퓨터 하나」가 된다. `start` 는 처음이면 `create`, 아니면 `get` 으로 이어 쓰고, `stop` 은 `sandbox.stop()` 이다 | 문서(Sandbox SDK · Persistent sandboxes) |
| `resources` 는 `vcpus` 와 `memory` 이고, 메모리는 vCPU 하나에 2048MB 로 정해진다. vCPU 는 1 이나 짝수다 | `computer.resources.vcpus` 를 그대로 넘긴다. 메모리는 선택하지 않는다 | 문서(Update a sandbox · `sandbox.memory`) |
| vCPU 의 위 끝 | 우리는 8 로 두었다 | 추측(문서에서 끝을 찾지 못했다) |
| `networkPolicy` 는 `allow-all` · `deny-all` 이나 도메인 목록(`allow`, `*.github.com` 같은 와일드카드)이다. `sandbox.update({ networkPolicy })` 는 실행되는 세션에도 바로 걸린다 | Unrestricted 는 `allow-all`, Limited 는 `allowed_hosts` 에 패키지 관리자 호스트(허용했으면 Managed Agents 의 목록)와 정의의 MCP 서버 호스트(허용했으면)를 더한 `allow` 다. 네트워크만 바뀐 「옛 설정」은 다시 띄우지 않고 고칠 수 있다 | 문서(Sandbox SDK · Firewall) |
| `*.example.com` 이 `example.com` 자체에도 맞는지 | Managed Agents 는 맞지 않는다. Vercel 의 예(`--allowed-domain "*.npmjs.org" --allowed-domain "registry.npmjs.org"`)는 둘을 함께 적는다 | 추측. 같다면 그대로, 다르면 어댑터가 맨 이름을 빼야 한다 |
| `mounts` 는 절대 경로마다 Drive 하나이고 샌드박스 하나에 넷까지다. 기본은 읽기 · 쓰기이고 `drive.snapshot()` 은 여러 샌드박스가 함께 붙이는 읽기 전용 스냅숏이다. `sandbox.update({ mounts })` 는 다음 세션부터 걸린다 | 홈은 읽기 · 쓰기 Drive, 팀 공간 · 프로젝트 공간은 스냅숏이다(결정 노트 「앱의 데이터와 에이전트의 컴퓨터와 프로젝트 드라이브의 모양」과 같다). 드라이브가 바뀐 옛 설정은 다시 띄워야 한다 | 문서(Drives · Sandbox SDK) |
| 네트워크 정책의 `transform` 은 허용한 도메인으로 가는 요청에 머리(`x-api-key` 등)를 넣는다(Pro · Enterprise) | 금고의 토큰을 샌드박스에 넣지 않고 허용한 앱의 호스트에만 싣는 길이다. `computer.app_credentials` 를 지키는 자리가 될 수 있다 | 문서(Sandbox SDK) |

### 로컬 어댑터가 하지 않는 것

| 본 것 | 근거 |
|---|---|
| 로컬 어댑터는 고용할 때 펼친 홈 폴더를 그대로 쓰고, 네트워크 · 패키지 · 자원 · 드라이브 · 금고 줄은 DB 에 적기만 한다. 에이전트는 이 서버의 프로세스로 실행되어 이 컴퓨터의 네트워크를 그대로 쓴다 | `packages/kernel/src/computers.ts` 의 `localComputers` |
| 금고 줄은 어댑터가 아니라 커널이 지킨다. 세션 · 배포에 묶인 부름은 그 설정의 금고 줄에 있는 앱의 토큰만 싣는다 | `packages/kernel/src/session-spec.ts` · `app-auth/credentials.ts` |

## 배포하면 깨지는 자리(설치한 앱 · 갱신 잠금 · 키 교체하기 · 금고 줄 · 세션의 설정)

앞선 작업들이 남긴 열린 질문 다섯을 지었습니다(2026-11-05). 실물 모델의 동작과 상관없는 일이라 녹화는 새로 뜨지 않았고, 원격 Supabase 와
Vercel 에는 붙지 않았습니다. 결정은 `docs/decisions/2026-11-05-배포한-창에서-앱이-깨지는-자리를-DB-잠금과-키-꾸러미로-막는다.md` 에
있습니다.

| 본 것 | 근거 |
|---|---|
| advisory lock 을 기다리는 동안에도 `lock_timeout` 이 듣는다. 한 연결이 `pg_advisory_xact_lock` 을 쥔 동안 다른 연결이 `lock_timeout = '500ms'` 로 같은 키를 청하면 502ms 뒤에 `canceling statement due to lock timeout` 으로 끊긴다 | 실물에서 본 것(로컬 Postgres 16) |
| 같은 DB 의 풀 둘(서버 둘)이 한 앱을 함께 잠그면 뒤의 쪽은 앞선 쪽의 트랜잭션이 끝난 뒤에 들어와 앞선 쪽이 적은 줄을 읽는다 | 계약 테스트(`postgres-store.test.ts`) |
| 시험 인가 서버는 갱신 토큰을 실행하고 지난 토큰을 내밀면 `invalid_grant` 다. 서버 둘을 흉내 낸 두 설정이 함께 401 갱신을 호출해도 인가 서버에는 한 번만 가고 연결은 「연결됨」으로 남는다 | 커널 테스트(`app-auth/connect.test.ts`) |
| jiti 2.7.0 은 확장자 없는 상대 import 로 짜인 TypeScript 워크스페이스(커널 · DB)를 그대로 읽는다. 키 교체하기 스크립트가 이것으로 커널을 호출한다 | 실물에서 본 것 |
| node 22 의 `--experimental-strip-types` 로는 커널을 읽지 못한다. 커널의 상대 import 에 확장자가 없다 | 추측(node 의 ESM 규칙). 돌려 보지 않았다 |

## 12: 조직 레일 · 로그인

로그인과 조직 여럿을 지으려고 Next 16 의 문서 · Supabase 문서 · `@supabase/ssr` 의 코드 · Playwright 의 코드를 읽었습니다(2026-11-05). 원격 Supabase 에는
붙지 않았고, Supabase 어댑터는 지은 키 쌍으로 서명한 토큰과 쿠키로만 쟀습니다. 실물 모델과 상관없는 일이라 녹화는 새로 뜨지 않았습니다. 결정은
`docs/decisions/2026-11-05-행위자는-요청마다-경계에서-넘기고-조직은-쿠키에-둔다.md` 에 있습니다.

### 확인한 것

| 본 것 | 근거 |
|---|---|
| Next 16 의 프록시(옛 미들웨어)는 기본이 Node 실행 환경이고, 인증에는 쿠키만 보는 낙관적 확인을 권한다. 미리 읽기마다 돌아서 DB 를 읽지 말라고 한다 | 문서(`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md` · `02-guides/authentication.md`) |
| 프록시는 rewrites(`beforeFiles`)보다 먼저 실행된다. 그래서 샌드박스 출처의 요청도 프록시를 지나므로 호스트로 걸러 보낸다 | 문서(프록시의 실행 턴) · 추측(빌드에서 확인하지 않고 문서의 턴만 따랐다) |
| Supabase 의 JWKS 는 `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json` 이고 비대칭 키(ES256 권장 · RS256)만 내준다. 가장자리가 10분 담는다 | 문서(「JWT Signing Keys」 · 「JWTs」) |
| 접근 토큰의 칸: `iss` 는 `https://<ref>.supabase.co/auth/v1`, 로그인한 사람의 `aud` · `role` 은 `authenticated`, `sub` 는 사람의 uuid. `user_metadata` 는 사람이 고칠 수 있어 판정에 쓰지 않는다 | 문서(「JWT Claims Reference」 · Supabase 스킬의 보안 점검표) |
| `@supabase/ssr` 의 세션 쿠키는 `sb-<ref>-auth-token` 이고, 3180자를 넘으면 `.0` · `.1` 로 나뉘며, 값은 `base64-` 와 세션 JSON 의 base64url 이다 | 코드(`@supabase/ssr` 0.12.7 의 `cookies.js` · `utils/chunker.js`) |
| Playwright 의 `request` 기본 장치도 프로젝트의 `storageState` 를 싣는다. 그래서 e2e 의 창구 부름도 로그인한 상태로 실행된다 | 코드(`playwright/lib/index.js` 의 `runBeforeCreateRequestContext`) |

### 하지 않은 것

| 하지 않은 것 | 지금 |
|---|---|
| Supabase 의 로그인 화면 · 토큰 새로 고침 · 실물 프로젝트와의 상호 운용 | 서버는 쿠키를 확인만 한다. 이메일과 비밀번호로 들이는 창구는 Supabase 어댑터에서 501 이다 |
| 설치한 앱의 표 | 지었다. DB 의 표 `app_installation` 이고 지난 파일은 처음 읽을 때 옮긴다(아래 「배포하면 깨지는 자리」) |
| 조직 만들기 · 초대 · 구성원 제거하기 | 12c 에서 지었다(아래) |
| 채널의 공개 여부 · DM 의 소유자 | 12b 에서 더했다(아래) |

## 12b: 조직 안의 채널 접근

채널의 공개 · 비공개, DM 의 주인, 대화를 보는 사람의 범위, 범위별 기억을 지었습니다(2026-11-05). 결정과 「만들며 더 정한 것(12b)」은
`docs/decisions/2026-11-05-조직-안의-채널은-공개와-비공개로-나누고-DM-은-그-사람-것이며-에이전트는-보는-사람의-범위-안에서만-꺼낸다.md` 에 있습니다.
실물 녹화는 새로 뜨지 않았습니다. 범위 밖 채널을 읽으려는 장면은 모델이 무엇을 선택하든 처리기가 같은 답을 내는 자리라, 커널 테스트가 처리기를
그 세션의 자격으로 바로 호출해 잽니다(`packages/kernel/src/system-tools/audience.test.ts`).

| 본 것 | 근거 |
|---|---|
| 같은 조직의 동료에게 비공개 팀 · 남의 DM · 남의 최근 세션은 목록에 없고 상세는 404 다. 공개 팀에서는 입력칸 대신 「채널에 참여」 막대가 서고, 들어오면 입력칸이 선다 | e2e(`apps/shell/e2e/channel-access.spec.ts`) · 화면(로컬 빌드에서 띄워 봤다) |
| 나가 시작한 턴의 승인 카드는 동료에게 「나 님의 승인을 기다리고 있어요.」로만 서고, 서버도 `not-starter` 로 막는다 | e2e · 커널 테스트(`approvals.test.ts`) |
| 클로드 코드가 자동 메모리 자리(`autoMemoryDirectory`)를 범위의 폴더로 바꿔 받아도 그 자리의 `MEMORY.md` 를 읽는다 | 추측. 자리의 이름만 바뀌었고 SDK 선택은 그대로라 같을 것으로 본다. 실물로 확인하지 않았다 |
| 읽기 전용(0444)으로 펼친 다른 범위의 기억을 모델이 시스템 프롬프트의 안내만 보고 찾아 읽는지 | 추측. 실물로 확인하지 않았다. 이 창의 커널은 root 로 실행되어 파일의 권한 비트가 쓰기를 막지 못한다. 막는 것은 턴 뒤에 쓰는 범위의 폴더만 적는 규칙이다 |

### 12b 에서 하지 않은 것

| 하지 않은 것 | 지금 |
|---|---|
| 범위마다 홈 · 컴퓨터 나누기 | 홈은 배포마다 하나다. 기억 밖의 파일은 범위로 나뉘지 않고, 같은 배포의 두 턴이 다른 범위로 동시에 실행되면 서로의 기억 폴더를 삭제한다 |
| 쓰는 쪽으로 새는 길 막기 | 막았다(아래 「12b 의 쓰기 쪽 · 승인 · 실행한 턴 · 세션의 환경」) |
| 공개 여부 바꾸기 · 채널에서 나가기 · 프로젝트의 초대한 이 제거하기 | 연산도 화면도 없다 |
| 조직 소유자의 열람 | 지금 규칙 그대로 모두 본다 |

## 7c: 앱 스토어(커넥터 등록부 · 묶음 · 심사 · 스토어)

OpenAI Plugins · Anthropic 디렉터리 · MCP Registry 와 공개 MCP 서버 아홉의 문서를 2026-11-05 에 읽고 지었습니다. 결정은
`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md` 에, 리서치의 표는 앱 스토어 계획 아티팩트에 있습니다.

| 확인한 것 | 근거 |
|---|---|
| ChatGPT 는 「Add custom MCP server」로 연결을 만들면 번호(`plugin_asdk_app_…`)가 서고, 플러그인 묶음(`plugin.json` · `mcp.json` · `skills/`)을 ZIP 으로 올려 낸다. 저장소는 묻지 않는다 | 문서(developers.openai.com/plugins/build/plugins · deploy/submission) |
| ChatGPT 의 제출은 서버를 이을 때 `/.well-known/openai-apps-challenge` 의 도메인 도전, 성공 5 · 실패 3 테스트 케이스 · 영상 · 리뷰 계정을 받는다. 게시한 MCP 도구는 하루 한 번 스캔해 걸린 새 도구를 보류한다 | 문서(deploy/submission · deploy/app-review) |
| Claude 디렉터리의 플러그인 번들은 GitHub 저장소이고 게시 전에 공개여야 한다. 커넥터는 주소만으로 내고 슬러그는 게시 뒤 영구다 | 문서(claude.com/docs/plugins/submit · connectors/building/submission) |
| Agent SDK 0.3.318 의 `plugins` 는 `{ type: "local", path, skipMcpDiscovery? }` 이고, `skipMcpDiscovery` 면 스킬 · 훅 · 에이전트만 읽고 MCP 는 읽지 않는다 | 코드(`node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts` 의 `SdkPluginConfig`) |
| 버셀 MCP 는 CIMD 이거나 버셀이 검토한 클라이언트만 받는다. 수파베이스 · 리니어는 동적 등록과 Bearer 키를 함께 받는다 | 문서(vercel.com/docs/agent-resources/vercel-mcp · supabase.com · linear.app/docs/mcp) |

| 아직 열린 것 | 지금 |
|---|---|
| SDK 가 `skipMcpDiscovery` 플러그인 폴더의 스킬을 실물 세션에서 읽는지 | 추측. 커널 테스트는 폴더와 SDK 선택까지만 잰다 |
| 보류한 도구를 `disallowedTools` 로 막으면 모델이 그 도구를 보지 못하는지 | 추측. SDK 의 이름 규칙(`mcp__<앱>__<도구>`)을 따랐다 |
| 운영 카탈로그의 커넥터를 실물로 연결해 본 녹화 | 없다. e2e 는 바깥에 닿지 않아 키 넣기로만 잰다 |
| 깃허브가 PKCE 공개 클라이언트를 받는지 · 피그마 · 허브스팟 · 아틀라시안 · 세일즈포스의 주소와 등록 방식 | 확인하지 못해 카탈로그에서 뺐거나 키 넣기만 열었다 |
## 12c: 조직 만들기 · 초대 · 구성원 제거하기

조직 만들기, 이메일에 묶인 초대 링크, 구성원 제거하기와 역할을 지었습니다(2026-11-05). 결정은
`docs/decisions/2026-11-05-조직은-사람이-세우고-초대는-이메일에-묶인-링크로-하며-뺀-사람은-다음-요청부터-막는다.md` 에 있습니다. 실물 모델과
상관없는 일이라 녹화는 새로 뜨지 않았고, 메일은 보내지 않았습니다.

| 본 것 | 근거 |
|---|---|
| 나가 레일의 「+」로 만든 조직에서 초대 링크를 만들고, 로그인하지 않은 동료가 링크에서 계정을 만들면 그 조직이 레일에 선다. 나가 동료를 빼면 동료의 다음 화면은 온보딩(`/welcome`)이고 `/api/me` 는 403 이다 | e2e(`apps/shell/e2e/org-membership.spec.ts`) |
| Postgres 에서 구성원 행을 삭제하면 그 사람이 남긴 채널 메시지 · 끝낸 스레드가 `on delete cascade` 로 함께 삭제된다. 그래서 뺀 때(`removed_at`)를 적는다 | 마이그레이션(`20261105500100_channel_messages.sql` · `20261105950000_thread_closure.sql`) · 계약 테스트(뺀 뒤에도 메시지 · 끝낸 스레드가 남는다) |
| 블록의 확인 창(`AlertDialogAction`)은 누른다고 저절로 닫히지 않는다. 열린 창이 뒤의 오류 글을 가린다 | e2e 의 실패 사진(마지막 소유자를 빼지 못한 이유가 창 뒤에 섰다) |
| 로컬 어댑터의 세션 쿠키에는 이메일이 없다. 초대를 받는 사람의 이메일은 DB 의 계정에서 읽는다 | 코드(`packages/kernel/src/auth/local.ts` 의 `readSession`) |
| 클라이언트의 Supabase 가입과 링크를 다시 여는 길이 실제로 맞물리는지 | 추측. Supabase 어댑터는 서버가 계정을 만들지 않는다는 전제만 두었다. 원격에 붙지 않았다 |

## 12b 의 쓰기 쪽 · 승인 · 실행한 턴 · 세션의 환경

앞선 작업들이 남긴 구멍을 막았습니다(2026-11-05). 실물 모델은 호출하지 않았고 녹화도 새로 뜨지 않았습니다. 판정은 모델이 무엇을 선택하든 처리기가
같은 답을 내는 자리라 커널 테스트가 처리기를 그 세션의 자격으로 바로 호출해 잽니다. 결정은 12b 노트 · 채널 컨텍스트 노트 · 배포한 창 노트 · 드라이브 v0 노트의
「만들며 더 정한 것」 · 「다시 정한 것」에 있습니다.

| 본 것 | 근거 |
|---|---|
| 비공개 채널의 스레드에서 실행되는 팀장의 턴이 공개 채널에 `thread.open` · `thread.send` · `summary.update` 를 호출하면 해요체로 거절되고 본문에 메시지가 서지 않는다 | 커널 테스트(`system-tools/audience-write.test.ts`) |
| 비공개 채널의 턴은 공개 채널의 공간에 `drive.write` 하지 못하고, 공간 목록에도 그 공간이 쓸 수 없다고 선다. 그 세션에서 호출된 앱의 쓰기도 같다. DM 은 2026-11-06 에 사람에게 묻게 바뀌었다(아래) | 커널 테스트 |
| 팀원 에이전트가 자기 팀 공간에 쓴다. 실물에서 리서처의 `drive_write` 가 팀 공간에서 거절되어 홈 폴더에 쓴 일을 고쳤다 | 사람이 본 실물 · 도메인 테스트(`drive.test.ts`) |
| 팀장의 채널 세션에서 사람이 채널에 남긴 말로 시작한 턴은 그 사람만 승인한다 | 커널 테스트(`approvals.test.ts`) |
| 알림으로 실행한 채널 세션의 턴이 지난 턴의 모델 · 노력 · 권한 방식을 `user.said` 에 적고 그대로 쓴다 | 커널 테스트(`channel-session.test.ts`). 실물에서 그 모델로 캐시가 맞는지는 확인하지 않았다(추측) |
| 정의의 `model.id`(SDK 의 이름)는 입력칸 목록의 키로 옮겨 넘긴다. 목록에 없는 이름이면 모델을 비워 커널의 기본 모델로 실행된다 | 코드(`turn-options.ts` · `real.ts` 의 `sdkOptions`: 선택할 것의 모델은 목록의 키이고, 모르는 키는 기본 모델이 된다) |

## DM 에서 더 넓은 자리에 쓰기 · 「지금 실행」(2026-11-06)

사람이 다시 정한 둘을 지었습니다. DM 의 에이전트가 더 넓은 자리에 쓰려 하면 DM 을 연 사람에게 묻고, 「지금 실행」으로 연 세션은 배포의 실행으로 셈합니다.
결정과 「만들며 더 정한 것」은 12b 노트에 있습니다.

| 본 것 | 근거 |
|---|---|
| 권한 방식이 「자동」이어도 PreToolUse 훅이 「묻기」로 돌려보내면 SDK 가 `canUseTool` 을 호출한다. 마케팅 팀원 카피를 DM 으로 호출해 팀 공간에 메모를 써 달라고 하자 `drive_list`(규칙으로 허용) 뒤 `drive_write` 하나만 사람에게 물었고, 허락하자 처리기가 버전 1 을 썼다. 결정의 출처는 `user_temporary` 였다 | 녹화 `20261106-005657`(Haiku · 낮음 · 자동, $0.0038) · `system-tools/widening-recorded.test.ts` |
| 모델은 공간 목록의 `writable: true` · `asks: true` 를 보고 묻는 공간에 바로 썼다. 묻는다는 표시를 설명에 따로 적지 않아도 실행됐다 | 녹화 `20261106-005657` |
| 클로드 코드는 MCP 도구를 호출할 때 `_meta` 에 `claudecode/toolUseId` 로 도구 호출의 번호를 싣는다. 허락은 이 번호가 아니라 도구 이름과 확인한 입력으로 맞췄다. 우리 것이 아닌 이름이라 버전이 바뀌면 사라질 수 있어서다 | SDK 0.3.318 에 묶인 CLI 의 코드 |
| 재생에서는 녹화의 승인 카드가 녹화를 뜬 날의 공간 이름으로 서고, 허락해도 지금의 DB 에는 쓰지 않는다 | e2e(`apps/shell/e2e/widening.spec.ts`) |
| 「지금 실행」으로 연 세션은 연 사람이 없어 조직의 누구나 보고, 앱 화면이 배포가 초대받은 프로젝트 공간에 쓰며 앱의 기억은 조직 공개 범위에 적힌다 | 커널 테스트(`wake.test.ts` · `system-tools/audience-write.test.ts`) · e2e(`app-permissions.spec.ts`) |
| DM 의 에이전트가 파일 도구로 읽기 전용 기억 폴더(조직 공개 · 비공개 채널)에 쓰려 할 때 훅이 묻고, 허락한 파일 하나만 그 범위에 적힌다 | 커널 테스트(`widening.test.ts`). 실물에서 모델이 그 폴더에 쓰려 하는 장면은 뜨지 않았다(추측) |
| 「모든 권한 허용」(`bypassPermissions`)에서도 훅의 「묻기」가 사람에게 가는지 | 추측. 실물로 보지 않았다. 가지 않으면 처리기가 허락을 찾지 못해 지금처럼 거절한다 |

## 드라이브의 바이트(Supabase Storage)

드라이브 파일의 바이트를 글 칸에서 꺼내 바이트 저장소에 두었습니다(2026-11-05). 결정은
`docs/decisions/2026-11-05-드라이브의-바이트는-바이트-저장소에-두고-DB는-자리만-든다.md` 에 있습니다. 원격 Supabase 에는 붙지 않았고, Storage 어댑터는
REST 를 흉내 낸 `fetch` 로만 쟀습니다. 문서는 2026-11-05 에 읽었습니다.

| 본 것 | 근거 |
|---|---|
| 표준 올리기는 `POST /storage/v1/object/<버킷>/<경로>` 이고, 6MB 를 넘는 파일은 재개할 수 있는 올리기(TUS)를 권한다 | 문서(Storage · Standard Uploads) |
| 있는 경로에 올리면 기본으로 400 「Asset Already Exists」이고, 덮어쓰려면 `x-upsert: true` 를 준다. 덮어쓰면 CDN 에 낡은 내용이 남을 수 있어 새 경로에 두기를 권한다 | 문서(Standard Uploads · Overwriting files) |
| 형식은 확장자로 짐작하고, 올릴 때 `Content-Type` 으로 정할 수 있다 | 문서(Standard Uploads · Content type) |
| 비공개 버킷의 객체는 서명한 주소나 `GET /object/authenticated/<버킷>/<경로>` 로만 받는다. 서명한 주소는 `POST /object/sign/<버킷>/<경로>` 에 `{ expiresIn }` 을 보내 `{ signedURL }`(`/object/sign/…?token=`)로 받는다 | 문서(Serving assets · Private buckets), storage 서버의 `getSignedURL.ts` |
| 서명한 주소는 하나만 거둘 수 없다. 객체를 삭제하거나 옮기거나, 서명 키를 교체해야 한다 | 문서(Serving assets · Revoke signed URLs) |
| `?download=<이름>` 을 붙이면 그 이름으로 다운로드하게 한다 | 문서(Serving assets · Downloading) |
| 서버 키는 Storage 의 RLS 를 모두 지나친다. 정책이 없으면 그 밖의 길은 올리기도 받기도 못 한다 | 문서(Storage Access Control) |
| 삭제하기는 늘 Storage API 로 한다. `storage.objects` 를 SQL 로 삭제하면 바이트가 남아 요금이 나온다. `DELETE /object/<버킷>/<경로>` | 문서(Delete Objects · The Storage Schema), storage 서버의 `deleteObject.ts` |
| 객체 이름은 영숫자와 `_ - . ' ,` 와 몇몇 기호 · 공백만 받는다. 한글 경로는 이름에 넣지 못한다 | 문서(Storage upload limits · File name restrictions) |
| 파일 하나의 상한은 Free 가 50MB, Pro 부터 500GB 까지 정할 수 있고, 버킷마다 더 낮게 둘 수 있다 | 문서(Storage upload limits) |
| 새 키(`sb_secret_…`)는 JWT 가 아니라서 `apikey` 머리에 싣는다. `Authorization: Bearer` 로 보내면 JWT 로 읽으려다 실패한다 | 문서(API keys) |
| 없는 객체를 받으면 400 과 본문의 `statusCode: "404"` · `not_found` 로 답하기도 한다 | 추측(storage 서버의 오류 모양). 어댑터는 404 와 이 모양을 함께 없는 것으로 본다 |
| Vercel 함수의 요청 본문과 응답 본문은 4.5MB 까지이고, 넘으면 413 `FUNCTION_PAYLOAD_TOO_LARGE` 다. 그래서 창을 지나는 올리기와 로컬 받기의 상한을 4MB 로 두었다 | 문서(Vercel Functions · Limitations · Request body size) |
| 바이트 저장소 전의 버전은 처음 읽힐 때 옮겨지고, 저장소가 닫혀 있어도 그 글로 읽힌다. 옮기는 스크립트는 다시 실행해도 할 일이 없다 | 테스트(`packages/kernel/src/drive-bytes.test.ts`), 로컬 Postgres 에 지난 줄을 지어 넣고 `scripts/move-drive-bytes.mjs` 를 두 번 실행했다(옮김 1 → 0) |
| 그림을 올리면 창에서 미리 보이고, PDF 는 `attachment` 와 `application/octet-stream` 으로만 받는다 | e2e(`apps/shell/e2e/drive.spec.ts`) |
| PDF · DOCX · PPTX · XLSX 는 출처 없는 프레임(`sandbox allow-scripts`, 출처 `"null"`)에서 pdf.js · docx-preview · 직접 읽은 PPTX · XLSX 로 그려지고, 지난 버전도 그 버전의 바이트로 미리 보이며, 그리지 못한 버전(망가진 PDF)은 「미리 볼 수 없는 파일이에요」로 넘어간다 | e2e(`apps/shell/e2e/drive.spec.ts`) · 화면 사진(2026-11-06) |
| pdf.js 6 은 출처 없는 프레임에서 워커를 띄우지 못해도 `globalThis.pdfjsWorker` 에 처리기를 두면 문서 안에서 실행된다. Next 의 정적 쪽도 출처 없는 프레임에서 `script-src 'self'` 로 뜬다(CSP 의 `'self'` 는 주소의 출처로 견준다) | e2e · 프로덕션 빌드(`next start`)에서 확인 |
| 개발 서버(`next dev`)는 출처가 `null` 인 웹소켓을 막아 프레임 안의 HMR 은 붙지 않는다. 정적 조각은 Referer 의 호스트(`localhost`)로 지나간다 | Next 16.3.4 의 `block-cross-site-dev.js` 를 읽었다. 프레임이 뜨는 것은 개발 서버로 재지 않았다 |
| Chromium 은 sandbox 프레임 안에서 내장 PDF 보기를 띄우지 않고, 헤드리스 Chromium 에는 PDF 보기가 없다 | 추측(알려진 동작). 이번에 재지 않았다 |
| 이 컴퓨터의 LibreOffice 는 313MB(`/usr/lib/libreoffice`)라 Vercel 함수의 묶음 상한(압축 전 250MB)을 넘는다 | 잰 것(`du`) · 문서(Vercel Functions Limitations, 상한은 기억에 기댔고 이번 검색으로 다시 찾지 못했다) |

## 앱의 자격 증명과 청중(내 연결 · 채널의 신원)

앱의 토큰을 대화가 열린 자리(청중)의 줄에서 꺼내고, 비공개 채널은 서명한 증서로 토큰을 받게 했습니다(2026-11-06). 채널의 신원 증서는 같은 날 걷고
아래 「에이전트 계정」으로 바꿨습니다. 아래 표의 증서 두 줄은 걷기 전의 기록입니다. 결정과 「만들며 더 정한 것」은
`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md` 에 있습니다. 실물 녹화는 새로 뜨지 않았습니다.
모델 길은 토큰을 `mcpServers` 머리로 싣는 자리라 커널 테스트가 그 머리를 바로 잽니다.

| 본 것 | 근거 |
|---|---|
| DM 의 턴은 그 사람이 맺은 줄을 싣고 남의 DM · 채널에는 싣지 않으며, 비공개 채널은 그 채널의 줄, 없으면 조직 전체 줄을 싣는다 | 커널 테스트(`app-credential-holder.test.ts`) |
| 두 사람이 함께 흐름을 열어도 콜백은 state 가 맞는 사람의 줄을 잇고, 남이 받은 콜백은 잇지 않는다 | 커널 테스트 |
| 김 · 이 변호사가 든 비공개 채널의 턴은 증서로 받은 토큰으로 둘 다 볼 수 있는 카드만 받고, 한 사람이 연결하지 않았으면 아무것도 받지 않는다 | 커널 테스트(`app-identity.test.ts`, 걷었다) |
| 본보기 앱의 인가 서버가 증서를 한 번 받고, 같은 증서 · 다른 받는 이는 400 으로 거절하며, 받은 토큰으로 `/secure/mcp` 가 열린다 | 손으로 실행한 확인(믿는 발급자를 임시 JWKS 서버로 세웠다) |
| 「내 연결」에서 맺은 연결로 녹화의 화면이 서고, 설치한 앱의 카드는 「조직 전체 · 연결 안 됨」, 비공개 팀의 「연결」 탭도 「연결 안 됨」이다 | e2e(`app-oauth.spec.ts`) · 화면 사진 |
| Claude 앱이 커넥터를 사람마다 연결하는지, 팀이나 프로젝트 단위의 연결이 있는지 | 추측. 실물 화면 사진이 없다. 지금 화면의 자리와 글은 추측이다 |

### 하지 않은 것

| 하지 않은 것 | 지금 |
|---|---|
| 상대 앱의 설정 화면(`settings`) · 접근 요청 도구 | 매니페스트에 칸도 없다 |
| 본보기 앱의 카드를 교집합으로 거르기 | 증서의 구성원을 시험의 손잡이에 남기기만 한다 |
| 세션 사이드 패널의 커넥터에 주인 적기 | 녹화의 MCP 서버 상태만 보인다 |
| 에이전트 이메일을 증서의 `sub` 로 | 채널의 주소를 쓴다 |

## 에이전트 계정(소유자가 앱에 등록한다)

에이전트가 앱 안에서 다른 사람의 계정처럼 서게 했습니다(2026-11-06). 조직 소유자가 「내 연결」로 맺은 자기 토큰으로 배포를 앱에 등록하고(RFC 7591),
배포는 우리 키로 서명한 증서로 토큰을 받으며(MCP OAuth Client Credentials 확장), 권한은 앱의 화면에서 정합니다. 결정은
`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`, 앱을 만드는 쪽에 내놓는 규약은 `docs/developers/에이전트-계정.md` 에
있습니다. 이 길은 모델 없이 커널이 토큰을 받는 자리라 녹화를 새로 뜨지 않았습니다.

| 본 것 | 근거 |
|---|---|
| 소유자가 연결할 때는 등록 범위를 함께 청하고, 등록은 소유자의 토큰을 처음 접근 토큰으로 실어 이름과 `jwks_uri` 만 보내며, 앱은 그 배포를 소유자의 에이전트로 세운다. 구성원은 등록하지 못하고, 등록 범위가 없는 연결로는 등록하지 않는다 | 커널 테스트(`app-agent-accounts.test.ts`) |
| 채널의 턴은 사람의 연결 없이 그 배포의 서명으로 토큰을 받아 앱이 그 에이전트에게 배정한 카드만 받는다. DM 은 그 배포와 나눠도 그 사람의 연결을 쓴다 | 커널 테스트 |
| 받아 둔 토큰은 끝나기 전까지 다시 쓰고, 앱이 401 로 거절하면 갱신 토큰 없이 다시 서명해 받는다. 앱이 등록을 삭제했으면 「다시 등록」이 되고 채널의 줄로 내려가지 않는다 | 커널 테스트 |
| 거두기 · 배포 보관 · 앱 삭제하기가 앱의 등록을 관리 토큰으로 삭제한다(RFC 7592) | 커널 테스트 |
| 「내 연결」에서 「등록 권한 주기」 → 동의 화면의 등록 안내 → 등록하기 → 본보기 앱의 권한 화면에서 「카드 보기」 → 「권한 확인」이 창의 공개 키로 확인된 토큰의 범위(`cards.read`)를 보이고, 거두면 앱에서도 빠진다 | e2e(`app-oauth.spec.ts`) · 화면 사진 |
| 프로덕션 빌드는 서명 키가 없으면 등록하지 않는다(`keys`). e2e 는 띄울 때마다 새 키를 지어 넘긴다 | `playwright.config.ts` |
| 실제 SaaS 가 「사람의 토큰으로 등록한 클라이언트는 그 사람의 에이전트다」를 받는지 | 추측. 받는 곳을 아직 찾지 못했다. MCP 의 Client Credentials 확장은 클라이언트를 미리 등록한다고만 적는다 |
| 증서의 `aud` 를 토큰 끝점만 받는 인가 서버가 있는지 | 추측. 우리는 issuer 를 적고 본보기 앱은 둘 다 받는다 |

### 하지 않은 것

| 하지 않은 것 | 지금 |
|---|---|
| 슈퍼 에이전트(등록 범위를 받은 에이전트가 다른 배포를 등록하는 도구) | 판정은 토큰의 범위로만 해서 막지 않았다. 도구와 승인은 없다 |
| 새 배포를 자동으로 등록하기 | 배포마다 「등록하기」를 누른다 |
| 채널의 「연결」 창에 그 채널의 코디네이터가 쓰는 에이전트 계정 보이기 | 「내 연결」에서만 보인다 |
| 조직마다 서명 키 나누기 | 창 하나에 키 하나다 |

## 드라이브 파일의 공유

파일을 공간 하나가 소유하고 다른 공간에 「보기」나 「고치기」로 공유하게 했습니다(2026-11-06). 결정과 만들며 더 정한 것은
`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md` 에 있습니다. 공유는 사람만 하므로 실물 모델로 확인할 장면이
없어 녹화는 새로 뜨지 않았습니다.

| 본 것 | 근거 |
|---|---|
| 비공개 팀의 파일을 공개 프로젝트에 보기로 공유하면, 그 프로젝트에 들어온 동료가 드라이브와 채널의 「파일 및 링크」에서 읽지만 「고치기」가 서지 않고 창구도 403 이며, 거두면 목록에서 사라지고 404 다 | e2e(`apps/shell/e2e/drive-share.spec.ts`) |
| 파일을 삭제하면 공유가 함께 빠지고, 팀 · 프로젝트의 행을 삭제하면 공간을 거쳐 공유도 삭제된다 | 테스트(로컬 Postgres 16, `packages/store/src/postgres-store.test.ts`), 계약(`contract-drive-shares.ts`) |
| 에이전트는 공유받은 공간을 거쳐 그 파일을 읽고, 대화를 보는 사람이 그 공간을 보지 못하면 꺼내지 않는다. 비공개 프로젝트의 대화는 비공개 팀의 파일을 고치지 못하고, 공개 프로젝트의 대화는 고친다 | 테스트(`packages/kernel/src/system-tools/drive-shares.test.ts`). 모델이 `shared.space` 를 보고 주인 공간의 번호로 호출하는지는 실물로 확인하지 않았다(추측) |
| 공유 대화 상자의 모양(공간 · 권한 선택하기, 공유한 공간과 「거두기」)과 「공유받은 파일」의 자리 | 추측. 실물 앱에 드라이브가 없어 따라 만들 화면 사진이 없다 |
| 파일을 관리하는 사람은 자기가 볼 수 없게 된 대상 공간의 공유도 목록에서 보고 공유의 번호로 거둔다. 그 공간의 이름과 번호는 화면과 창구의 답에 서지 않는다 | 테스트(`packages/kernel/src/drive-shares.test.ts`, 도메인 `drive-share.test.ts`). 「볼 수 없는 공간」 줄의 모양은 e2e 로 재지 않았다(추측) |
| `channel.search` 는 채널 공간의 파일과 그 공간에 공유받은 파일을 경로로 찾아 주인 공간의 번호와 함께 돌려주고, 스레드 · 채널 세션의 브리핑은 공유받은 파일을 따로 싣는다. 공개 프로젝트의 대화는 비공개 프로젝트에 공유받은 파일을 찾지 못한다 | 테스트(`packages/kernel/src/channel-shared-files.test.ts`). 모델이 그 줄을 보고 주인 공간의 번호로 여는지는 실물로 확인하지 않았다(추측) |
| 브리핑은 공유받은 파일이 많거나 스레드 · 알림이 길어도 어림 4천 토큰을 넘지 않고, 넘치면 공유받은 파일 목록부터 줄인다 | 테스트(`packages/agents/src/channel-briefing.test.ts` · `channel-session-briefing.test.ts`) |

## 팀 템플릿의 목적(2026-11-06)

템플릿이 팀과 프로젝트의 목적을 담고, 넣을 때 채울 칸을 넣게 했습니다. 결정은 `docs/decisions/2026-11-05-팀-템플릿-v0-의-모양.md` 「만들며 더 정한 것:
템플릿이 팀의 목적을 담는다」에 있습니다. 모델이 끼지 않는 일이라 녹화는 새로 뜨지 않았습니다.

| 본 것 | 근거 |
|---|---|
| 팀에서 뽑은 템플릿은 그 팀의 목적을 담고, 목적이 빈 팀의 초안에는 목적 칸이 없다 | 테스트(`packages/kernel/src/templates.test.ts`), e2e(`templates.spec.ts`) |
| 넣으면 만든 팀과 그 템플릿으로 연 프로젝트의 목적이 칸을 채운 글로 선다. 목적 없는 지난 버전도 넣어지고 목적은 빈 글이다 | 테스트(`templates.test.ts` · `template-plan.test.ts`), e2e |
| 칸을 채워 200자를 넘으면 계획 보기의 고칠 곳에 「일반 · 목적」으로 서고 「넣기」가 꺼지며, 넣기 창구도 아무것도 만들지 않는다 | 테스트(`templates.test.ts`), e2e |
| 목적이 든 템플릿이 메모리 · 파일 · Postgres DB 를 그대로 오간다(본보기 팀의 목적으로 계약이 잰다) | 테스트(로컬 Postgres 16, `contract-templates.ts`) |
| 템플릿 상세의 「목적」 칸 자리와 계획 보기 「팀」의 목적 줄 | 추측. 실물 앱에 팀 템플릿 화면이 없다 |

## ChatGPT Apps SDK 와 견준 빈자리(2026-11-06)

정본은 OpenAI 의 레퍼런스(`developers.openai.com/apps-sdk/reference`)이고, 2026-11-06 에 다시 읽었습니다. `build/auth` · `build/state-management` 도
함께 읽었습니다. 근거가 **문서**인 줄은 그 문서에서 읽은 것이고, **e2e** · **테스트**는 이 저장소에서 잰 것이며, **추측**은 아직 확인하지 못한 것입니다.
결정은 `docs/decisions/2026-11-06-ChatGPT-확장의-칸은-표준을-먼저-읽고-힌트는-판정에-쓰지-않는다.md` 에 적었습니다.

| 무엇 | 본 것 | 근거 |
|---|---|---|
| `openai/visibility` | `"public"`(기본) · `"private"` 이고 옛 이름이다. 새 앱은 `ui.visibility` 를 쓰라고 한다 | 문서 |
| `openai/widgetSessionId` | 호스트가 짓는 「마운트한 화면 하나의 번호」이고 내릴 때까지 같다. 도구 결과의 `_meta` 에 실려 화면에만 간다 | 문서 · e2e |
| `mcp/www_authenticate` | 오류 결과의 `_meta` 에 RFC 7235 도전을 글 하나나 배열로 싣는다. `error` 와 `error_description` 을 함께 싣고, 문서의 예는 토큰이 없을 때도 `insufficient_scope` 를 쓴다. 메타데이터(`securitySchemes` · PRM)와 이 도전이 함께 있어야 ChatGPT 가 연결 화면을 띄운다 | 문서 |
| `securitySchemes` | 도구마다 `noauth` · `oauth2`(범위)를 적는다. 둘 다 적으면 익명으로 시작하고 연결하면 더 한다. 적지 않으면 서버의 기본을 따른다. `_meta.securitySchemes` 는 옛 클라이언트를 위한 거울이다 | 문서 |
| SDK 가 맨 위 `securitySchemes` 를 버린다 | `@modelcontextprotocol/client` 2.4.0 의 도구 프레임이 `z.object` 라 모르는 칸을 걷는다. 그래서 `_meta` 의 거울을 읽는다 | 테스트(`chatgpt-tools.test.ts`) · SDK 소스 |
| `openai/profile` | 꼭 `true` 여야 하고(글 · 수 · null 은 아니다) 읽기 전용이어야 한다. 답은 `id`(필수) · `name` · `email` · `nickname` 이고 `outputSchema` 를 적는다. 모델에게 숨기라는 말은 없다 | 문서 |
| 호출의 힌트 | `openai/subject`(익명 사용자) · `openai/session`(익명 대화) · `openai/organization` · `openai/userLocation`(`city` · `region` · `country` · `timezone` · 좌표). 힌트이고 판정에 쓰지 말라고 한다 | 문서 |
| 화면 상태의 모양 | `modelContent`(모델이 보는 글 · JSON) · `privateContent`(화면만) · `imageIds`(다음 턴에 모델이 받는 파일 번호). 번호는 올렸거나 선택했거나 도구가 주고받은 파일만 된다 | 문서 |
| `openExternal` | `redirect_domains` 에 든 곳이면 `?redirectUrl=…` 를 붙이고 `redirectUrl: false` 면 붙이지 않는다. `ui.csp` 에는 그 칸이 없어 `openai/widgetCSP.redirect_domains` 에만 적는다. 붙이는 값이 무엇인지는 문서에 없다 | 문서 · 붙이는 값은 추측(대화의 주소) |
| `setOpenInAppUrl` | 크게 볼 때의 바깥 대상을 바꾼다. 적지 않으면 iframe 의 지금 경로를 연다 | 문서 |
| 화면 안의 이동 | 샌드박스가 iframe 의 이동 기록을 ChatGPT 의 화면에 비추고 앞뒤 단추를 맞춘다고만 적었다. 메시지의 이름은 없다 | 문서 |
| MCP Apps 명세에 해당하는 칸 | 초안에 주소 이동 · 앱에서 열기 · 되돌아올 곳의 메시지가 없다. `ui/open-link` 의 칸은 `url` 하나다. `ui.csp` 에도 되돌아올 곳은 없다 | 문서(`ext-apps` 의 `specification/draft/apps.mdx`) |
| iframe 의 `pushState` 와 뒤로 가기 | 프록시가 `document.write` 로 넣은 문서에서 `pushState` 한 뒤 `history.go(-1)` 하면 같은 문서 안의 이동이 아니라 첫 항목을 다시 연다. 첫 항목을 `replaceState` 로 고쳐도 `about:blank` 대신 프록시 주소를 다시 열 뿐이다. 그래서 흉내가 기록을 들고 창이 제 기록에 비춘다. 창의 `history.back()` 과 머리의 「뒤로」가 화면을 되돌린다 | Chromium 에서 직접 잰 것 · e2e |
| `noopener` 로 연 새 탭 | Playwright 가 `popup` 으로 받는다. 화면 안의 누름이 부모 창까지 사용자 활성화를 건네 새 탭이 막히지 않는다 | e2e(Chromium) |
| 모델이 호출한 앱 도구의 오류 결과와 `_meta` | 클로드 코드는 오류 결과의 `_meta`(`mcp/www_authenticate` · `io.modelcontextprotocol/serverInfo`)를 SDK 메시지의 `tool_use_result` 에 남긴다. 그때 `content` 는 블록이 아니라 「Error: 」를 붙인 글 하나다. user 메시지의 `tool_result` 블록에는 글과 `is_error` 만 있다. 커널이 그 도전으로 금고의 줄을 「다시 연결(scope)」로 적었다. 2026-11-06 부터는 연결을 그대로 두고 그 도구(`clear_done_cards`)만 막는다 | 녹화(`20261106-015200`, Haiku · 낮음 $0.0028) · 테스트(`chatgpt-tools.test.ts`) |
| 오류 결과의 훅 | PostToolUse 는 오지 않고 PostToolUseFailure 가 `error`(글)만 싣는다. PostToolBatch 의 `tool_response` 도 글이다. 훅으로는 `_meta` 를 읽지 못한다 | 녹화 · SDK 타입(`PostToolUseFailureHookInput`) |
| 모델 길의 요청 `_meta` | 클로드 코드가 `tools/call` 의 `_meta` 를 제 것(`claudecode/toolUseId` 등)으로만 짓는다. SDK 의 `McpHttpServerConfig` 에는 `_meta` 칸이 없고 `updatedInput` 은 `arguments` 만 바꾼다 | SDK 타입 · CLI 바이너리 |

### 하지 않은 것

| 무엇 | 이유 |
|---|---|
| 모델이 호출한 도구에 힌트(`openai/subject` 등) 싣기 | 클로드 코드가 앱 서버를 바로 호출하고 요청의 `_meta` 를 제 것으로만 짓는다. SDK 의 `mcpServers` · 훅의 `updatedInput` 에는 `_meta` 를 더할 자리가 없다(위 표). `openai/locale` 과 같은 사정이다 |
| 도구 결과의 도전으로 열린 연결의 단계 올리기를 사람 없이 하기 | 그 도구만 막고 사람이 「권한 더 받기」로 맺는다(2026-11-06). 화면 안에서는 연결하지 않고 맺는 자리로 가는 길만 세운다 |
| `uploadFile({ library })` · `selectFiles` 의 보관함 | 보관함이 세션의 첨부라 그대로 둔다 |
| `sendFollowUpMessage({ scrollToBottom })` | 대화는 늘 끝으로 내려간다 |
| `safeArea` | 데스크톱이라 0 그대로다 |
| 결제(Instant Checkout) · `ui/download-file` | 레퍼런스 밖이거나 이번 범위 밖이다 |
| 실물 녹화 | 모델 길의 도전 하나만 떴다(`20261106-015200`). 화면 길은 e2e 가, `disallowedTools` 는 커널 테스트가 잰다 |

## 범위가 모자란 도구만 막기(2026-11-06)

사람의 결정으로 403 `insufficient_scope` 의 처리를 바꿨습니다. 결정은 `docs/decisions/2026-11-05-원격-앱의-OAuth-와-자격-증명-금고와-MCP-2026-07-28.md` 의
「다시 정한 것」에 있습니다. 실물 모델은 호출하지 않았고, 모델 길은 녹화 `20261106-015200` 을 실물 턴의 앱에 다시 넣어 쟀습니다.

| 무엇 | 본 것 | 근거 |
|---|---|---|
| 범위가 모자라도 연결은 연결됨이다 | 전송의 403 과 도구 결과의 도전이 같은 처리기(`settleChallenge`)를 지나 모자란 범위를 적고 그 도구만 막는다. 같은 연결의 다른 도구는 그대로 호출된다 | 테스트(`connect.test.ts` · `chatgpt-tools.test.ts`) · e2e(`app-oauth.spec.ts`) |
| 범위를 적은 도구와 적지 않은 도구 | 적은 도구(`complete_card`: `oauth2 cards.write`)는 받은 범위로 셈해 앱에 보내지 않는다. 적지 않은 도구(`export_cards` · `clear_done_cards`)는 403 을 받은 뒤 이름으로 막고, 다시 호출해도 앱에 닿지 않는다 | 테스트 · e2e |
| 모델 길 | 녹화의 도전을 넣으면 줄은 연결됨이고, 다음 턴은 앱을 그대로 넘기며 그 도구만 `disallowedTools` 로 뺀다 | 녹화 · 테스트 |
| SDK 2.x 의 403 | `callTool` 이 `InsufficientScopeError`(`requiredScope` 에 도전의 범위)를 던진다. 커널은 도구 호출에서 그 오류를 받아 도구 이름과 함께 적는다 | 테스트 · SDK 소스 |
| 권한 더 받기 | 시험용 인가 서버의 「보기만 허락」으로 `cards.read` 만 받은 뒤, 「권한 더 받기」가 `cards.read cards.write` 를 함께 청하고, 허용하면 막힌 도구가 다시 호출된다 | e2e |
| 지난 줄 | `required_scope` 의 받은 범위와의 차이가 `missing_scope` 로 옮겨지고 「다시 연결(scope)」 줄이 연결됨이 된다 | 로컬 Postgres 16 에서 마이그레이션을 손으로 돌려 확인 · 테스트(`file-store.test.ts`) |

### 하지 않은 것

| 무엇 | 이유 |
|---|---|
| 막힌 도구를 화면에 하나씩 보이기 | 연결 화면은 한 줄(「권한이 더 있어야 쓸 수 있는 기능이 있어요.」)과 「권한 더 받기」만 세운다. 도구 이름은 사람이 호출하는 이름이 아니어서 화면에 싣지 않는다 |
| 화면 아래에서 바로 다시 인가하기 | 「화면 안에서는 연결하지 않는다」를 지켜 맺는 자리로 가는 길(「권한 더 받기」)만 세운다. 두 번 누르게 되는 것은 감수했다 |
| 모델 길에서 전송의 403 을 도구 이름과 함께 받기 | 클로드 코드가 앱 서버를 바로 호출하고 HTTP 403 은 커널에 오지 않는다. 도구 결과의 도전만 읽는다 |

## 드라이브의 링크 열기(2026-11-06)

`docs/decisions/2026-11-06-드라이브의-링크는-앱의-화면으로-열고-앱이-없으면-창-안에서-연다.md` 의 7e 입니다. 실물(진짜 노션 · 구글 문서 · 실물 모델)로는
보지 못했고, 본보기 앱과 녹화 재생으로만 쟀습니다(`apps/shell/e2e/drive-links.spec.ts` · `packages/kernel/src/drive-links.test.ts`).

| 무엇 | 근거 | 적은 것 |
|---|---|---|
| 노션 · 구글 문서 같은 큰 사이트는 iframe 패널에 서지 않는다 | 추측 | `X-Frame-Options: DENY` · `frame-ancestors` 를 거는 사이트가 많다고 본다. 그래서 「새 탭으로 열기」를 늘 둔다. 창은 막혔는지 알 수 없어 「비어 보이면 새 탭으로 열어 주세요.」를 패널 아래에 둔다 |
| 실제 앱이 `opens` 의 도구를 `{ url }` 로 받는 모양 | 추측 | MCP Apps · ChatGPT 에는 「링크를 이 앱으로 열기」의 표준 칸이 없다. 우리 매니페스트의 칸이고, 본보기 앱의 `open_link` 만 이 모양을 따른다 |
| 구글 드라이브의 「연결 앱으로 열기」에서 기본 앱을 선택하는 단위 | 추측 | 구글은 파일 형식마다 기본 앱을 선택한다고 본다. 링크에는 형식이 하나라 호스트를 단위로 삼았다 |
| 에이전트가 `drive.read` 의 `openers` 로 도구를 바로 호출하는지 | 추측 | 실물 모델로 녹화를 뜨지 않았다. 도구 설명에 「openers 의 tool 을 { url } 로 호출한다」를 적었다 |
| 지켜지는 앱을 드라이브에서 열 때의 연결 | 커널 테스트 | 시험 인가 서버로 조직 공개 줄만 맺으면 「연결부터」, 내 줄을 맺으면 그 토큰으로 도구 목록을 읽는다. 본보기 앱의 `/secure/mcp` 로 화면까지 서는 e2e 는 두지 않았다 |
| 「어느 앱으로 열까요?」 · 「항상 이 앱으로 열기」 · 「다른 앱으로 열기」의 자리와 글 | 추측 | 구글 드라이브 · macOS 의 「다음으로 열기」를 떠올려 지었다. 화면 사진으로 견주지 않았다 |
| 링크가 아닌 파일을 `mediaTypes` 로 열고, 앱 도구가 서명한 주소를 받는 길 | 테스트 · e2e | `packages/kernel/src/drive-links.test.ts` 와 `apps/shell/e2e/drive-links.spec.ts`(PDF 를 올리고 「앱으로 열기」 → 선택하기 → 앱 화면, 앱에 넘긴 주소로 쿠키 없이 받기, 고친 주소는 403). 화면 사진 2장(2026-11-06) |
| 앱 서버가 서명한 주소로 파일을 다운로드하는지 | e2e | 본보기 앱의 `open_file` 이 받은 주소를 앱 서버에서 `fetch` 해 바이트 수를 카드에 보이고, e2e 가 올린 PDF 의 크기와 같음을 잰다(`drive-links.spec.ts`). 받은 때는 `os.drive_download.received_at` 에 남는다 |
| 「기본 앱」 화면의 자리 · 글(사이드바 「기본 앱」, 「삭제하기」, 「지금은 쓸 수 없어요」) | 추측 | 실물 서비스의 기본 앱 설정을 견주지 않고 지었다. 삭제한 앱·거둔 권한의 줄을 보이는 쪽을 선택했다. 동작은 커널 테스트와 e2e(`drive-links.spec.ts`), 화면 사진 1장(2026-11-06) |
| 실제 PDF 앱이 그 주소로 PDF 를 그리는지 | 추측 | 본보기 앱은 바이트 수만 센다. 실제 PDF 앱의 도구 모양(`{ url, name, mediaType }`)은 우리 매니페스트의 칸이다 |
| 다운로드하기 주소의 5분이 화면이 오래 열려 있을 때도 맞는지 | 추측 | 화면을 연 뒤 5분이 지나면 화면이 들고 있는 주소가 끝난다. 다시 열면 새 주소를 받는다. 오래 열어 두는 화면은 아직 보지 못했다 |

## 더 받아야 할 화면 사진

- 권한 방식 메뉴(「자동」을 눌렀을 때)
- 「+」 의 커넥터 하위 메뉴
- 공유 창, 「항상 허용」이 서는 승인 카드
- 접힌 도구 호출을 펼친 모습(종류별 요약의 규칙)
- 계획 사이드 패널이 비어 있을 때, 백그라운드 작업이 실행되는 중일 때(「실행 중」 묶음의 모양)
- Claude 앱에서 MCP 앱의 화면이 대화 안에 선 모습, 크게 보기 · 작은 창의 프레임과 단추
- Console 의 배포 상세(상태 · 다음 실행 · 실행 기록의 모양). 지금 배포 카드의 배지 · 「일시 중지」 · 「실행 기록」의 글은 추측이다
- 팀 템플릿을 선택하고 넣는 실물 화면(Buzz 의 기본 에이전트 소개 · 에이전트 팀 템플릿을 둔 다른 제품). 지금 템플릿 화면은 모두 추측이다
- Claude 앱에서 원격 커넥터를 연결하는 화면. 지금 「연결하기」 · 「다시 연결 필요」 · 「연결 끊기」의 자리와 글은 추측이다
- Claude 앱의 커넥터 설정 페이지(사람마다 · 조직마다 연결을 모아 보는 곳). 지금 「내 연결」과 팀 설정의 「연결」 탭은 추측이다

## 2026-11-05 실물 녹화

Console 키(`CLAUDE_API_KEY`)로 뜬 아홉 녹화와, 그것으로 실행되는 e2e 여섯(`apps/shell/e2e/recorded.spec.ts`)입니다. 비용은 모두 합쳐 약 $0.6 입니다.

| 녹화 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `002404` 항상 허용 두 번 | 처음에는 둘째 턴이 다시 물었다. 규칙이 `settings.local.json` 에 적히는데 읽지 않았다 | 커널이 로컬 설정을 읽는다. 2026-11-11 에 DB 로 옮기고 다시 읽지 않게 했다 |
| `002531` 실행되는 명령 멈추기 | 위 「`query.interrupt()` 뒤에」 줄 | 없음. 화면은 진단 글을 숨기고 「멈췄어요」만 보인다 |
| `002551` 그림 | 모델이 그림을 바로 읽는다 | 없음 |
| `002601` · `002619` 자동 · 모델 · 노력 | 묻지 않고 고친다. Haiku · 낮음 $0.002, Opus · 중간 $0.050 | 없음 |
| `002634` 백그라운드 작업 | 결과 뒤에도 흐름이 열려 있다가 다시 깨어 답한다 | 답이 끝나도 백그라운드 목록을 비우지 않는다 |
| `003021` · `003036` · `003045` 배포의 메모리 | 처음에는 메모리를 두 곳(우리 폴더와 클로드 코드의 자동 메모리)에서 찾았다 | 배포의 메모리를 `autoMemoryDirectory` 로 넘긴다 |

아직 녹화로 보지 못한 것은 모델이 `TaskCreate` 를 쓰는 차례입니다. 하위 에이전트는 `20261105-015309`(Haiku, $0.004)로 떴습니다. SDK 0.3.318 은 하위 에이전트를 `Agent` 도구로 호출하고, 그 에이전트의 Read · Bash · `SubagentHandback` 은 모두 `parent_tool_use_id` 로 Agent 호출을 가리킵니다. 앞에서 실행되는 하위 에이전트도 `task_started`(`local_agent`) · `task_progress` · `task_updated` · `task_notification` 을 받지만 `background_tasks_changed` 에는 서지 않습니다.

## 메모리 공간(2026-11-06)

메모리를 드라이브 공간의 `memory/` 로 옮기고 서버가 조합하게 했습니다(`docs/decisions/2026-11-06-메모리는-공간의-memory-폴더이고-세션은-프로젝트-팀-에이전트의-MEMORY-md-를-받는다.md`).
2026-11-06 14:15~14:19(UTC)에 실물로 실행했습니다(Sonnet 5.5 · 낮음, 파일 DB, 녹화 `20261106-141543` · `141623` · `141708` · `141815`, 넷을 합쳐 $0.27). 테스트는 `packages/kernel/src/memory-real-recorded.test.ts` 입니다.
⚠ 실행한 턴의 말(`WAKE_TEXT`)이 채널마다 같아 재생(`findTurn`)이 가장 늦은 녹화의 그 턴을 선택해 `channel-session-recorded.test.ts` 를 깨뜨렸습니다. 이 세션이 앞서 받은 말이 든 녹화를 먼저 선택하게 고친 뒤 `141543` 도 커밋했습니다.

| 본 것 | 근거 |
|---|---|
| 클로드 코드 2.1.318 은 자동 메모리의 `MEMORY.md` 를 앞의 200줄 · 25,000바이트까지 싣는다. 실행 파일에 `var Yp="MEMORY.md",cN=200,BZ=25000` 이 함께 선언되어 있다 | 실행 파일의 글(`node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude` 를 `strings` 로 읽었다). 두 값을 어디서 쓰는지는 묶인 코드라 끝까지 따라가지 못했다(추측이 섞였다) |
| 자동 메모리를 끄는 SDK 설정은 `autoMemoryEnabled`(false 면 자동 메모리 자리를 읽지도 쓰지도 않는다)이고, 백그라운드 정리는 `autoDreamEnabled` 다 | SDK 0.3.318 의 타입 설명(`sdk.d.ts` 의 설정 칸) |
| 자동 메모리를 끈 뒤에도 모델은 「기억해 둬」에 `mcp__os__memory_*` 를 선택했다. 녹화 넷에서 `Write` · `Edit` 로 메모리를 쓴 일은 없다. 기본 프롬프트에서 자동 메모리 안내가 빠졌는지는 녹화에 시스템 프롬프트가 없어 보지 못했다 | 녹화 넷(도구 호출). 프롬프트는 추측 |
| 도구가 나뉘어 있어도 모델은 `path` · `file_text` · `old_str` · `new_str` · `insert_line` · `insert_text` 를 그대로 썼고 모두 지금의 Schema 를 지났다(`old_path` · `new_path` · `view_range` 는 쓰지 않았다) | 녹화 넷(Schema 는 테스트로 잼) |
| 자리에 맞게 썼다. 프로젝트 스레드의 「기억해 둬」는 `/memories/project/MEMORY.md`, DM 의 「기억해」는 `/memories/dm/MEMORY.md` 로 갔다 | 녹화 `141543` · 녹화 `141815` |
| 다음 세션이 기억을 쓴다. 새 스레드의 도움이는 메모리 도구를 호출하지 않고 브리핑에 실린 프로젝트의 MEMORY.md 만으로 PDF 라 답했다. ⚠ 같은 코디네이터의 채널 세션은 세션 하나로 이어 가므로 둘째 스레드의 답은 대화의 앞부분에서 왔을 수 있다. 이어 간 턴의 브리핑에는 메모리 단락이 다시 서지 않는다 | 녹화 `141623` · 녹화 `141543` 의 둘째 브리핑 |
| 따로 남기라는 말에는 `name` · `description` frontmatter 를 단 새 파일(`/memories/project/고객-담당자-연락은-이메일로만.md`)을 만들었다 | 녹화 `141708` |
| 코디네이터가 아닌 에이전트의 MEMORY.md 고치기(`memory_insert`)는 「코디네이터만 고쳐요」로 거절됐고, 모델은 그 글대로 `coordinator_send` 로 넘겼다. 코디네이터가 `memory_str_replace` 로 더했다 | 녹화 `141708` · 녹화 `141543` |
| DM 에서 `/memories/agent/…` 에 쓰기(`memory_create`)는 「읽기 전용」으로 거절됐고, 모델은 DM 메모리에 대신 적을지 물었다 | 녹화 `141815` |
| 실행하는 말(`WAKE_TEXT`)이 걷은 `mcp__os__summary_update` 를 가리켰다. 모델은 호출하지 않았지만 정리기가 그 문장을 에이전트 메모리에 옮겨 적었다. 메모리 도구를 가리키게 고쳤고, 지난 녹화의 말은 같은 말로 쳐서 재생한다(`wake-text.ts`) | 녹화 `141543` 의 셋째 턴 · DB |
| 백그라운드 정리기는 실물 모드에서 30초마다 실행됐고 날것 열 개를 모두 정리했다. 다음 다섯 가지가 나왔다. ① 프로젝트의 사실을 두 배포의 **에이전트 공간**에도 적었다(공개 프로젝트라 청중 안이지만 배운 자리가 아니다. 비공개 채널의 날것은 `compileTargets` 가 에이전트 공간에 올리지 않으므로 새지는 않는다) ② 실행하는 말 · 턴의 경과를 에이전트 메모리로 적었다 ③ MEMORY.md 에 이미 있는 사실을 새 파일로 겹쳐 적었다 ④ 모델이 이름 · 설명을 주지 않으면 사실의 앞 여섯 낱말에서 끊은 이름(`firstWords`)과 「…에 대해 배운 것」이 선다 ⑤ 한 파일을 사실마다 따로 고쳐 써서 한 번에 버전이 2에서 4로 올랐다. ①②③은 고쳤다(실행하는 말로 연 턴은 쌓지 않고, `dropDuplicateFacts` 가 겹치는 사실을 버리고, 프롬프트에 경과 · 중복 · 에이전트 자리의 범위를 적었다). ④⑤도 고쳤다(2026-11-12, 아래 줄) | DB(`.sessions/ledger`)의 `driveLog` · 파일 본문. 정리기의 비용은 녹화에 없어 재지 못했다 |
| ④⑤를 고친 뒤 실물 정리기(Haiku 5.5)로 다시 봤다. 날것 여섯(공개 팀 채널 넷: 마감 · 킥오프 · 맡기기의 경과 · 실행하는 말, DM 둘: 보고 시각 · 답의 형식)을 시계 한 번에 정리했다. ① 에이전트 공간에는 아무것도 쓰지 않았다 ② 실행하는 말은 날것이 되지 않았고 맡기기의 경과에서는 사실이 나오지 않았다 ③ 팀의 MEMORY.md 에 있던 「시안은 세 장씩」은 다시 적지 않았다 ④ 모델이 이름을 주면 그 이름(「다음 캠페인 마감」 · 「보고 시간 선호」)이고, 이름을 일부러 삭제한 사실도 고쳐 쓸 때 모델이 지은 이름(「캠페인 킥오프 회의 일정」)과 그 경로로 섰다 ⑤ 같은 자리로 간 날것 둘은 파일마다 버전 하나로 쓰였고(버전의 출처에 두 날것), DM 의 MEMORY.md 도 새 파일 두 줄을 싣고 버전 하나만 올랐다. ⚠ 새로 본 것: 팀 채널의 날것인데 모델이 「프로젝트의 사실」이라며 보이지 않은 `/memories/project` 를 선택해 그 사실이 버려졌다(고치기 전 두 번 돌려 한 번은 마감이, 한 번은 마감과 킥오프가 모두). 도구 입력의 `place` 를 보인 자리의 열거로 묶어 고쳤고, 고친 뒤 두 번 모두 팀 자리로 갔다 | 실물 호출(커널의 `compileMemories` 를 실물 정리기로 호출한 일회용 스크립트, 날것은 손으로 지은 턴). 창을 띄운 대화로 뜬 날것은 아니다 |
| 채널의 브리핑에 실린 「메모리」 단락과 시스템 프롬프트의 메모리가 실물 턴에서 어림 2천 토큰 안에 드는지 | 도메인 테스트(`memory-folder.test.ts` · `channel-briefing.test.ts`)로만 쟀다. 실물의 토큰 수는 재지 않았다 |
| 녹화를 재생해도 브리핑은 지금의 DB 로 다시 지어져 메모리 단락이 서고, 녹화의 `summary_update` 호출은 그대로 선다 | 커널 테스트(`channel-session-recorded.test.ts`) · e2e(`channel-session.spec.ts`) |

## 내장 도구의 다시 정의(2026-11-06)

`docs/decisions/2026-11-06-내장-도구를-다시-정의하고-계획과-예약은-DB에-둔다.md` 입니다. 실물 녹화는 새로 뜨지 않았습니다.

| 본 것 | 근거 |
|---|---|
| SDK 0.3.318 · CLI 2.1.318 의 `init` 에 `Glob` · `Grep` 이 없다 | 녹화(`recordings/` 의 23개 모두, `init` 의 `tools` 를 grep 으로 셌다) |
| 같은 `init` 에 `TaskCreate` · `TaskGet` · `TaskList` · `TaskUpdate` 도 없다. `allowedTools` 에 넣으면 켜진다. 다만 처음부터 모델의 도구 목록에 서지 않고 도구 검색 뒤로 미뤄져, 모델이 `ToolSearch` 로 `select:TaskCreate,…` 를 호출해 받은 뒤 쓴다. `CLAUDE_CODE_ENABLE_TASKS` 는 넣지 않았다. `allowedTools` 의 이름이라 `canUseTool` 을 지나지 않는다(SDK 가 경고를 찍는다) | 테이프 `recordings/task-tools`(넷 모두 실행됐다) · `background-task`(2026-11-09, `TaskCreate` · `TaskUpdate`) |
| 클로드 코드의 예약(`CronCreate`)은 세션 안의 것이라 세션이 끝나면 사라지고 7일 뒤 끝나며, `CLAUDE_CODE_DISABLE_CRON` 으로 끈다. `ScheduleWakeup` 은 `/loop` 의 몸통이다 | Claude Code 공식 문서(2026-11-06 에 읽음) |
| `AskUserQuestion` 은 `canUseTool` 로 오고, 허락할 때 `updatedInput.answers`(질문의 글 → 선택한 보기의 이름, 여럿이면 쉼표)를 실으면 모델이 그 답을 읽는다. 모델이 받는 도구의 답은 `Your questions have been answered: "<질문>"="<답>". You can now continue with these answers in mind.` 다. Haiku 는 추천하는 보기의 이름 끝에 `(Recommended)` 를 붙였고, 질문마다 `header`(「패키지 도구」)를 달았다. 「승인 요청」 방식에서도 질문은 승인 카드가 아니라 질문 카드 하나로만 선다 | 테이프 `recordings/ask-question`(2026-11-12) · 그 세션의 SDK 대화 기록. 질문 카드는 e2e(`recorded.spec.ts`)가 그 테이프로 잰다 |
| 모델이 `wake.schedule` · `plan.update` 를 내장 도구 대신 선택하는지 | 추측. 도구 설명과 채널 브리핑의 한 줄만 적었다 |

### 세션 예약의 Vercel Schedules 길(2026-11-06)

- 근거(문서 · SDK 타입): 동적 예약은 큐 토픽만 겨누고, 지터 1~15분, 중복 전달이 있을 수 있다. `@vercel/queue` 소비자는 `vercel.json` 의 `experimentalTriggers` 로 푸시된다.
- 추측: 실제 배포에서 `KERNEL_WAKE_CLOCK=vercel` 로 켰을 때 Next 라우트가 트리거로 호출되는지는 확인하지 못했다. 켜기 전까지는 `tick` 이 기본이다.

## 실행기 밖의 대리 창구(2026-11-06, C-5)

실물로 한 번 실행했다(SDK 로컬 프로세스 · `claude-sonnet-5-5` · 앱 서버는 가짜 MCP 서버 하나). 대리 창구(`turn-proxy.ts`)를 작은 HTTP 서버에 붙이고 `runReal` 을 `inlineHost` 로 돌려, 모델 호출과 앱 도구 호출이 모두 창구를 지나게 했다.

| 본 것 | 근거 |
|---|---|
| `ANTHROPIC_BASE_URL` 에 창구의 `model` 길을, `ANTHROPIC_AUTH_TOKEN` 에 대리 키를, `ANTHROPIC_API_KEY` 에 빈 값을 주면 클로드 코드가 모델 호출을 창구로 보내고 턴이 끝까지 실행된다(`POST v1/messages`, `POST v1/messages/count_tokens`) | 실물 한 번. 이벤트는 `tool.called` → `tool.returned("pong-from-notes")` → `assistant.text` → `session.finished` |
| MCP 머리의 `Bearer ${OS_PLAYGROUND_PROXY_TOKEN}` 을 `--mcp-config` 의 http 서버에서도 클로드 코드가 환경 변수로 채운다. 앱 서버는 창구가 붙인 `x-os-playground-token` 만 받고 `authorization` 은 받지 않는다 | 같은 실물. 앱 서버가 받은 머리를 찍었다 |
| 클로드 코드는 모델 길 말고도 시작할 때 `HEAD <기준 주소>/api/hello`(연결 확인)를 보낸다. 창구는 허용하지 않아 404 로 답하고 턴은 그대로 실행된다 | 같은 실물. 창구가 받은 요청 목록의 첫 줄 |
| `count_tokens` 를 도구 수만큼 여러 번 호출한다. 모델 길의 허용 목록에 `count_tokens` 가 있어야 한다 | 같은 실물 |
| 창구는 스트림(SSE)을 그대로 돌려준다. 단 이 실물은 Next 가 아니라 `node:http` 로 붙였다 | 같은 실물. Next 라우트 위에서 끊김 없이 흐르는지는 **추측**이다 |

### SDK 의 대화 기록 옮겨 적기(`sessionStore`, 2026-11-06)

결정 노트는 `docs/decisions/2026-11-06-에이전트의-턴은-Workflow-SDK-의-단계로-나눠-실행하고-durable-harness-는-쓰지-않는다.md` 입니다.

| 본 것 | 근거 |
|---|---|
| `resume` 과 `sessionStore` 를 함께 주면 SDK 는 `query()` 를 열기 전에 `load` 를 한 번 호출하고, 받은 줄로 이어 간다. 줄을 주면 디스크에 그 세션이 없어도 대화가 이어진다 | 실물 탐침 한 번(0.3.318, 녹화는 남기지 않았다) |
| `load` 가 `null` 이면 「No conversation found with session ID」로 끝난다. 디스크의 파일은 보지 않는다 | 실물 탐침(같은 때) |
| `append` 는 턴 동안 묶음으로 여러 번 오고, 쓰기는 디스크에 먼저 하고 그 뒤에 온다(dual-write) | 실물 탐침, SDK 타입의 설명 |
| 실패한 `append` 는 세 번까지 다시 오고, 끝내 못 적은 묶음은 버린 채 턴을 그대로 실행된다 | SDK 타입의 설명. 실물로는 보지 않았다 |

### 턴을 Workflow 의 단계로 실행하기(`KERNEL_DURABLE=workflow`, 2026-11-07)

결정 노트는 `docs/decisions/2026-11-06-에이전트의-턴은-Workflow-SDK-의-단계로-나눠-실행하고-durable-harness-는-쓰지-않는다.md` 의 PR 3 절입니다.

| 본 것 | 근거 |
|---|---|
| 창에서 연 실물 세션의 턴이 로컬 World 의 단계(`/.well-known/workflow/v1/flow`, 26초) 안에서 끝까지 실행되고, 이벤트는 한 서버에서 실행된 턴과 같다 | 실물 한 번, 녹화 `recordings/20261107-022701.jsonl` |
| 프록시가 단계의 창구를 지나면 요청의 몸을 먼저 읽어 단계가 실행되지 않는다(「detached ArrayBuffer」) | 로컬 World 로 돌려 본 것(키 없이) |
| 기본 권한 방식에서 이 턴은 승인을 묻지 않았다. 모델이 `sed -i` 로 README 를 고쳤다 | 같은 녹화 |
| 부드러운 마감(25초로 줄였다)보다 먼저 끝나 조각이 끊기지 않았다. 「멈춘 턴의 결과는 `success` 가 아니다」와 단계 하나의 한도는 아직 **추측**이다 | 같은 실물 |
| 마감에 닿아 멈춤(`interrupt`)을 보내면 SDK 는 결과 메시지 없이 「Claude Code returned an error result: [ede_diagnostic] result_type=user …」로 던진다. 처음엔 이것을 실패로 내 턴이 끝났다. 멈춤을 보낸 뒤의 오류는 끊긴 조각으로 읽도록 고쳤다. 「멈춘 턴의 결과는 `success` 가 아니다」는 맞았다(결과가 아예 없다) | 실물(마감 8초, 같은 날), 녹화는 남기지 않았다 |
| 고친 뒤 마감 7초로 실행하자 두 번째 도구에서 거절 → `turn.sliced` → 다음 조각이 SDK 의 같은 세션(`session.started` 의 번호가 같다)을 `resume` 으로 잇고, 거절된 호출을 같은 넣은 값으로 다시 호출해 잘 끝났다 | 실물, 녹화 `recordings/20261107-074927.jsonl` |
| 단계를 처음 띄울 때 실행기 준비에 12초쯤 걸렸고, 데운 뒤에는 2초쯤이다. 마감이 짧으면 첫 도구부터 거절될 수 있다. 기본 마감(10분)에서는 문제가 아니다 | 같은 실물들 |

## 자리마다의 샌드박스(2026-11-08, C-6)

이 컨테이너에서 팀의 Vercel 프로젝트(`os-playground`)에 샌드박스를 켜 실행기 어댑터(`runner/sandbox.ts`)를 그대로 실행했다. 모델의 길은 닿지 않는 주소로 두어
모델이 답하는 턴은 아니다(창이 샌드박스에서 닿지 않는다). 시험에 쓴 샌드박스는 `os-probe-c6` · `os-smoke-…` 둘이다.

| 본 것 | 근거 |
|---|---|
| 이름 있는 지속 샌드박스(`getOrCreate`, `node24`, vCPU 2)는 1초 안에 선다. 사용자는 `vercel-sandbox`(uid 1000), HOME 은 `/home/vercel-sandbox`, 작업 자리는 `/vercel/sandbox`, Node 24.22 · npm 11.19 · git 2.49, 디스크 32GB 다 | 실물 |
| detached 명령에 `stdin: true` 로 띄우면 `writeStdin` 으로 쓴 줄이 그대로 들어가고, stdout 은 `logs()` 흐름으로 줄 단위로 온다. `closeStdin` 뒤 명령이 0 으로 끝나고 흐름도 닫힌다 | 실물 |
| 처음 여는 자리: 샌드박스 만들기 · 실행기 묶음 쓰기 · SDK(`0.3.318`) 깔기 · 작업 폴더 펼치기 · 실행기 띄우기까지 13초 뒤에 SDK 의 첫 훅이 왔다. 두 번째 턴은 2.1초 | 실물 |
| 실행기는 샌드박스 안에서 `system/init`(cwd `/vercel/sandbox/work`) → 훅 → 모델 재시도 열 번 → `result` → `context` → `end` 까지 냈고, 서버가 보낸 훅의 답을 받아 이어 갔다 | 실물 |
| Limited(`allowed_hosts: []`) 정책을 건 샌드박스에서 `curl https://github.com` 은 이름을 풀지 못한다(`Could not resolve host`) | 실물 |
| 샌드박스의 셸에서 `env` 에 `ANTHROPIC_*` 가 없다(실행기 프로세스의 환경에만 있다) | 실물. `/proc/<실행기>/environ` 은 같은 사용자라 읽힌다(추측, 재지 않았다) |
| SDK 는 `https://vercel.com/api` 를 호출하고 제 undici `dispatcher` 를 실어 `HTTPS_PROXY` 를 무시한다. 프록시 뒤에서 시험하려면 `fetch` 를 넣어 `dispatcher` 를 빼야 한다(`vercelSandboxes({ fetch })`) | 실물 |
| Hobby 의 동시 샌드박스는 10개다. Pro 의 한도는 문서에서 찾지 못했다 | 문서(Vercel Sandbox 의 Harbor 예) |
| 기본 사용자 `vercel-sandbox` 는 `/etc/sudoers` 에 `NOPASSWD:ALL` 이 있어 셸이 곧 root 다. SDK 의 `sudo: true` 와 `asUser()` 도 그 사용자의 `sudo` 로 돌아서, 그 줄을 삭제하면 서버의 root 명령도 막힌다 | 실물(2026-11-08, 보안 리뷰 #32) |
| `useradd` 로 만든 사용자는 sudo 가 없고(`sudo -n` · `su` 모두 실패, root 는 잠김) `/vercel/sandbox` · `/home/vercel-sandbox` 에 쓰지 못한다. 기본 사용자가 깐 `.runner` 의 실행기 · SDK · 표지에도 쓰지 못한다(`EACCES`) | 실물(2026-11-08) |
| `createUser()` 는 다음 uid(1001)를 선택하는데, 이미지의 `/vercel/runtimes/node24` 5887개 파일이 uid 1001 의 것이라 새 사용자가 node 를 고칠 수 있다. 그래서 uid 4242 로 직접 만든다 | 실물(2026-11-08) |
| SDK 의 `asUser().runCommand` 는 환경을 `sudo -u … env KEY=VAL` 로 명령줄에 싣는다. `sudo --preserve-env=<이름> -n -u os-agent` 에 값은 명령의 `env` 칸으로 주면 실행기는 값을 받고 샌드박스의 어느 `/proc/*/cmdline` 에도 키가 없다 | 실물(2026-11-08) |
| `os-agent` 로 띄운 실행기(`asUser().runCommand({ detached, stdin })`)는 uid 4242 · HOME `/home/os-agent` · cwd `/vercel/sandbox/seat/work` 로 실행되고, 작업 폴더의 git 기록을 읽고 `seat` 밑에 쓴다 | 실물(2026-11-08) |
| 이 컨테이너의 키는 프록시가 `api.vercel.com` 에만 붙인다. 시험에서는 `fetch` 로 `https://vercel.com/api` 를 `https://api.vercel.com` 으로 바꾸고 `authorization` 머리를 빼고, `NODE_USE_ENV_PROXY=1` 로 실행한다 | 실물(2026-11-08) |

### 운영에서 모델이 샌드박스 안에서 답한 첫 차례(2026-11-08)

운영(`os-playground-alpha.vercel.app`)에 실물 모드 · Console 키 · `KERNEL_DURABLE=workflow` 를 넣고, 사람이 새 세션에 「README 고쳐 줘」를 보냈다.
세 번 막혔고 셋 다 고친 뒤 네 번째에 끝까지 실행됐다.

| 본 것 | 근거 |
|---|---|
| 서버가 작업 폴더에 `git init` 을 호출하다 `spawnSync git ENOENT` 로 세션이 열리지 않았다. Vercel 함수에는 git 이 없다. 샌드박스로 실행되면 서버는 git 을 호출하지 않게 고쳤다(#63) | 운영 런타임 로그 |
| 실물 세션의 녹화를 `/var/task/recordings` 에 만들다 ENOENT 로 열리지 않았다. 함수의 저장소 자리는 읽기 전용이다. 운영은 녹화를 적지 않게 고쳤다(#67, `KERNEL_RECORD`) | 운영 런타임 로그 |
| `KERNEL_DURABLE` 이 없으면 턴이 `POST /api/sessions` 의 함수 안에서 실행된다. 함수는 답을 돌려준 뒤 얼어서 DB 에 `user.said` 하나만 남고, 샌드박스에는 턴의 명령이 하나도 오지 않았다. 오류 로그도 없다 | 운영 DB(`os.session_event`) · 샌드박스의 명령 목록 |
| `KERNEL_DURABLE=workflow` 를 넣고 다시 배포하자 턴이 Workflow 를 지나 샌드박스에서 실행됐다. 모델이 `/vercel/sandbox/work` 에서 `ls -la && git log` 를 호출했고, 빈 작업 폴더(첫 커밋 하나)를 보고 README 가 없다고 답했다. 2턴 · 12.7초 · $0.089 | 실물, 사람이 찍은 창의 사진 |
| 작업 폴더와 `.git` 의 주인은 `os-agent`(에이전트 사용자)이고 무리는 `vercel-sandbox` 다 | 같은 실물의 `ls -la` 결과 |
| 운영은 녹화를 적지 않으므로 이 턴의 녹화는 없다 | #67 |

## 자리의 브라우저(2026-11-08, 13b)

C-6 의 샌드박스 어댑터로 자리의 샌드박스에 agent-browser 를 띄우고 문지기 포트로 스트림을 받았다. 잰 것과 추측은 `docs/decisions/2026-11-08-원격-브라우저는-자리의-샌드박스에서-agent-browser-로-띄우고-창은-그-스트림을-비춘다.md` 「실물에서 잰 것」에 있다.

| 본 것 | 근거 |
|---|---|
| Limited 샌드박스의 들어오는 포트(9224)로 프레임을 받았다. 첫 자리 54초, 그다음 2초 | 실물 |
| 연결 직후의 주소는 `url` 이 아니라 `tabs` 로 온다. 프레임의 그림 높이(577)와 `deviceHeight`(720)가 다르다. 사이드 패널은 둘 다 그림 쪽을 따른다 | 실물 |
| Limited 가 막은 호스트는 `net::ERR_NAME_NOT_RESOLVED` 다 | 실물 |
| 모델이 Bash 의 agent-browser 로 사람이 보는 탭을 움직이는지 | 추측. 실물 턴으로 재지 않았다 |
| 데몬 · Chromium 을 `os-agent` 로 띄우면(설치 · 문지기는 기본 사용자) 첫 자리 59초에 `ready` 이고, 데몬과 Chrome 은 uid 4242 · Chrome 은 `/home/os-agent/.agent-browser`(뒤에 `.browser/home` 으로 옮겼다) · 프로필은 `seat/.browser-profile` 에 선다. 같은 HOME · 프로필로 `os-agent` 가 호출한 `get url` 이 서버가 연 주소를 돌려준다. `seat` · 홈 · `/tmp` 밖에 uid 4242 의 파일이 없다 | 실물(2026-11-08, 보안 리뷰 #32) |
| 설치하려고 정책을 넓히기 전에 잠금을 쥐고 `pkill -STOP -u os-agent` 로 멈추면, 에이전트가 1초마다 `s3.amazonaws.com` 을 호출하던 반복이 설치하는 45초 동안 한 번도 실행되지 않고(늘 `000`), 정책을 되돌린 뒤 `pkill -CONT` 로 다시 실행된다. 설치 중에 에이전트 사용자로 띄운 명령은 잠금이 풀린 뒤에야 실행된다. 기본 사용자가 `.browser/home` 에 받은 Chromium 을 `AGENT_BROWSER_EXECUTABLE_PATH` 로 주면 데몬과 Chrome 이 `os-agent` 로 뜨고 `get url` 이 연 주소를 돌려준다 | 실물(2026-11-08, 보안 리뷰 #36) |

## 모델 테이프 스파이크(2026-11-09)

녹화를 SDK 가 낸 이벤트가 아니라 대리 창구(`/proxy/model`)를 지나는 모델 호출과 답으로 뜨고, 재생에서는 창구가 모델 대신 그 답을 돌려주는지 재 보았다
(`packages/kernel/src/model-tape.ts`, `KERNEL_MODEL_TAPE=record:<파일>` · `replay:<파일>`). 시나리오는 Haiku 5.5 · 낮음 · 자동으로 새 배포와의 DM 에서 「README 의 오타를 고쳐 줘」다.

| 본 것 | 근거 |
|---|---|
| 한 턴에 대리 창구를 지난 호출은 30개다. `v1/messages` 가 5개(제목 짓기 1 · 본 턴 4), `v1/messages/count_tokens` 가 25개다 | 실물에서 본 것(테이프) |
| 실물로 뜨는 데 17~36초, $0.003~0.005 가 들었다. 재생은 10초이고 모델을 호출하지 않는다 | 실물에서 본 것 |
| 재생에서 클로드 코드는 진짜로 실행된다. Bash · Read · Edit 셋이 새 배포의 자리에서 실행됐고, 그 자리의 README 가 실제로 고쳐졌다 | 실물에서 본 것(세션의 파일 창구로 README 를 읽었다) |
| 제목 짓기와 본 턴은 나란히 불려 차례가 바뀐다. 차례만으로 짝지으면 본 턴이 제목의 답을 받는다. 마지막 메시지의 앞부분이 가장 길게 같은 줄을 선택하면 맞는다 | 실물에서 본 것 |
| 모델의 답(도구 입력)에는 녹화를 뜬 자리의 절대 경로가 박혀 있다. 그대로 재생하면 도구가 옛 자리를 고친다(Edit 가 「String to replace not found」). 적을 때 자리를 `{{cwd}}` 로 바꾸고 재생할 때 지금 자리로 되돌리면 맞는다. 자리는 시스템 프롬프트의 「Primary working directory」에서 읽는다 | 실물에서 본 것 |
| 스트림의 도구 입력(`input_json_delta`)은 잘게 나뉘어 와서 경로가 조각 사이에 갈라진다. 적을 때 블록마다 조각을 하나로 합쳐야 바꿀 수 있다 | 실물에서 본 것 |
| 요청은 재생마다 글자가 달라(남은 토큰 수 · 시각 · 세션 번호) 해시로 견주면 모두 「다르다」가 된다. 낡은 녹화를 알아채려면 바뀌는 값을 걷은 모양(도구 목록 · 시스템 프롬프트의 절 · 도구 결과의 성공 여부)으로 견줘야 한다 | 실물에서 본 것 |

## 앱 화면의 사이드 패널(2026-11-09)

결정은 `docs/decisions/2026-11-09-앱-화면은-사이드-패널에도-서고-앱에게는-fullscreen-으로-알린다.md` 에 있습니다. 실물 모델로 새로 녹화를 뜨지 않았습니다.
사이드 패널은 사람이 선택하는 자리라서 모델이 하는 일이 바뀌지 않고, 7단계의 앱 녹화 `recordings/20261105-024210.jsonl` 을 재생해 쟀습니다.

| 본 것 | 근거 |
|---|---|
| MCP Apps 명세(초안)와 ChatGPT 의 표시 방식은 `inline` · `fullscreen` · `pip` 셋뿐이고 사이드 패널에 해당하는 값이 없다 | 문서(7b-1 에서 읽은 명세와 OpenAI 레퍼런스) |
| 사이드 패널 · 크게 보기 · 작은 창 사이를 오가도 화면의 창에 남긴 표시가 그대로라 iframe 이 다시 뜨지 않고, 층의 화면이 사이드 패널의 빈 자리와 같은 자리 · 너비에 서며, 그동안 입력칸에 글을 쓸 수 있다 | e2e(`apps/shell/e2e/widgets.spec.ts`), 화면 사진 1장(2026-11-09) |
| 앱이 사이드 패널에서도 `fullscreen` 을 받아 제 「작게 보기」를 세운다. 누르면 `inline` 을 요청해 화면이 대화로 돌아간다 | 화면 사진. 그 단추를 누르는 장면은 재지 않았다(추측) |
| 앱 사이드 패널의 머리에 사이드 패널 자신의 「크게 보기」를 세우지 않고 프레임의 도구만 세운 모양 | 추측. 실물 화면과 견주지 않았다 |

## 앱 화면의 댓글(2026-11-09, 2a)

결정은 `docs/decisions/2026-11-09-앱-화면의-댓글은-세션을-보는-사람이-함께-보는-스레드다.md` 에 있습니다. 댓글은 모델에 가지 않아 새 녹화를 뜨지
않았고, 7단계의 앱 녹화 `recordings/20261105-024210.jsonl` 의 재생 위에서 쟀습니다.

| 본 것 | 근거 |
|---|---|
| 클로드 아티팩트의 댓글: 머리의 말풍선이 「전체 댓글」을 열고, 줄마다 얼굴 · 이름 · 시각 · 본문 · 「1 답글」, 거르기는 「현재 페이지 / 모든 페이지 · 해결됨 표시」, 줄에 올리면 ✓(해결)와 ⋯(편집 · 스레드 삭제) | 화면 사진(사람이 2026-11-09 에 보냄) |
| 이미지 앱은 누른 자리에 점을 찍고 「이 위치에 댓글 남기기…」 칸을 띄우며, 에이전트에게는 `Comment on <파일> (pinned at 65% from the left, 50% from the top): …` 로 간다. html · 대시보드는 요소를 선택하는 방식이다 | 화면 사진 |
| 댓글 모드에서 카드를 누르면 화면 본래의 누름 대신 그 아래에 댓글 칸이 뜨고, 남기면 그 자리에 핀이 서며, 핀으로 스레드를 다시 열고 답하고 해결하면 핀과 줄이 빠진다. 끄면 눌러도 칸이 뜨지 않는다 | e2e(`apps/shell/e2e/widgets.spec.ts`), 화면 사진 3장(2026-11-09) |
| 세션을 볼 수 없는 사람(남의 DM · 비공개 채널 · 다른 조직)에게 스레드가 보이지 않고 모든 일이 404 다 | 시나리오(`packages/kernel/src/widget-comments.test.ts`) · 계약(`contract-widget-comments.ts`, 메모리 · 파일 · Postgres 16) |
| 앱이 스스로 고정점을 선택하는 길(`os-playground/comments`)을 실제 앱이 쓰는지 | 추측. 본보기 앱은 쓰지 않고, 심은 스크립트의 시험만 있다 |
| 핀 · 칸의 모양과 「답글 남기기…」 · 「이 화면 / 모든 화면」 · 「해결한 댓글 보기」 | 사진의 글에서 화면 글 리뷰를 따라 바꿨다. 실물과 다르다(추측) |
| 핀에는 쓴 사람을 싣지 않고 노란 점만 세운다. 앱의 스크립트가 핀을 읽기 때문이다(보안 리뷰) | 실물은 얼굴을 세운다(화면 사진). 우리 쪽의 결정이다 |

## 댓글로 에이전트 멘션하기(2026-11-09, 2b)

결정은 같은 문서의 「2b」 절에 있습니다. 실물은 Haiku 5.5 로 돌려 테이프 `recordings/comment-call` 을 떴고(리뷰 뒤 발췌를 고쳐 두 번 다시 떴다, 마지막 $0.0049), e2e 가 그 테이프로 돕니다.

| 본 것 | 근거 |
|---|---|
| DM 의 배포는 붙인 앱만 싣는다. 설치만 하고 붙이지 않으면 도구 검색에도 앱이 나오지 않아, 모델이 본보기 저장소의 할 일 CLI 를 대신 실행했다 | 실물 두 번(뜨기 실패, 2026-11-09) |
| 앱을 붙이면 DM 에서도 모델이 도구 검색으로 `add_card` · `list_cards` 를 호출해 화면 둘을 세운다 | 녹화(`recordings/comment-call`) |
| 「@하모니 이 카드는 무슨 일이야?」 댓글이 발췌(앱 화면에 단 댓글이고 답은 댓글로 달린다는 줄, 앱이 알려 준 화면 이름 「할 일 카드」와 가리키는 곳 「우유 사기」)와 함께 말로 들어가고, Haiku 가 도구 없이 한 줄(「「우유 사기」는 아직 끝내지 않은 할 일 카드로, 우유를 사야 한다는 메모입니다.」)로 답하며 그 답이 스레드에 「하모니 · 김지수 님이 불러서」로 선다 |
| 발췌에 답이 댓글로 달린다고 적은 뒤로 답이 표 · 군말 없이 한 줄로 섰다. 길이는 뜰 때마다 달랐다 | 녹화 세 번. 한 번씩이라 추측에 가깝다 | 녹화 · e2e(`apps/shell/e2e/widgets.spec.ts`) · 화면 사진 1장 |
| 심은 스크립트가 선택한 카드의 이름표는 줄의 보이는 글 전체라 「우유 사기 끝내기」처럼 단추의 글이 붙는다 | e2e. 에이전트의 답에는 지장이 없었다 |
| 창이 턴 끝 이벤트를 받고 곧바로 다시 읽으면 아직 답이 없다. 커널이 그 이벤트를 낸 뒤에 답을 단다 | e2e 가 한 번 빨갛게 보였다. 창은 몇 번 더 읽는다 |
| 클로드 아티팩트가 에이전트의 답을 스레드에 어떤 이름표로 세우는지 | 추측. 「… 님이 호출해서」는 우리 쪽에서 정한 글이다 |

## 테이프로 옮긴 recorded.spec(2026-11-09)

| 본 것 | 근거 |
|---|---|
| 지금의 Agent 도구는 `run_in_background` 를 적지 않아도 하위 에이전트를 백그라운드로 띄운다. 먼저 「시작했다」고 답하고, 보고(`SubagentHandback`)가 오면 다시 깨어 요약을 전한다. 옛 Task 도구는 답이 올 때까지 기다렸다 | 테이프 `recordings/subagent` |
| 그 하위 에이전트는 작업 목록(`background_tasks_changed`)에 `local_agent` 로도 오는데, 호출한 호출의 번호(`tool_use_id`)를 싣지 않는다. 설명만 같다. 그래서 사이드 패널에 같은 일이 두 줄로 섰고, 같은 설명의 호출로 잇게 고쳤다(`packages/session/src/background.ts`) | DB 의 이벤트(e2e 세션) |
| 백그라운드 작업이 남은 턴은 첫 결과 뒤에도 흐름이 닫히지 않고, 작업이 끝나면 다시 깨어 둘째 결과를 낸다. 첫 결과에서 뜨기를 멈추면 그 뒤의 모델 호출이 테이프에 남지 않아, `npm run record` 는 결과 뒤 15초 동안 조용해야 끝난 것으로 본다 | 테이프 `recordings/background-task` · `subagent` |
| Haiku 5.5 는 「백그라운드로 띄우고 알림을 기다려」를 듣지 않고 끝나기를 기다리는 명령을 따로 실행하기도 한다. 말에 「기다리는 명령은 따로 실행하지 말고」를 더하자 알림을 기다렸다 | 테이프 `recordings/background-task`(첫 버전과 둘째 버전) |
| 배포의 세션은 `work/` 에서 고쳐 「바뀐 파일」 카드(`files.changed`)와 세션 정보의 결과물이 서지 않는다. 둘은 드라이브에 새 버전을 올릴 때만 선다. 옛 녹화는 배포 없는 세션에서 떠서 카드가 있었다 | 테이프 `recordings/npm-link-haiku` |

## 사람의 브라우저(확장, 2026-11-09)

결정은 `docs/decisions/2026-11-09-사람이-앉아-있을-때는-그-사람의-브라우저를-확장으로-잇는다.md` 에 있습니다. 이 컨테이너에서 창을 실물 모드(`KERNEL_MODE=real`, 로컬 실행기)로 띄웠습니다.
빌드한 확장을 Playwright 의 Chromium(headless, 에이전트 프록시를 거침)에 올렸습니다. 테스트용 사본에만 `http://localhost/*` 권한을 미리 넣었습니다.
그 확장에 「나」의 연결 코드를 넣은 뒤 하모니와의 DM 에 한 턴을 보냈습니다. 녹화는 `recordings/20261109-071134.jsonl` 입니다.

| 본 것 | 근거 |
|---|---|
| 확장에 연결 코드를 넣자 2초 안에 긴 폴링이 창에 닿아 그 코드가 「연결됨」이 됐다 | 실물 |
| 모델이 `mcp__os__browser_open`(https://example.com)을 호출하자, 권한 방식이 「자동」인데도 승인 카드가 섰다. 카드의 자리는 `{ place: "browser-site", name: "example.com" }` 였다 | 실물(녹화의 `permission.asked`) |
| 허용하자 확장이 「OS Playground」 묶음에 새 탭을 열었다. 도구의 답은 `{ tabId: "t1", title: "Example Domain", url: "https://example.com/" }` 였고, 허용에서 답까지 4초가 걸렸다 | 실물 |
| `browser_snapshot` 은 1초 만에 답했다. 답에는 접근성 트리의 글(제목 · 문단 · 링크에 `[ref=e1]`)이 실렸다 | 실물 |
| 턴은 3턴 · 16.2초 · $0.149 로 끝났고, 모델이 쪽의 제목과 첫 문단을 옮겨 답했다 | 실물(녹화의 `session.finished`) |
| 누르기 · 넣기 · 탭 옮기기, 그리고 허락하지 않은 사이트로 넘어갔을 때 거절하는 것은 실물로 재지 않았다. 시나리오 테스트(`system-tools/browser.test.ts`)만 있다 | 재지 않았다 |
| 확장의 설정 화면이 권한을 청하는 길(사람이 Chrome 의 허용 창을 누른다)은 돌려 보지 않았다 | 재지 않았다 |
| 녹화는 옛 꼴(JSONL)로 남았다. 새 테이프(`npm run record`)는 시나리오를 창 혼자 실행하는 방식이라, 확장을 띄우는 이 턴을 그 도구로 뜨지 못했다 | 실물에서 본 것 |

### 긴 쪽 나눠 읽기(2026-11-09)

`browser_snapshot` 이 한 번에 12,000 글자까지만 싣고 `offset` · `find` 로 이어 읽게 한 뒤, 같은 방식으로 하모니의 DM 에 「위키백과 서울특별시 쪽에서 서울의 인구를 찾아 줘」를 보냈습니다.

| 본 것 | 근거 |
|---|---|
| 쪽의 접근성 트리는 32,727줄이었다. 첫 `browser_snapshot` 은 1–393줄(약 13,200 글자)만 싣고 끝에 「이어 읽으려면 offset: 393, 찾으려면 find」를 적었다 | 실물 |
| 모델은 다음 호출에서 스스로 `find: "인구"` 를 썼다. 「인구」가 든 줄 201곳 가운데 앞의 87곳이 줄 번호와 함께 약 12,700 글자로 왔다. 모델은 거기서 「2025년 말 주민등록인구는 9,299,548명」을 찾아 답했다 | 실물 |
| 그 턴의 컨텍스트는 27,764 → 42,764 토큰(+15,000)이었다. 한글 쪽에서 snapshot 두 번(약 25,900 글자)이 1만 5천 토큰쯤이니, 글자당 0.58 토큰 안팎이다 | 실물(`context.usage`) |
| 같은 DM 의 다음 턴 둘은 처음부터 `find: "주민등록인구는"` 만 호출해 839 글자를 받았고, 컨텍스트는 턴마다 약 1,000 토큰씩 늘었다. 비용은 첫 턴 $0.25, 다음 턴 $0.04 씩이었다 | 실물(`session.finished` 의 누계 비용 차) |
| 나눠 읽기 전이었다면 한도(65,536 글자)에서 잘려 snapshot 한 번이 3만 토큰을 넘었을 것이다 | 추측(글자당 토큰으로 셈함) |
| 모델이 같은 주소를 턴마다 `browser_open` 으로 다시 열어 탭이 셋 쌓였다. 이미 연 탭을 다시 쓰게 하면 줄어든다 | 실물 |
| 앞선 실행이 승인 카드에서 멈춘 채 끝나면, 그 DM 의 다음 메시지는 대기열에 서서 카드에 답할 때까지 실행되지 않았다 | 실물 |

## 테이프로 옮긴 배포의 메모리(2026-11-10)

| 본 것 | 근거 |
|---|---|
| 「메모리에 적었어요」 알림(`memory.written`)을 내는 곳이 커널에 없었다. 메모리를 드라이브의 `memory/` 와 메모리 도구로 옮긴(2026-11-06) 뒤로 실물 세션에서 서지 않았고, 옛 녹화에는 그 이벤트가 적혀 있어 e2e 가 놓쳤다. 이제 메모리 도구가 쓰기에 성공하면 화면 상태가 그 자리에서 알린다(`packages/session/src/view-notices.ts`) | 테이프 `recordings/deployment-memory` 의 재생 |
| Haiku 5.5 는 DM 에서 선호를 `/memories/dm/MEMORY.md` 에 적고, 그 DM 을 보관한 뒤 같은 배포와의 새 DM 은 시스템 프롬프트에 실린 그 메모리로 답한다. 같은 정의의 다른 배포는 메모리가 비어 있다 | 테이프 `recordings/deployment-memory` · `memory-other-deployment` |
| 한 테이프에 두 세션의 호출이 섞이면 첫 호출의 마지막 메시지가 같아 앞 세션의 답과 짝지어진다. 뜰 때 줄마다 몇 번째 세션인지 적고, 재생은 그 세션의 줄 안에서만 짝짓는다 | 같은 테이프의 첫 재생 |

## 테이프로 옮긴 앱 화면(2026-11-10)

| 본 것 | 근거 |
|---|---|
| 배포의 세션은 붙인 앱의 도구만 싣는다. 이벤트 녹화의 재생은 도구를 실행하지 않아 앱을 붙이지 않은 배포에서도 화면이 섰지만, 테이프로 실행하면 「No such tool available」로 실패한다. 앱 e2e 는 배포에 앱을 붙이고 보낸다(`sendWithApp`) | 테이프 `recordings/app-cards` 의 첫 재생 |
| 도구가 끝나기 전에 화면이 서면 `window.openai.toolOutput` 은 비어 있고, 답은 나중에 `openai:set_globals` 로 온다. 본보기 앱의 목록 화면은 그 이벤트에서 `toolOutput` 을 읽지 않아 「카드가 없어요.」에 머물렀다. 옛 재생은 답이 온 뒤에 화면을 띄워서 가려졌다 | 같은 재생 · `examples/sample-app/widget.html` |
| 실행되는 호출이 있을 때 선 도구 묶음은 펴진 채로 선다. 테이프는 턴 가운데 화면이 서므로, 끝난 묶음을 보려면 다시 읽는다 | 같은 재생 · `CallsGroup` |
| Haiku 5.5 는 같은 첫 메시지에 `ToolSearch` 로 두 앱 도구를 불러온 뒤 `add_card` · `list_cards` 를 함께 호출한다(옛 녹화에는 도구 검색이 없었다) | 테이프 `recordings/app-cards` |
| 창은 화면의 문서를 짓고 프록시가 준비됐다고 할 때 넘긴다. 그 사이에 온 도구의 답은 `openai/set_globals` 로 보내도 안쪽 문서가 아직 없어 사라졌고, 넘긴 문서는 지을 때의 빈 답을 실었다. 이제 넘길 때의 값으로 문서를 다시 짓는다(`WidgetFrame`). 프록시는 `document.write` 로 문서를 넣어 흉내가 그 자리에서 서므로, 넘긴 뒤의 메시지는 사라지지 않는다 | 같은 재생을 여러 번 돌려 본 것 · `sandboxProxy.ts` |
| 연결하지 않은 지켜지는 앱은 모델에 넘기지 않아(`app-turn.ts`), 테이프로 실행하면 도구가 「No such tool available」로 실패하고 화면이 서지 않는다. 옛 녹화의 재생은 도구 호출 이벤트를 그대로 내서 연결 전의 화면 자리가 섰다. 그래서 OAuth e2e(`app-oauth.spec.ts`)는 옛 녹화 `20261105-024210` 에 남기고, 테이프는 다른 첫 메시지(「…카드 목록을 화면으로 보여 줘」)로 떴다. 옛 재생을 걷을 때 이 e2e 를 연결한 뒤 보내는 흐름으로 다시 짠다 | Postgres 위의 `pr:check` 재생 |

## 테이프로 옮긴 DM 의 넓은 쓰기(2026-11-10)

| 본 것 | 근거 |
|---|---|
| Haiku 5.5 는 「마케팅 팀의 드라이브 공간에」라는 말에 `drive_list` 로 공간을 본 뒤, 결과의 `{"space":"team:…","name":"마케팅"}` 에서 번호를 옮겨 `drive_write` 에 싣는다. 테이프에는 그 번호가 `team:{{id:마케팅}}` 하나로 남았고 다른 번호는 없었다 | 테이프 `recordings/widening-team-memo` |
| 자동 방식이어도 DM 보다 넓은 팀 공간에 쓰려 하면 「마케팅 공간에 써도 될까요?」를 묻고, 허용하면 메모가 지금 조직의 팀 공간에 선다(옛 재생은 DB 에 쓰지 않았다) | 같은 테이프의 재생 · `widening.spec.ts` |

## 앱 화면의 공유(2026-11-10, 3a)

결정은 `docs/decisions/2026-11-10-앱-화면의-공유는-공유한-때의-복사본이고-보기만-한다.md` 에 있습니다. 공유는 모델을 호출하지 않아 새 녹화를 뜨지 않았고,
앱 테이프 `recordings/app-cards` 의 재생 위에서 쟀습니다.

| 본 것 | 근거 |
|---|---|
| DM 의 화면을 공유하면 확인을 받은 뒤 링크가 서고, 같은 조직의 동료(이서연)가 그 링크로 화면만 본다. 공유를 끝내면 링크는 404 다 | e2e(`apps/shell/e2e/widgets.spec.ts`). e2e 는 사진을 찍지 않고, 기다리는 얼굴과 채운 화면을 손으로 찍어 PR 에 견줬다 |
| 공유한 화면을 열 때 앱 서버의 `resources/read` 가 호출되지 않고, 앱을 삭제해도 공유는 열린다 | 시나리오(`packages/kernel/src/widget-shares.test.ts`, 작은 MCP 서버가 읽은 횟수를 센다) |
| 공유한 화면 안의 앱 단추(「끝내기」 등)가 그대로 보인다. 누르면 다리가 「공유한 화면은 보기만 할 수 있어요.」로 거절하지만 앱이 그 실패를 어떻게 보이는지는 앱마다 다르다 | 손으로 찍은 사진은 시험 복사본이라 앱 단추가 없었다. 누른 뒤의 모습은 재지 않았다(추측) |
| 클로드 아티팩트의 공유 화면(누가 언제 공유했는지 · 다시 공유)의 글과 자리 | 추측. 사진으로 견주지 않았다 |

## 앱 화면의 공개 링크(2026-11-10, 3b)

결정은 `docs/decisions/2026-11-10-앱-화면의-공개-링크는-해시만-두고-앱-이름과-날짜만-보인다.md` 에 있습니다. 모델을 호출하지 않아 새 녹화를 뜨지 않았고,
앱 테이프 `recordings/app-cards` 의 재생 위에서 쟀습니다.

| 본 것 | 근거 |
|---|---|
| DM 의 화면을 조직에 공유한 뒤 공개 링크를 켜면 한 번 더 확인하고 링크가 선다. 로그인하지 않은 브라우저가 그 링크로 로그인 화면을 거치지 않고 앱 이름 · 날짜 · 화면만 본다. 끄면 404 다 | e2e(`apps/shell/e2e/widget-shares.spec.ts`), 화면 사진 `widget-public-share.png` |
| 공개 쪽의 응답에 `X-Robots-Tag: noindex, nofollow` 와 `Referrer-Policy: no-referrer` 가 실린다 | 같은 e2e |
| 공개 링크로 열 때 앱 서버의 `resources/read` 가 호출되지 않는다 | 시나리오(`packages/kernel/src/widget-shares.test.ts` 의 「앱 화면 공유의 공개 링크」) |
| 로컬의 파일 DB 로 앱 e2e 를 실행하면 앱 도구가 「No such tool available」로 실패해 화면이 서지 않았다. 새로 세운 Postgres 위에서는 통과했다. 지난 e2e(OAuth)가 남긴 앱 상태 탓으로 본다 | 같은 e2e 를 두 DB 에서 돌려 본 것(추측) |
| 클로드 아티팩트의 공개 링크가 무엇을 보이는지(만든 사람 · 조직) | 추측. 사진으로 견주지 않았다 |

## 테이프로 옮긴 코디네이터의 채널 세션(2026-11-10)

| 본 것 | 근거 |
|---|---|
| 팀 채널의 테이프는 세션 둘의 줄로 나뉜다. 코디네이터의 채널 세션(0번)이 사람의 메시지 · `thread_done` 으로 실행한 턴 · 사람의 「완료하기」로 실행한 턴 셋을 잇고, 카피의 스레드 세션(1번)은 멘션을 뗀 말을 첫 메시지로 받는다. 실행한 턴은 같은 세션의 줄로 짝지어진다 | 테이프 `recordings/channel-coordinator` |
| Haiku 5.5 의 코디네이터는 첫 턴에 `plan_view` · `channel_read` · `drive_list` 를 호출한다. `channel_read` 에 실은 팀의 번호는 브리핑 글에서 읽어 이름이 짝지어지지 않으므로 이름표가 턴(`{{id:#1}}`)으로 적혔고, 재생에서도 브리핑의 첫 번호라 맞았다 | 같은 테이프 · `channel-session.spec.ts` |
| 옛 녹화에서 팀장이 깨어 고치던 채널 요약(`summary_update`)은 2026-11-06 에 걷은 도구였다. 새 테이프의 팀장은 깨어나 메모리를 보고 고칠 것이 없다고 답한다 | 같은 테이프 |

## 테이프로 옮긴 말 전하기와 프로젝트 채널(2026-11-10)

| 본 것 | 근거 |
|---|---|
| 팀장의 채널 세션과 리서처의 스레드 세션은 에이전트가 연 세션이다. 첫 메시지(카피가 `coordinator_send` 로 전한 말 · 팀장이 `thread_open` 으로 쓴 위임장)를 모델이 지어 시나리오에 없으므로, 뜰 때 세션마다의 첫 메시지를 테이프에 적고(`kind: "session"`) 재생은 그 첫 메시지로 제 줄을 찾는다. 첫 메시지는 테이프에서 나온 모델의 글이라 재생에서도 같다(DB 번호만 다르다) | 테이프 `recordings/channel-relay` |
| 처음 뜬 테이프에서 리서처가 `Bash` 로 자리의 `drive/` 를 뒤지고, 웹 검색 · 가져오기까지 호출했다. 재생에서는 그 폴더가 없어 `cd` 가 실패하고 작업 폴더가 바뀌지 않아 다음 요청의 마지막 메시지가 테이프와 달라졌고, 턴이 `thread_done` 없이 끝났다. 팀 채널의 배포는 셸 · 웹을 끄고(`configs` 의 `enabled: false`) 다시 떴다 | 같은 테이프의 첫 재생 |
| 팀의 메모리 경로(`/memories/team/마케팅-c17349/…`)는 팀 번호의 앞자리를 슬러그에 담는다. 이름표는 UUID 만 바꾸므로 재생에서 이 경로의 메모리 쓰기는 없는 자리로 거절된다. e2e 는 메모리를 단언하지 않는다 | 같은 테이프 |
| 프로젝트 채널의 코디네이터(팀장)는 `plan_view` · `channel_read` · `drive_list` 로 채널을 보고, 채널이 비어 있으면 근거가 없다고 답한다 | 테이프 `recordings/project-coordinator` |

## 옛 이벤트 재생을 끄고 잰 것(2026-11-11)

| 본 것 | 근거 |
|---|---|
| 옛 이벤트 재생을 끄면 커널 시험 47개가 깨진다. 승인 · 채널 실행하기 · 세션 · 브리핑 · DM 의 시나리오가 그 재생을 모델 없는 턴의 실행기로 쓴다. e2e 는 `app-oauth.spec.ts` 넷만 옛 앱 녹화에 기댔다 | 재생을 끈 빌드로 실행한 커널 시험과 e2e 전체(98 통과, 테이프 없는 안내 1 실패, oauth 5 미실행) |
| 섞인 인증의 자리에서 연결하지 않으면 보드(`add_card`)는 앱이 토큰 없이 거절해 카드를 싣지 못하고, 카드는 목록 화면(`list_cards`, noauth)에 선다. 읽기 범위만 받은 연결에서는 `add_card` 가 막혔다고 적혀 있으면 모델에 가지 않아 화면이 하나다(앞 턴의 거절이 적혔는지에 따라 하나 또는 둘) | `app-oauth.spec.ts` 의 테이프 재생 |
| 본보기 앱의 카드는 서버의 메모리에 남아, 앞 테스트가 끝낸 카드는 다음 테스트에서도 끝낸 채다. 옛 재생은 녹화의 결과를 내서 가려졌다. 쓰는 도구가 거절되는 장면은 카드를 `/cards` 로 먼저 되돌린다 | 같은 재생 |

## 대화 안 화면의 프레임 머리(2026-11-10, 4단계)

1단계 · 2a 의 결정 문서가 남긴 「대화 안의 화면에는 프레임의 머리가 없다」를 메웠습니다. 화면만 바꿔 새 녹화를 뜨지 않았습니다.

| 본 것 | 근거 |
|---|---|
| 답이 온 대화 안의 화면 위 오른쪽에 「옆에 열기 · 크게 보기 · 작은 창 · 댓글 · 공유」가 한 줄로 서고, 「공유」를 누르면 크게 보기를 거치지 않고 공유 대화 상자가 열린다 | e2e(`apps/shell/e2e/widget-shares.spec.ts` 의 공개 링크 테스트), 화면 사진 `widget-inline-tools.png` |
| 앱이 제 「크게 보기」 단추를 따로 두면 프레임의 「크게 보기」와 같은 이름이 둘 선다. 둘 다 같은 자리로 간다 | 같은 사진 |
| 클로드 아티팩트의 대화 안 머리(제목 · 단추의 자리) | 추측. 사진으로 견주지 않았다 |
| 대화와 다른 자리 사이를 옮기면 iframe 이 다시 뜨는 것은 그대로다. 2026-11-11 에 풀었다(아래 「대화 안 화면을 층에 세우기」) | 코드(`AppWidget.tsx`) |

## 조직의 공유 목록(2026-11-11, 5단계)

결정은 `docs/decisions/2026-11-11-조직의-공유-목록은-구성원-누구나-보고-대화-링크는-볼-수-있는-사람에게만-선다.md` 에 있습니다.

| 본 것 | 근거 |
|---|---|
| 동료(이서연)의 「공유한 화면」 목록에는 「나」의 DM 화면 공유가 서지 않고, 링크로는 열린다. 만든 「나」의 목록에는 「대화 보기」와 함께 서고, 「공유 끝내기」는 확인 창을 거친다 | e2e(`apps/shell/e2e/widget-shares.spec.ts` 의 조직 공유 · 공개 링크 테스트), 화면 사진 `drive-shares.png` |
| 대화의 번호는 볼 수 있는 사람에게만 실리고, 만든 사람이 빠진 공유는 목록에서 빠진다 | 시나리오(`packages/kernel/src/widget-shares.test.ts` 의 「조직의 공유 목록」) |
| 막 띄운 서버에서 처음 실행되는 앱 e2e 가 앱 안의 단추로 청한 자리 바꾸기(모달 · 크게 보기)를 놓치는 일이 있다. 같은 테스트를 데운 서버에서 세 번씩 실행하면 통과한다 | e2e 를 여러 번 돌려 본 것(추측) |

## DB 에 둔 「항상 허용」(2026-11-11)

실물 턴이 디스크의 설정을 읽지 않게 하고(`settingSources: []`), 「항상 허용」의 규칙을 DB 에 (조직, 자리, 허락한 사람)마다 둔 뒤 시나리오 `always-allow` 를
다시 떴다(Haiku 5.5 · 낮음 · 승인 요청, 새 배포와의 DM, 두 턴, $0.0043). 결정은
`docs/decisions/2026-11-11-턴은-작업-폴더의-설정을-읽지-않고-항상-허용은-DB에-자리와-사람마다-둔다.md` 다.

| 본 것 | 근거 |
|---|---|
| 첫 차례는 `Bash`(`node src/index.js`)를 한 번 묻고 「항상 허용」의 단추가 섰다. 둘째 차례는 같은 명령을 묻지 않고 돌렸다. 두 차례에 `permission.asked` 는 하나다 | 테이프 `recordings/always-allow` 를 뜬 세션의 사건(파일 DB) |
| 규칙을 SDK 에 넘긴 길은 인라인 설정이다. 명세의 `settings.permissions.allow` 에 `Bash(node src/index.js)` 를 싣고 `Options.settings` 로 넘기면, `settingSources` 가 비어 있어도 클로드 코드가 그 규칙으로 묻지 않는다. `allowedTools` 는 써 보지 않았다 | 같은 세션 |
| SDK 의 제안(`addRules` · `allow` · `Bash` · `node src/index.js`)을 `destination: "session"` 으로 바꿔 돌려주면 작업 폴더에 `.claude/` 가 생기지 않는다. 뜬 뒤 자리의 `work/` 에는 `.git` · `README.md` · `package.json` · `src` 뿐이었다 | 뜬 자리의 디스크 |
| DB 에는 그 자리(`<배포>/dm:<사람>`)와 그 사람의 줄 하나(`Bash` · `node src/index.js`)가 적혔다 | 뜬 뒤의 파일 DB(`permissionRules`) |
| 클로드 코드는 규칙 글을 `도구(내용)` 으로 읽고, 내용의 `\\` · `\(` · `\)` 를 되돌린다. 내용이 비었거나 `*` 면 그 도구의 호출 모두다 | SDK 0.3.318 의 CLI 바이너리에서 읽은 것(규칙 글을 읽는 함수) |
| 권한 방식 바꾸기 · 폴더 더하기의 제안도 `session` 으로 돌려주므로 다음 턴에는 이어지지 않을 것이다 | 추측(SDK 의 타입 `PermissionUpdate` 에서 읽었고 실물로 재지 않았다) |

## 화면 댓글의 실시간 갱신(2026-11-11, 6단계)

결정은 `docs/decisions/2026-11-11-화면-댓글은-보는-동안-창이-다시-읽어-실시간처럼-세운다.md` 에 있습니다.

| 본 것 | 근거 |
|---|---|
| 같은 세션을 먼저 연 두 번째 탭에서 댓글 모드를 켜 두면, 첫 탭에서 남긴 댓글의 핀이 새로고침 없이 선다 | e2e(`apps/shell/e2e/widgets.spec.ts` 의 댓글 테스트) |
| 다른 탭이 댓글 모드를 켜지 않았으면 핀은 서지 않는다. 핀은 댓글 모드에서만 화면에 보낸다(2a) | 같은 e2e 를 처음 짤 때 본 것 |
| 클로드 아티팩트가 댓글을 밀어 주는지 다시 읽는지 | 추측. 확인하지 않았다 |
| 버전 창구(`GET …/comments/version`, 2026-11-11)를 두고 나서, 아무것도 바뀌지 않은 동안 4초마다 오가는 것은 스레드 목록이 아니라 버전 한 줄이다. 열기 · 답 · 고치기 · 해결 · 다시 열기 · 삭제하기마다 버전이 바뀐다 | 시나리오(`packages/kernel/src/widget-comments.test.ts`)와 규칙(2026-11-12 이후 `apps/shell/src/lib/commentLive.test.ts` 가 신호로 받는 규칙을 잰다). 두 탭의 e2e 는 이 변경에서 다시 실행하지 않았다 |
| 해결했다 다시 열면 버전이 해결 전의 값으로 돌아간다. 값이 스레드 줄의 지문이라 같은 줄이면 같은 값이고, 창은 마지막으로 안 값과만 견주어 그래도 다시 읽는다 | 시나리오를 처음 짤 때 본 것(「버전은 매번 새 값」으로 짠 단언이 실패했다) |


## 공개 링크를 막는 조직 설정(2026-11-11, 7단계)

결정은 `docs/decisions/2026-11-11-조직-소유자는-공개-링크를-막고-막으면-이미-있는-링크도-걷는다.md` 에 있습니다.

| 본 것 | 근거 |
|---|---|
| 소유자가 구성원 화면 아래 「공개 링크 허용」을 끄고 확인 창의 「끄기」를 누르면, 방금 만든 공개 링크가 로그인하지 않은 브라우저에서 404 다. 공유 대화 상자를 다시 열면 「이 조직에서는 공개 링크를 쓸 수 없어요.」와 다음 걸음(소유자에게는 조직 설정)만 서고 만들기 단추가 없다 | e2e(`apps/shell/e2e/widget-shares.spec.ts` 의 공개 링크 테스트) |
| 다시 허용해도 막기 전의 링크는 열리지 않는다 | 시나리오(`packages/kernel/src/widget-shares.test.ts` 의 「공개 링크의 조직 설정」), 계약(`packages/agents/src/contract-widget-shares.ts`) |
| 클로드 아티팩트에 조직이 공개 링크를 막는 설정이 있는지 | 추측. 확인하지 않았다 |

## 대화 안 화면을 층에 세우기(2026-11-11)

결정은 `docs/decisions/2026-11-11-대화-안의-앱-화면도-층에-서고-대화에는-빈-자리만-둔다.md` 에 있습니다. 화면만 바꿔 새 녹화를 뜨지 않았습니다.

| 본 것 | 근거 |
|---|---|
| 대화 안의 화면을 대화의 DOM 이 아니라 층에 세우면, 대화와 크게 보기 · 사이드 패널 · 작은 창 사이를 오가도 화면의 창에 남긴 표시가 그대로다 | e2e(`apps/shell/e2e/widgets.spec.ts` 의 자리 옮기기 테스트). 이 작업에서는 실행하지 못했다 |
| 화면을 대화의 스크롤러 밖에 세우면 화면 위의 휠과 화면 안의 `scrollIntoView` 를 브라우저가 대화가 아니라 화면의 조상에게 넘긴다. 그 조상을 스크롤 칸으로 두고 굴러간 만큼을 대화로 넘긴다 | 추측(브라우저의 스크롤 넘기기 규칙에서 읽었다). 실물 브라우저로 재지 않았다 |
| 대화의 스크롤러(`message-scroller`)는 사람이 굴렸는지를 휠 · 터치 · 키 이벤트로 안다. 넘긴 스크롤에는 지어낸 휠 이벤트를 함께 보내 맨 아래 따라가기를 멈춘다 | `@shadcn/react` 의 `message-scroller` 번들에서 읽은 것(`onWheel` → `userScrollIntent`) |
| 휠의 부드러운 스크롤이 실행되는 동안 스크롤 위치를 고치면 브라우저가 그 스크롤을 멈춘다. 그래서 가두는 칸은 멈춘 뒤에만 제자리로 되돌린다 | 추측. 실물로 재지 않았다 |

### 승인 질문에 SDK 가 싣는 제안의 모양(2026-11-11)

「항상 허용」으로 적을 규칙을 승인 카드에 보인 도구와 묶기 전에, 도구마다 SDK 가 어떤 제안(`canUseTool` 의 `suggestions`)을 주는지 실물로 보았다.
SDK 0.3.318 · Haiku 4.5 · 승인 요청(`default`) · `settingSources: []` 로 `query()` 를 바로 열고, 빈 작업 폴더에서 도구를 하나씩 호출하게 했다
(두 번, 합쳐 $0.07). DB 와 창은 거치지 않았고 그 스크립트와 로그는 남기지 않았다.

| 본 것 | 근거 |
|---|---|
| Bash 는 명령 글 그대로의 규칙 하나를 제안한다(`addRules` · `allow` · `localSettings` · `Bash` · `node src/index.js`). `npm --version` · `python3 -c 'print(1)'` · `&&` 로 이은 명령도 접두(`:*`) 없이 명령 전체였다. 글 없는 `Bash` 는 한 번도 오지 않았다 | 실물 호출 |
| 리다이렉트(`>`)나 `rm` 이 든 명령은 규칙 곁에 폴더 더하기(`addDirectories`, `session`)를, `rm` 은 권한 방식 바꾸기(`setMode` · `acceptEdits`, `session`)까지 함께 제안했다 | 실물 호출 |
| 작업 폴더 밖 읽기(`Read`)는 `Read` 의 규칙 하나(`//tmp/…/**`)를 `session` 으로 제안했다 | 실물 호출 |
| 파일 고치기(`Edit` · `Write`)는 규칙 없이 권한 방식 바꾸기(`acceptEdits`, `session`)만, 작업 폴더 밖에 쓰는 `Write` 는 폴더 더하기를 더해 제안했다. 그래서 2026-11-11 부터 이 질문에는 「항상 허용」이 서지 않는다 | 실물 호출 |
| `WebFetch` 는 `domain:example.com` 규칙을, 앱(MCP) 도구는 글 없는 그 도구 이름(`mcp__probe__add_card`)을 `localSettings` 로 제안했다 | 실물 호출 |
| 어느 도구도 물은 도구와 다른 이름의 규칙을 제안하지 않았다. 다른 이름으로 제안하는 짝(파일 도구 묶음 같은 것)은 보지 못해 도메인에 짝의 표를 두지 않았다 | 실물 호출 |
| 읽기만 하는 셸 명령(`git status`)은 묻지 않고 실행됐다 | 실물 호출 |

## 하모니가 돌리는 프로젝트(2026-11-17)

| 본 것 | 근거 |
|---|---|
| AI Gateway 를 지나 뜬 테이프는 요청의 모델을 `anthropic/claude-haiku-5.5` 로 적는다. Console 키로 재생하면 `claude-haiku-5-5` 로 물어 짝이 맞지 않았다. 지금은 짝짓기 키에서 둘을 같은 모델로 접는다(`tape.ts` 의 `modelKey`) | 녹화 `project-harmony`(첫 녹화) |
| 같은 말로 맡겨도 하모니는 녹화마다 `thread_send` 와 `thread_open` 을 번갈아 고른다. 테스트는 하모니의 문장이 아니라 오른쪽 「세션」 탭에 선 줄로 확인한다 | 녹화 `project-harmony`(세 번 뜸) |
| 「끝내면 돼」라고 맡기면 리서처가 세 줄을 여러 메시지로 나눠 쓴 뒤 「답은 위 세 줄이고…」로 `thread_done` 을 불렀다. 하모니가 받은 끝 알림에는 마지막 답만 실려 「정리한 세 줄이 스레드에 남아 있지 않다」고 되물었다. 알림과 스레드의 말이 SDK 의 결과(마지막 메시지)만 읽은 것이 원인이었다. 지금은 그 턴에 쓴 글을 모두 잇는다(`turnReply`) | 갈아 끼운 녹화 `project-harmony` 의 둘째 판에서 보고, 코드에서 확인 |
| 고객 모드(세션 정보 레일이 없을 때)에서 사이드 패널을 처음 열면 대화 안의 앱 화면(iframe)이 다시 떴다. `react-resizable-panels` 의 `Group` 은 자식을 `[children, 미리보기들]` 의 첫 칸에 넣는데, 칸이 하나일 때 요소 하나를, 셋일 때 배열을 넘겨 React 가 첫 칸을 다른 것으로 보고 대화를 다시 세웠다. `ChatSplit` 이 늘 열쇠를 단 칸의 배열을 넘기게 고쳤다 | 탐침 e2e(대화 칸에 단 표지가 사라지는지)와 `apps.spec.ts`, 2026-11-17 |

## 실행 주체의 앱과 프로젝트의 승인(2026-11-18)

`docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md` 의 두 규칙을 Haiku 5.5 · 낮음 · 승인 요청으로 떴다. 둘 다 AI Gateway 로 떴다.

| 본 것 | 근거 |
|---|---|
| 새 배포와의 DM 에서 턴은 DM 을 연 사람이 추가한 앱(할 일 카드)을 싣는다. 그 서버는 `session.started` 의 MCP 서버 목록에 `connected` 로 서고, 모델은 도구 검색(`ToolSearch`)으로 그 도구(`mcp__sample-todo__add_card` …)를 찾아 이름을 답한다 | 녹화 `recordings/runner-apps`(호출 31개, $0.0041) · `runner-apps-recorded.test.ts` |
| 배포의 정의가 스킬로 가리키지만 실행 주체가 추가하지 않은 앱(`linear:triage` 의 linear)은 MCP 서버 목록에 없고, 턴의 첫머리에 `apps.missing`(`["linear"]`)이 선다. 모델은 그 앱이 없다는 것을 따로 말하지 않는다 | 녹화 `recordings/runner-apps` · `runner-apps-recorded.test.ts` |
| 프로젝트 채널에서 리서처를 멘션한 말의 스레드 세션은 `drive_read` → `Glob` → `Read` → `Edit` → `thread_done` 차례로 README 를 고치고, 승인 요청에서는 `Edit` 와 `thread_done`(쓰는 시스템 도구)이 승인을 묻는다 | 녹화 `recordings/project-approval` · `approvals.test.ts` |
| 멘션 없이 남긴 말을 「직접 하라」고 하면 코디네이터(팀장)의 채널 세션도 다른 팀원에게 넘기지 않고 `Read` → `Edit` 로 고치며 승인을 묻는다 | 녹화 `recordings/project-approval` · `project-control.test.ts` |
| 스레드가 먼저 끝나 그 알림이 코디네이터의 채널 세션을 열면, 그 세션의 첫 메시지가 빈 글로 적혀 테이프의 세션 줄(`kind: "session"`)이 빈 글이 된다. 그러면 첫 메시지가 빈 세션 모두가 그 테이프로 짝지어질 수 있어, 채널 세션을 말로 먼저 여는 차례로 다시 떴다 | 녹화(첫 번째 `project-approval`, 갈아 끼웠다) |
| AI Gateway 로 뜬 테이프의 모델 이름은 `anthropic/claude-haiku-5.5` 이고 Anthropic 길로 재생하는 요청은 `claude-haiku-5-5` 다. 짝짓기는 그 꼴의 차이를 걷고 견준다(`packages/session` 의 `pickCall`) | 녹화 `recordings/project-approval` · `recordings/project-coordinator` 의 `model` 칸 |
| 커널 시험에서도 테이프로 진짜 턴을 실행할 수 있다. 대리 창구 라우트 자리에 작은 HTTP 서버를 세우면(`testing/tape-replay.ts`) 실행기와 클로드 코드가 진짜로 돌고, 한 턴이 1~2초다 | `project-control.test.ts` · `approvals.test.ts` · `runner-apps-recorded.test.ts` |

## 자리의 샌드박스를 Ubuntu 이미지로(2026-11-19)

옛 런타임 `node24`(Amazon Linux)를 걷고 `vercel/sandbox/universal` 로 세우게 했다(`runner/vercel-sandbox.ts` 의 `SANDBOX_IMAGE`, 디스크 배치 버전 3).
이 컨테이너의 프록시 자격은 Sandbox API 에서 403 이라 어댑터를 그대로 실행하지 못했다. Vercel MCP 로 같은 이미지 · 같은 포트 · 설치 호스트만 연 정책의
샌드박스를 켜고, 어댑터가 보내는 명령(`ensureAgent` · `ensureRunner` · `ensureWork` · 브라우저 설치와 데몬)을 같은 순서 · 같은 사용자로 실행했다. 잰 뒤 삭제했다.

| 본 것 | 근거 |
|---|---|
| `universal` · `ubuntu` 둘 다 Ubuntu 26.04.1, glibc 2.43 이다. 기본 사용자는 `ubuntu`(uid 1000, 암호 없이 sudo), HOME 은 `/vercel`(755)이고 `/vercel/sandbox` · `/vercel/runtimes` 는 없다 | 실물 |
| `universal` 에는 Node 24.22(`/usr/local/bin`) · npm · git · python3 이 있고 `ubuntu` 에는 셋 다 없다. 그래서 `universal` 을 골랐다(사람의 결정) | 실물 |
| `ensureAgent` 가 `/vercel/sandbox` 를 기본 사용자의 것으로 먼저 세우면 SDK(`0.3.318`)가 9초에 깔리고, `os-agent` 는 그 Node 로 SDK 를 읽는다. `os-agent` 는 `.runner` 에 쓰지 못하고 sudo 가 없으며 `/vercel/.npmrc` 를 읽지 못한다 | 실물 |
| 작업 폴더는 `os-agent:ubuntu 2775`, 첫 커밋까지 `os-agent` 가 연다 | 실물 |
| 호스트 목록의 정책(`custom`)에서는 평문 http 가 어느 호스트로도 나가지 않는다(`example.com` 도 연결 거절). 같은 호스트의 https 는 200 이다. 이미지의 apt 목록은 `http://archive · security.ubuntu.com` 이라 `install --with-deps` 가 꾸러미를 찾지 못했다 | 실물 |
| apt 목록을 https 로 바꾸면 `--with-deps` 가 56초에 끝나고 Chrome 158 이 깔린다. 열린 호스트는 npm · `storage.googleapis.com` · `googlechromelabs.github.io` · `edgedl.me.gvt1.com` · `archive · security.ubuntu.com` 뿐이었다. `*.amazonaws.com` 은 더 열지 않는다 | 실물 |
| `os-agent` 의 데몬으로 `example.com` 을 열고 제목을 읽었고, 스트림은 9223 에서 `enabled` 다. 허용하지 않은 `github.com` 은 `net::ERR_NAME_NOT_RESOLVED` 로 1 을 낸다(Amazon Linux 때와 같다). 한국어 글꼴(Noto CJK)이 깔린다 | 실물 |
| `/vercel` 을 711 로 좁히고 그 안의 것(`sandbox` 밖)을 `go-rwx` 로 닫으면 `os-agent` 는 `/vercel/.config` · `.npm` 을 이름으로도 읽지 못하고 `seat` 에는 쓴다. 기본 사용자의 npm 은 그대로 된다 | 실물(보안 리뷰 뒤) |
| root 로 `LC_ALL=C sudo -l -U os-agent` 는 규칙이 없으면 `User os-agent is not allowed to run sudo on …` 를, 명령 하나(`tee`)만 허락하면 그 규칙을, `sudo` 무리에 넣으면 `(ALL : ALL) ALL` 을 찍고 셋 다 0 으로 끝난다. 그래서 종료 코드가 아니라 「not allowed」 글을 본다. 앞서 쓴 `su … sudo -n true` 는 좁은 규칙을 놓쳤다 | 실물(보안 리뷰 뒤) |
| 모델이 답하는 턴과 사람 쪽의 문지기 포트(9224)로 프레임을 받는 것은 이번에 재지 않았다 | 추측 |

## 자리의 데스크톱(2026-11-20)

모든 자리의 샌드박스에 Xvfb · openbox · D-Bus · AT-SPI 와 agent-desktop 1.3.1 을 깔고 턴마다 `os-agent` 로 띄우게 했다(`runner/sandbox-desktop.ts`).
앱은 아직 깔지 않고 사람이 화면을 보는 길도 없다(사람의 결정, 다음 단계). Ubuntu 이미지 때처럼 Vercel MCP 로 같은 이미지 · 같은 정책의 샌드박스를 켜고,
`ensureDesktop` · `startDesktop` 이 짓는 명령을 그대로 찍어 같은 사용자로 실행했다. 잰 뒤 삭제했다.

| 본 것 | 근거 |
|---|---|
| apt 목록을 https 로 바꾼 뒤 `apt-get update` · 꾸러미 다섯(`xvfb` · `openbox` · `dbus` · `at-spi2-core` · `fonts-noto-cjk`) · agent-desktop 까지 24~29초다. 받은 양은 약 85MB(글꼴 61MB 포함)이고 자리의 디스크는 330MB 쯤 는다 | 실물 |
| 창 관리자가 없으면 agent-desktop 이 창의 종류를 증명하지 못해 거절한다(`native_window_unproven`). openbox 를 띄우면 `status` 의 accessibility 가 `granted`, `list-apps` 가 `ok` 다 | 실물 |
| root 로 깐 `/usr/local/bin/agent-desktop` 은 `os-agent` 가 고치지 못한다 | 실물 |
| D-Bus 가 떠 있는지를 `pgrep -f "address=…"` 로 찾으면 띄우는 스크립트의 명령줄(같은 주소가 든다)에 걸려 D-Bus 를 띄우지 않았다. 명령줄의 맨 앞(`^dbus-daemon --session`)에 묶어 고쳤다 | 실물 |
| `pgrep … \|\| setsid nohup X &` 는 목록 전체를 하위 셸로 보내 그 셸이 X 의 부모로 남았다. `{ setsid nohup X & }` 로 고치니 두 번 띄워도 Xvfb · openbox · 접근성 버스가 하나씩이고 남는 셸이 없다 | 실물 |
| 모델이 실제 턴에서 `agent-desktop` 을 부르는 것과, 브라우저의 설치와 같은 자리에서 잇달아 까는 것은 실물로 재지 않았다(가짜 샌드박스의 시나리오만) | 추측 |

## Console 키를 Anthropic 이 거절하면 녹화가 「Not logged in」으로 끝난다(2026-11-23)

`npm run record -- project-harmony` 가 「실패한 세션이 있어요」로 끝났다. 실패한 세션에는 assistant 글 「Not logged in · Please run /login」과 비용 0 · 약 186초 · 1턴의
오류 결과만 남았다. 저장소의 길이 끊긴 것이 아니라 **이 컨테이너의 `CLAUDE_API_KEY` 를 Anthropic 이 받지 않은 것**이었다. 키는 커널의 차례대로
Console 키가 먼저라(`config.ts` 의 `routeOf`, 2026-11-04 사람의 요청) 게이트웨이 키가 있어도 쓰이지 않았다.

| 본 것 | 근거 |
|---|---|
| 이 컨테이너의 `CLAUDE_API_KEY`(`sk-ant-usr-` 로 시작하는 106자)로 `GET /v1/models` 를 부르면 401 `invalid x-api-key` 다. 지어낸 키(`sk-ant-api03-…`)와 같은 답이고, 키를 빼면 `x-api-key header is required` 라 머리는 바뀌지 않고 닿는다. 같은 컨테이너의 `AI_GATEWAY_API_KEY` 는 게이트웨이의 `count_tokens` 에 200 이다 | 실물 호출(2026-11-23, 값은 찍지 않았다) |
| 이 컨테이너의 `api.anthropic.com` 연결은 Anthropic 의 Egress Gateway 인증서(`Egress Gateway SDS Issuing CA`)로 열린다. 그 길이 키를 거절하게 만드는지, 키 자체가 Console 키가 아닌지는 여기서 가리지 못했다 | 실물 호출 · 키의 종류는 추측 |
| 키를 실행기에 넘기는 길은 그대로다. 대리 창구가 실행기에 `ANTHROPIC_BASE_URL`(창구) · `ANTHROPIC_AUTH_TOKEN`(대리 키) · 빈 `ANTHROPIC_API_KEY` 를 주고, 클로드 코드는 그 주소로 `Authorization: Bearer <대리 키>` 를 보낸다. 마지막으로 녹화가 떠진 2026-11-18 의 `main`(d144fc95)과 지금 사이에 `config.ts` · `turn-proxy.ts` · `runner/host.ts` · `local.ts` · `execute.ts` 의 키 · 환경 줄은 바뀌지 않았다 | 실물 호출(SDK 0.3.318 에 묶인 CLI · 401 을 주는 가짜 창구) · `git diff` |
| 위가 401 을 주면 클로드 코드는 같은 요청을 11번 되풀이하고 약 3분 뒤 비용 0 · 1턴의 오류 결과로 끝난다. 결과의 글은 위의 오류 글에 따라 다르다. Anthropic 의 글(`invalid x-api-key`)이면 「Not logged in · Please run /login」, 다른 글(`fake`)이면 「Failed to authenticate. API Error: 401 fake」다. 대리 키는 잘 실려 갔는데도 「로그인하지 않았다」고 말하는 셈이다 | 실물 호출(SDK 0.3.318 에 묶인 CLI · 401 을 주는 가짜 창구, 174초 · 178초) |
| 2026-11-17 · 18 의 `project-harmony` · `project-approval` · `runner-apps` 테이프는 AI Gateway 로 떴다. 테이프의 요청 모델이 `anthropic/claude-haiku-5.5` 다. 그때의 컨테이너에는 Console 키가 없었다고 본다 | 녹화 `recordings/project-approval` · `runner-apps`(위 「실행 주체의 앱과 프로젝트의 승인」) · 컨테이너는 추측 |
| Console 키를 비우면(`CLAUDE_API_KEY= ANTHROPIC_API_KEY= npm run record -- <이름>`) 게이트웨이로 뜨고, 두 테이프가 다시 떠졌다. `project-approval` 은 세 번 떠 $0.0099 · $0.0062 · $0.0062(남긴 것은 호출 85개 · 129초), `project-harmony` 는 한 번에 호출 80개 · 85초 · $0.0048 이다. 프로젝트 채널은 테이프 머리에 비용을 적지 않아($0) 세션마다 마지막 `session.finished` 의 비용을 더했다 | 녹화 `recordings/project-approval` · `recordings/project-harmony`(2026-11-23) |
| 「네가 직접 README.md 맨 끝에 「끝」 한 줄을 더해 줘」라고 하면 하모니의 채널 세션은 세 번 모두 `Edit` 가 아니라 `printf '끝\n' >> README.md` 의 Bash 로 고치며 승인을 물었다(2026-11-18 의 테이프는 `Read` → `Edit`). 그래서 `project-control.test.ts` 는 그 승인의 도구를 Edit 이나 Bash 로 받고, 시나리오의 설명도 도구를 가리지 않게 고쳤다 | 녹화 `recordings/project-approval`(세 번 뜸) |
| 리서처는 첫 줄 대신 셋째 줄에 마침표를 붙였다가 「I put the period on the wrong line」이라고 영어로 말한 뒤 되돌리고 첫 줄을 고쳤다. 그래서 `Edit` 의 승인이 세 번 섰다. 시험은 첫 승인으로 관문을 재고, 나머지는 만든 사람이 차례로 허용하며 턴을 끝까지 실행한다(`finish`) | 녹화 `recordings/project-approval`(남긴 판) · `project-control.test.ts` |
| 「스레드는 내가 확인하고 끝낼게」라고 맡기자 이번 리서처는 `thread_done` 을 부르지 않고 세 줄만 답했고, 시나리오의 「완료하기」(`complete`)로 끝났다. 2026-11-17 의 녹화에서는 스스로 끝냈다. 창의 e2e(`projects.spec.ts`)는 그 세션을 「유휴」에서 열어 「완료하기」를 누른다 | 녹화 `recordings/project-harmony`(2026-11-23) | 녹화 `recordings/project-approval` · `recordings/project-harmony`(2026-11-23) |

고친 것은 둘이다. 녹화는 창을 띄우기 전에 값이 들지 않는 호출로 키를 묻고, 거절되면 3분을 기다리지 않고 그 이유와 게이트웨이로 뜨는 길을 알린다
(`scripts/record/key-check.mjs`). 대리 창구는 위 모델이 401 · 403 을 주면 서버 기록에 「모델이 서버의 키를 거절했어요」를 남긴다(`turn-proxy.ts`).
배포한 서버와 샌드박스의 실물 턴도 같은 차례로 키를 고르고 같은 창구를 지나므로, 배포 환경의 Console 키가 거절되면 사람은 대화에서 「Not logged in」만 보고
원인은 Vercel 의 런타임 기록에 남는다.

## 프로젝트 보드 2단계의 녹화(2026-11-23)

작업 도구 · 작업 스레드 · 깨우는 규칙을 넣고(`docs/decisions/2026-11-23-프로젝트는-보드이고-에이전트는-작업을-담당해-작업-스레드에서-일한다.md`) 새 시나리오 `project-board` 를 뜨고
도구 · 브리핑이 바뀐 `project-harmony` · `project-approval` 을 다시 떴다. 모두 하이쿠 5.5 · 노력 낮음, `CLAUDE_API_KEY= ANTHROPIC_API_KEY=` 로 AI Gateway 를 썼다.
비용은 테이프 머리에 적히지 않아(프로젝트 채널) 그 녹화의 세션마다 `session.finished` 의 비용(SDK 가 셈한 값)을 더했다.

| 본 것 | 근거 |
|---|---|
| 「뿌리를 네가 만들고 담당하고, 자식을 리서처를 담당 후보로 만들라」는 말에 하모니는 `task_create`(뿌리) → `task_claim`(뿌리) → `task_create`(자식, `parent` · `candidate: "리서처"` · 브리프 그대로)를 차례로 불렀다. 자식의 부모 번호는 도구 결과의 이름표(`{{id:가을 캠페인 준비}}`)로 이어졌다 | 녹화 `recordings/project-board` |
| 리서처를 멘션해 「너를 담당 후보로 둔 할 일을 담당하라」고 하자 리서처는 `task_list` → `task_claim` 을 부르고 「작업 스레드가 열렸어요」라고만 답했다. 커널이 하모니의 이름으로 연 작업 스레드에서 리서처의 새 세션이 브리프(「웹을 쓰지 말고 아는 것만 세 줄로 정리한다.」)로 실행되어 세 줄을 쓰고 `thread_done` 을 불렀다. 그 작업이 완료로 서고, 하모니의 채널 세션이 끝난 스레드의 알림으로 실행되어 프로젝트의 MEMORY.md 를 만들고 정리했다. 하모니의 답은 리서처를 다시 실행하지 않았다 | 녹화 `recordings/project-board` · `board-recorded.test.ts` |
| 리서처가 담당했다는 답에 작업 번호의 앞 8자(`b37b052e…`)를 적었다. 도구의 답은 「번호는 화면이 쓰는 값이라 사람에게 말하지 않고 제목으로 호출한다」를 `task.*` 의 설명에는 아직 싣지 않았다 | 녹화 `recordings/project-board` · 설명에 싣지 않은 것은 코드 |
| `project-board` 는 모델 호출 13번(토큰 세기 94번)과 세션 셋(하모니 2턴 $0.0122 · 리서처의 멘션 스레드 1턴 $0.0046 · 작업 스레드 1턴 $0.0022)으로 $0.0190 · 112초였다 | 녹화 `recordings/project-board` · 그 세션의 이벤트 |
| `project-harmony` 를 다시 뜨자 하모니는 `thread_open` 이 아니라 `thread_send` 로 사람이 남긴 말의 스레드에 리서처를 불렀다(그 스레드에 리서처의 세션이 섰다). 리서처는 이번에도 스스로 끝내지 않았고 시나리오의 「완료하기」로 끝났다. 모델 호출 80개 · 107초 · $0.0079(하모니 2턴 $0.0058 · 리서처 1턴 $0.0021) | 녹화 `recordings/project-harmony`(2026-11-23 둘째) |
| `project-approval` 을 다시 뜨자 하모니는 이번에도 Bash 로 README 를 고치며 승인을 두 번 물었고, 리서처는 `Read` → `Edit` 한 번으로 첫 줄을 고친 뒤 스스로 `thread_done` 을 불렀다(지난 녹화의 세 번 고치기는 없었다). 모델 호출 84개 · 91초 · $0.0088(하모니 2턴 $0.0060 · 리서처 1턴 $0.0028) | 녹화 `recordings/project-approval`(2026-11-23 둘째) |
| 세 테이프를 합친 비용은 $0.0357 이다. 다른 테이프(단일 세션)는 도구 목록만 바뀌어(`plan_view` 가 빠지고 `task_*` 가 섰다) 다시 뜨지 않았다. 재생은 마지막 메시지로 답을 고르고 도구 목록의 어긋남은 세기만 하므로(`drifted`) 그대로 재생된다 | 녹화 · `packages/session/src/tape.ts` |

## 프로젝트 보드 3단계의 녹화(2026-11-23)

작업 감시자를 넣고(`docs/decisions/2026-11-23-작업-감시자가-준비된-할-일을-맡기고-멈춘-세션의-담당을-놓게-한다.md`) `project-board` 를 감시자의 흐름(사람의 말 한 번)으로
두 번 다시 떴다. 하이쿠 5.5 · 노력 낮음, `CLAUDE_API_KEY= ANTHROPIC_API_KEY=` 로 AI Gateway 를 썼다. 비용은 테이프 머리에 적히지 않아, 테이프의 답에 실린 토큰 수에
하이쿠 5.5 의 값(입력 $0.10 · 출력 $0.50 / 100만 토큰, 캐시 읽기는 입력의 0.1배, 캐시 쓰기는 1.25배로 셈)을 곱해 어림했다.

| 본 것 | 근거 |
|---|---|
| 첫 시나리오는 「일을 맡기거나 스레드를 열지는 말고 만들기만 해」였다. 하모니가 자식을 만들자마자 감시자가 리서처에게 맡겼고, 하모니는 「의도와 다르게 리서처가 바로 맡아 실행 중」이라고 사람에게 알렸다. 하모니는 뿌리를 담당하기 전에 자식을 먼저 만들려다 거절되고 담당한 뒤 다시 만들었으며, 뿌리를 만들 때 `candidate: "하모니"` 를 적었다. 완료 알림으로 실행된 턴에서는 뿌리를 `task_complete` 하려다 「자동 권한 검사가 막았다」고 답했다(사람 없는 턴의 `auto` 권한 방식) | 첫 녹화(테이프는 갈아 끼웠다) · 그 모델 호출의 답 |
| 시나리오를 「먼저 뿌리를 만들고 담당한 뒤 자식을 만들어라. 자식은 보드가 리서처에게 맡기니 스레드는 열지 말고 만들기만 해」로 고쳐 다시 뜨자, 하모니는 `task_create`(뿌리) → `task_claim` · `task_create`(자식, 한 번에 둘) 차례로 불렀다. 감시자가 리서처의 작업 스레드를 열어 브리프로 실행했고, 리서처는 세 줄을 쓰고 `thread_done` 으로 끝냈다. 하모니(부모의 담당자)의 채널 세션이 끝난 스레드의 알림으로 실행되어 `task_list` 로 완료를 확인하고 MEMORY.md 를 만들었다. 하모니는 「완료 처리는 담당자만 할 수 있어 제가 따로 할 일은 없다」고 답했다 | 녹화 `recordings/project-board` · `board-recorded.test.ts` |
| 하모니가 첫 답에서 작업 스레드의 번호 앞부분(`7f15778e-…`)을 적었다. 도구 설명의 「작업 번호는 사람에게 말하지 않는다」는 작업 번호만 말해, 작업 만들기의 답에 실린 스레드 번호는 걸리지 않았다 | 녹화 `recordings/project-board` |
| 다시 뜬 테이프는 모델 호출 10번(토큰 세기 74번) · 73초, 토큰은 입력 6,363 · 출력 3,830 · 캐시 읽기 189,447 · 캐시 쓰기 64,539 로 어림 $0.0125 다. 첫 녹화는 모델 호출 12번 · 111초 · 어림 $0.0135 라 둘을 합쳐 어림 $0.026 이다 | 테이프의 답 · 위의 셈(캐시 값의 배수는 추측) |

## 데스크톱의 앱과 화면 보기(2026-11-23)

기본 앱과 VNC 를 깔고 사람이 화면을 보게 했다(`docs/decisions/2026-11-23-데스크톱은-VNC-로-비추고-보는-사람은-보기만-한다.md`). Vercel MCP 로 같은 이미지 ·
같은 정책의 샌드박스를 켜서 쟀고, 화면 보기는 포트 9224 를 연 샌드박스에 이번 문지기만 따로 묶어 올려 이 컨테이너의 Playwright 에서 진짜 noVNC 로 붙었다. 잰 뒤 지웠다.

| 본 것 | 근거 |
|---|---|
| 기본 앱(mousepad · pcmanfm · galculator · lxterminal · LibreOffice 문서 · 표 · 발표 · gtk3)은 129개 꾸러미, 받는 양 146MB, 디스크 533MB, 28초다 | 실물 |
| `x11vnc -localhost` 는 `127.0.0.1:5900` 과 `[::1]:5900` 에서만 듣고 `RFB 003.008` 로 답한다 | 실물 |
| agent-desktop 은 mousepad 를 `mousepad`, LibreOffice 를 `soffice.bin` 으로 잡는다. LibreOffice 는 `launch` 직후에는 버스에 없고 몇 초 뒤 `list-apps` 에 선다 | 실물 |
| noVNC 1.7.0 이 문지기를 지나 x11vnc 에 붙어 화면을 그린다. 틀린 키는 4401 로 닫힌다 | 실물 |
| 보기만 하는 키는 noVNC 의 보기 모드를 일부러 꺼도 계산기의 7 이 눌리지 않고(0 그대로), 조작 키는 7 이 찍힌다. 입력은 문지기가 거른다 | 실물 |
| 데스크톱의 키로 브라우저를, 브라우저의 키로 데스크톱을 열지 못한다 | 시나리오(가짜 VNC) |
| 이 컨테이너에서는 apt 가 막혀 x11vnc 를 깔지 못했다. 그래서 샌드박스로 쟀다 | 실물 |
| 운영의 고용한 에이전트로 모델이 앱을 다루는 것은 아직 재지 않았다(사람이 운영에서 확인하기로 했다) | 추측 |

## 서버가 뜰 때 늦은 DB 에서 첫 요청이 밀리던 까닭(2026-11-24)

`skeleton-check` 의 늦추는 중계(응답마다 1200ms)를 로컬 Postgres 앞에 두고 `next start` 를 띄워, 첫 `/login` 응답까지의 시간과 기동 단계마다 DB 를 오간 수를 쟀다.
`/login` 은 DB 를 읽지 않는 쪽이라 그 시간이 곧 `instrumentation.ts` 의 `register()` 가 끝나는 때다. 오간 수는 `pg` 의 `Client.query` 를 센 값이다.

| 본 것 | 근거 |
|---|---|
| 기동에서 기다리던 것은 DB 넣기(2번) · 로컬 시드(빈 DB 103번, 시드가 선 DB 65번) · 하모니와 기본 프로젝트 맞추기 · 지울 바이트 비우기(1 + 조직 수)였다 | 실물(지연 없이 센 값) |
| 하모니와 기본 프로젝트 맞추기는 조직 × 사람마다 하모니를 다시 맞춰(정의 · 내부 줄 · 지침 · 프로젝트 목록) 사람 하나에 13번쯤 오갔다. 조직 2 · 사람 4 에서 55번, 조직 12 · 사람 24 에서 이미 맞춘 뒤에도 325번이다 | 실물 |
| 고치기 전 첫 `/login`: 빈 DB 203초, 조직 12개(사람 24) DB 564초 | 실물(1200ms 지연) |
| 맞추기 재료를 조직 모두 한 번에 읽고(`listTenantUpkeep`) 맞출 것이 남은 조직만 맞추니, 이미 맞춘 DB 에서는 1번이다. 맞추기 · 바이트 비우기는 기다리지 않는다 | 실물 · 시나리오(`default-projects.test.ts`) |
| 시드가 이미 시드대로면 다시 세우지 않고 7번 읽는다(계정마다 나란히) | 실물 · 시나리오(`auth/seed.test.ts`) |
| 고친 뒤 첫 `/login`: 빈 DB 137초(시드를 처음 세우는 103번이 남는다), 조직 12개 DB 의 처음 기동 137초, 같은 DB 를 다시 띄우면 13초 | 실물(1200ms 지연) |
| 운영(Supabase 어댑터)은 시드를 세우지 않으므로 기다리는 것은 DB 넣기뿐이다 | 추측(코드에서 읽음, 운영에서 재지 않았다) |
| 고친 뒤 기본 설정의 `node scripts/skeleton-check.mjs`(빈 DB · 1200ms)가 창 20개 · 콘솔 10개 화면을 끝까지 쟀다. 어긋남은 없고 나머지는 「로딩 없음」 · 「못 엶」(주소의 꼴)이다. 고치기 전에는 `/login` 의 180초에서 멈췄다 | 실물 |
