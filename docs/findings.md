# 실물에서 본 것

복제본을 실물(Agent SDK · Claude Code 2.1.318)로 돌리며 본 것과, 실물 앱(claude.ai/code)의 화면 사진을 따라 만든 것을 적습니다.
3단계에서 사람이 쓰며 느낀 불편과 함께 이 표를 채우고, 줄마다 근거를 답니다. 근거는 넷입니다.

- **녹취**: `recordings/` 의 실물 녹취에서 확인했습니다. 녹취 파일 이름을 함께 적습니다.
- **화면 사진**: 사람이 보내 준 실물 앱의 화면 사진에서 확인했습니다(2026-11-04).
- **문서**: Agent SDK · Claude Code 문서에 적혀 있습니다.
- **추측**: 아직 확인하지 못했습니다. 녹취나 화면 사진이나 문서로 바꿀 때까지 흉내일 뿐입니다.

## SDK 와 클로드 코드가 하는 일

| 본 것 | 근거 |
|---|---|
| 읽기만 하는 Bash 명령(`ls` · `cat` · `grep` · `git diff`)과 Read 는 묻지 않고, 고치는 명령(`sed -i`)과 Edit 는 `canUseTool` 로 묻는다 | 녹취 `20261104-143902` · `20261104-144920` |
| 승인을 물을 때 `PermissionRequest` 훅이 `canUseTool` 보다 먼저 불리고, 빈 답이면 승인은 그대로 `canUseTool` 로 간다 | 녹취 `20261104-144920` |
| `resume` 으로 이어 간 차례는 같은 SDK 세션 번호로 열리고, 에이전트는 지난 차례에 한 일을 기억한다 | 녹취 `20261104-144920` |
| 이어 간 차례의 `total_cost_usd` 는 그 차례가 아니라 세션 전체의 누적이다. 둘째 차례가 첫 차례보다 짧은데 비용은 더 크다 | 추측(녹취 `20261104-144920` 의 수치) |
| AI Gateway 를 지나면 메시지 번호가 `msg_` 가 아니라 `gen_` 으로 시작한다 | 녹취 `20261104-143902` |
| AI Gateway 를 지나면 assistant 메시지의 `usage` 가 0 으로 온다. 그래서 문맥 크기는 흐름의 `message_start` 에서 잰다 | 0 은 녹취 `20261104-143902`, `message_start` 의 값은 추측 |
| 작업 폴더가 다른 저장소 안에 있으면 그 저장소의 CLAUDE.md 를 읽고(`InstructionsLoaded`), git 의 뿌리를 그 저장소로 본다 | 녹취(지운 첫 녹취, 2026-11-04). `packages/kernel/src/workspace.ts` 의 까닭 |
| `permissionMode` 를 비우면 `auto` 로 시작해 사람에게 묻지 않는다 | 문서(`Options.permissionMode`) |
| 「항상 허용」으로 `suggestions` 를 `updatedPermissions` 로 돌려주면 SDK 는 그 규칙(`Bash(node src/index.js)`)을 작업 폴더의 `.claude/settings.local.json` 에 적는다. 다음 차례가 그 파일을 읽어야(`settingSources` 의 `local`) 다시 묻지 않는다 | 녹취 `20261105-002404` |
| `query.interrupt()` 뒤에 SDK 는 도는 도구에 거절 결과(「The user doesn't want to proceed with this tool use…」)를 주고, `[Request interrupted by user]` 라는 user 메시지를 보낸 뒤, `error_during_execution` 결과(`[ede_diagnostic] …`)로 끝낸다. 이어 말하면 멈춘 명령을 기억한다 | 녹취 `20261105-002531` |
| 이 판의 클로드 코드는 앞에서 도는 `sleep 30 && …` 을 실행하지 않고 막는다(「Blocked: sleep 30 followed by … use Monitor」) | 실물에서 본 것(녹취는 지웠다) |
| 그림은 흐름 입력(`SDKUserMessage`)의 `image` 블록으로 보내고, 모델은 도구 없이 바로 읽는다(「파란색 원 옆에 숫자 37」) | 녹취 `20261105-002551` |
| 살아 있는 백그라운드 작업은 `background_tasks_changed` 가 목록 전체를 보내고(`task_type: local_bash`), 따로 `task_started` 가 온다 | 녹취 `20261105-002634` |
| 백그라운드 작업이 남으면 SDK 는 결과(`result`)를 낸 뒤에도 흐름을 닫지 않는다. 작업이 끝나면 `task_updated`(완료) → `task_notification` → 빈 `background_tasks_changed` 가 오고, 새 `init` 으로 다시 깨어 답한 뒤 둘째 결과를 낸다. 둘째 결과의 비용은 같은 흐름의 누계다 | 녹취 `20261105-002634` |
| 「자동」은 묻지 않고 Bash 와 Edit 를 돌린다. 같은 고침이 Haiku 5.5 · 낮음은 $0.002, Opus 5.5 · 중간은 $0.050 이다. 자동의 판정에는 `claude-haiku-5-5` 가 따로 불려 비용(`modelUsage`)에 함께 잡힌다 | 녹취 `20261105-002601` · `20261105-002619` · `20261105-002531` |
| 생각하는 동안 `system` · `thinking_tokens` 메시지가 여러 번 온다 | 녹취 `20261105-002601` |
| `query.getContextUsage()` 는 `/context` 의 표를 준다. 항목의 색은 hex 가 아니라 클로드 코드 테마의 열쇠(`promptBorder` · `inactive` · `purple_FOR_SUBAGENTS_ONLY` 등)이고, 창은 `rawMaxTokens`(Opus · Haiku 5.5 모두 1M)다. `detail: 'summary'` 는 Messages 줄을 빼고 다르게 어림한다 | 실물 호출 둘(Haiku) · `packages/kernel/src/context-usage.fixture.json` |
| 결과(`result`) 바로 뒤에 `getContextUsage()` 를 부르면 흐름이 닫혀 「Query closed before response received」로 실패할 수 있다. Stop 훅 안에서 부르면 클로드 코드가 훅을 기다리고 있어 확실히 답한다(약 0.4초) | 실물 호출 |
| 클로드 코드에는 제 자동 메모리가 있다. 폴더마다 `projects/<폴더>/memory/` 에 색인 `MEMORY.md` 와 frontmatter(`name` · `description` · `metadata.type`)를 단 파일을 두고, 세션을 열 때 `MEMORY.md` 를 읽는다. 자리는 `autoMemoryDirectory` 로 바꿀 수 있다 | 녹취 `20261105-003021` · `20261105-003036` · SDK 의 설정 칸 |
| 배포의 메모리를 그 자리로 넘기면, 같은 배포의 다음 세션은 폴더를 뒤지지 않고 기억한 파일을 바로 열고, 같은 정의의 다른 배포는 비어 있다고 답한다 | 녹취 `20261105-003021` · `20261105-003036` · `20261105-003045` |
| 지금 클로드 코드는 작업 목록을 `TaskCreate` · `TaskUpdate` 로 고친다. 번호는 세션 안에서 1 부터 차례로 붙는다. 다만 「작업 목록을 세워서 차례로 해 줘」라고 해도 모델이 그 도구를 쓰지 않고 글로 목록을 적기도 한다 | 문서(도구 입력의 모양) · 녹취 `20261105-002634`(쓰지 않았다) · 번호는 추측 |
| MCP 도구의 결과를 실은 SDK 메시지(`type: user`)의 `tool_use_result` 에 MCP 의 `structuredContent` 와 `_meta` 가 남는다. PostToolUse 훅의 `tool_response` 와 `tool_result` 블록에는 글만 있다 | 녹취 `20261105-013642` · `20261105-024210` |
| 도구가 `structuredContent` 를 주면 클로드 코드는 도구가 낸 글 블록 대신 `structuredContent` 의 JSON 글 하나를 모델에 넘긴다. 본보기 앱이 낸 「카드를 만들었어요」 글은 모델에 가지 않았다 | 녹취 `20261105-013642` · `20261105-024210` |
| 클로드 코드는 `_meta.ui.visibility` 가 `["app"]` 인 도구를 모델의 도구 목록에 넣지 않는다. 본보기 앱의 `read_conversation` 이 `init` 의 `tools` 에 없다 | 녹취 `20261105-013642` · `20261105-024210` |
| 「자동」에서 `allowedTools` 에 없는 앱 도구(`add_card`)는 자동의 판정(`reason_type: classifier`)으로, `allowedTools` 에 넣은 도구(`list_cards`)는 규칙(`rule`)으로 허용된다. 까닭은 도구 결과 메시지의 `tool_result_meta` 에 온다 | 녹취 `20261105-024210` |
| `alwaysLoad` 를 켠 MCP 서버의 도구는 도구 검색 뒤로 미뤄지지 않고 첫 차례에 바로 불린다 | 녹취 `20261105-013642` · `20261105-024210` |
| 모델 입력 앞에 붙인 `<app-context>` 틀은 UserPromptSubmit 훅의 `prompt` 에 그대로 보이고, 모델은 그 글을 읽고 답한다(앱 서버에서는 카드를 끝내지 않았으므로 「아직 미완료」라고 짚었다) | 녹취 `20261105-024210` |
| `createSdkMcpServer` 는 `{ type: "sdk", name, instance }` 를 돌려주고, 그것을 `query()` 의 `mcpServers` 에 넣으면 HTTP 없이 커널 프로세스 안에서 붙는다. `init` 의 `mcp_servers` 에 `{ name: "os", status: "connected", source: "sdk" }` 로 서고, 도구는 `mcp__os__<도구>` 로 보인다 | 녹취 `20261105-042952` |
| `tool()` 은 입력 모양을 zod 의 칸 모양(v3 · v4 모두)으로 받는다. SDK 는 zod 와 JSON Schema 변환기를 제 안에 묶어 두어 실행할 때 zod 를 부르지 않고, 타입만 `zod/v4` · `zod/v3` 를 부른다. 저장소에 깔린 zod 3.25.76 이 그 두 길을 모두 내므로, SDK 가 적은 짝 의존(`zod@^4`)과 판이 달라도 돈다(`legacy-peer-deps`) | 문서(SDK 의 `sdk.d.ts` · `package.json`) · `packages/kernel/src/system-tools/sdk.test.ts` |
| 프로세스 안 서버의 도구 목록에서 `inputSchema` 는 zod 에서 옮긴 draft-07 이다. `alwaysLoad` 를 켜면 도구마다 `_meta["anthropic/alwaysLoad"]` 가 붙고, `execution.taskSupport` 는 `forbidden` 이다. 선택 칸의 설명은 zod 에서 `optional()` 을 씌운 뒤에 붙여야 목록에 남는다 | `packages/kernel/src/system-tools/sdk.test.ts` |
| SDK 의 서버는 처리기를 부르기 전에 zod 로 입력을 확인한다. 맞지 않으면 처리기를 부르지 않고 영어 오류(`MCP error -32602: Input validation error …`)를 `isError` 로 돌려준다. 입력 모양을 JSON Schema 로 옮기지 못한 도구는 경고 하나만 내고 목록에서 빠진다 | 실물 호출(프로세스 안 MCP 클라이언트) · 문서(`createSdkMcpServer`) |
| `allowedTools` 에 이름 그대로 넣은 도구는 `canUseTool` 을 거치지 않고 허용되고, SDK 가 그 이름들을 `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED` 경고로 알린다. 허용의 까닭은 `tool_result_meta` 에 규칙(`rule`)으로, 사람이 허락한 호출은 `user_temporary` 로 온다. sdk 서버에는 서버 설정의 도구별 정책 가운데 `always_allow` 가 듣지 않는다 | 녹취 `20261105-042952` · 문서(`McpSdkServerConfig.tools`) |
| 프로세스 안 서버의 도구도 앱 서버처럼 도구 결과 메시지의 `tool_use_result` 에 `structuredContent` 가 남는다 | 녹취 `20261105-042952` |

## 화면 사진에서 따른 것

| 자리 | 따른 것 | 근거 |
|---|---|---|
| 사이드바 | 새로 만들기 · 검색 · 프로젝트(베타) · 예약됨 · 사용자 지정 · 고정됨 · 최근 항목. 아티팩트는 뺐다(사람의 요청) | 화면 사진 |
| 머리의 「…」 메뉴 | 백그라운드 작업(살아 있는 수) · 계획. 켜 둔 곁칸에 ✓ 가 선다. 실물의 아티팩트는 뺐다 | 화면 사진 |
| 계획 곁칸 | 머리 「계획」과 크게 보기 · 닫기, 머리말 「작업」, 끝난 작업은 ✓ 와 줄 긋기, 진행 중은 점선 원, 할 일은 빈 원 | 화면 사진(11-05) |
| 백그라운드 작업 곁칸 | 머리의 휴지통 · 크게 보기 · 닫기, 「완료 N」 묶음, 줄마다 ▸ · 설명 · 걸린 시간(「1분 27초」). 앞에서 돈 셸 명령도 줄이 된다 | 화면 사진(11-05) |
| 백그라운드 작업 곁칸 | 「실행 중 N」 묶음, 실패 · 멈춤 표시, 줄을 펼치면 명령과 출력 | 추측 |
| 대화의 작업 카드 | 도는 차례의 맨 아래 「마지막 메시지 이전의 플랜」, 끝낸 작업(채운 체크)과 진행 중인 작업(점선 원) | 화면 사진(11-05). 무엇을 고르는지(마지막에 끝낸 것 하나 + 진행 중, 진행 중이 없으면 다음 할 일)는 추측 |
| 도는 중 표시 | 주황 점 셋, 생각할 때 「32분 48초 · 19.5k 토큰 · 생각 중」, 도구가 돌 때 「<도구 설명> 32분 23초 ▸」, 설명 없는 명령은 「실행 중 명령어」 | 화면 사진(11-05). ▸ 가 무엇을 펼치는지는 모른다 |
| 대기열 | 줄 선 말의 말풍선 아래 오른쪽에 작은 「지금 보내기」. 대기열은 도는 줄 아래에 선다 | 화면 사진(11-05) · 자리는 추측 |
| 백그라운드 곁칸의 하위 에이전트 | 하위 에이전트는 한 줄(설명 › · 걸린 시간 · ■)이고, 그 아래 「작업 N개 · M개 실패」 아코디언에 도는 작업(■)과 실패, 끝난 것은 「종료됨 N개」로 접힌다. 줄을 누르면 곁칸 안에 「‹ 설명」 페이지가 한 겹 들어가 그 에이전트의 대화(종류별 요약 · 중간 글 · 도는 표시)를 보인다 | 화면 사진(11-05) |
| 대화의 백그라운드 칩 | 「백그라운드 명령어 1개 완료, 2개 실행 중 ›」. 누르면 백그라운드 곁칸이 열린다 | 화면 사진(11-05) · 무엇을 세는지는 추측 |
| 접힌 도구 묶음 | 「생성됨 파일 8개, 실행됨 명령 11개, 3개 실패 +1230 −0 ▸」처럼 종류별로 세고, 더하고 뺀 줄 수를 초록 · 빨강으로 단다 | 화면 사진(11-05). 종류가 하나일 때 괄호에 넣는 실패(「(1개 실패)」), 파일 이름을 보이는 때, 검색 · 하위 에이전트 · 그 밖의 도구의 말은 추측 |
| 검색 창 | 검색칸과 ×, 유형 탭, 「최근 항목」 다섯, 「작업」, 열쇠 안내(닫기 Esc · 유형 변경 ← → · 필터 / · 작업 ⌥↵ · 작성 Tab) | 화면 사진 |
| 검색 창 | 열쇠마다 하는 일(← → 는 검색칸이 비었을 때, / 는 유형 탭으로, Tab 은 적던 글로 새 세션) | 추측 |
| 입력칸의 안내 | 쉴 때 · 도는 동안 · 도는 동안 첨부나 발췌를 붙였을 때의 세 가지 문구 | 화면 사진 |
| 모델 메뉴 | 모델 넷, 노력 다섯과 그 설명, 최대의 「3.5× 이상 사용량」, Ultracode, 더 많은 모델 | 화면 사진 |
| 권한 방식 | 단추의 「자동」 | 화면 사진 |
| 권한 방식 | 메뉴 안의 나머지 이름(승인 요청 · 편집 자동 수락 · 계획 · 모든 권한 허용)과 설명 | 추측 |
| 「+」 메뉴 | 파일 또는 사진 추가(⌘U) · 슬래시 명령어 · 커넥터 ▸ | 화면 사진. 커넥터의 하위 메뉴는 추측 |
| 대화 | 「1분 25초 · 생각 중」 · 말풍선 위의 첨부 그림과 「발췌」 카드 · 바뀐 파일 카드의 +/− 와 「모두 보기」 | 화면 사진 |
| 제목 메뉴 | 다음에서 열기 · 이름 변경(R) · 링크 복사(C) · 트랜스크립트 보기 · 클라우드 환경 편집 · 보관(A) · 삭제(D) | 화면 사진 |
| 세션 레일 | 다른 곁칸이 하나도 열려 있지 않을 때 오른쪽에 서고, 곁칸을 열면 그 자리를 곁칸들이 위아래로 나눠 쓴다. 머리의 첫 단추(세션 정보)가 눌린 모양이 된다 | 화면 사진(11-05) · 사람의 설명 |
| 세션 레일 | 환경(환경 이름과 설정 · 저장소 · 브랜치), 컨텍스트(「26% 사용됨 · 261.9k / 1M」, 항목별 막대와 표, 창 밖 도구는 「—」, MCP 도구 · 메모리 파일 · 커스텀 에이전트의 수, 「마지막 업데이트」), 커넥터(접힘 · 「N개 연결됨」), 결과물(파일과 「더 보기」) | 화면 사진(11-05) |
| 곁칸 | 파일(빈 화면 문구 · 파일 필터링) | 화면 사진 |
| 곁칸 | 머리의 아이콘 셋의 차례(세션 정보 · 변경 사항 · 파일)와 그 뒤의 「…」 · 공유 | 화면 사진 |
| 프로젝트 | 코디네이터의 보고 모양(상태 표시 · 스레드 이름 · 한 줄), 「새로운」 줄, 스레드 칸(아티팩트 · 고정됨 · N · 내 답변 대기 중 · N) | 화면 사진 |
| 프로젝트 | 보고의 문구(「…가 승인을 기다려요. 스레드에서 「허용」이 보이면 눌러 주세요.」 등) | 추측 |

## Console 의 에이전트 화면에서 따른 것

| 자리 | 따른 것 | 근거 |
|---|---|---|
| 만들기 | 「무엇을 만들고 싶으신가요?」, 설명 칸, 템플릿 카드, 「빈 에이전트에서 시작하세요」 | 화면 사진 |
| 상세 머리 | 이름 · 설명 · 에이전트 번호 · 마지막 업데이트 · 만든 사람, 「세션 시작」 · 「…」, 탭(구성 · 세션 · 배포 · 관찰 가능성) | 화면 사진 |
| 구성 | 「버전: N 최신」, 「렌더링됨 · 원본」, 왼쪽 제목과 설명 · 오른쪽 칸의 단락(일반 · 도구 · Skills · 멀티에이전트) | 화면 사진 |
| 도구 | 기본 제공 도구 카드(`agent_toolset_20260401`, 도구 여덟마다 자동 · 늘 허용 · 늘 묻기 · 끄기, 「사용자 지정」 모두 바꾸기), MCP 서버 카드(주소 · 연결 · 빼기 · 도구 권한), 「MCP 서버 추가」 · 「커스텀 도구 추가」 | 화면 사진 · 문서(칸의 모양) |
| 멀티에이전트 | Workflows · Subagents · 어드바이저 체크(`multiagent_20261001`) | 화면 사진 · 문서 |
| 배포 만들기 | 일반(이름 · 에이전트와 버전 · 환경 · 초기 메시지 · 예산), 트리거(수동 · 일정), 리소스, 「취소 · 배포 만들기」 | 화면 사진 · 문서(배포의 칸) |
| 에이전트 목록 · 세션 탭 · 관찰 가능성 탭 | 표와 빈 화면 | 추측(사진이 없다) |

공식 문서(platform.claude.com/docs 의 Managed Agents 쪽)에는 Console 의 화면 사진이 없어서, 칸의 모양만 문서에서 가져왔습니다.

## 복제본이 실물과 다른 것

| 다른 것 | 지금 · 다음 |
|---|---|
| 차례가 도는 동안 ↵ 로 보낸 말을 도는 차례에 끼워 넣지 못한다. 실물은 ↵ 로 끼워 넣고 ⌘↵ 로 대기열에 넣는다(입력칸의 안내 문구) | 이 창은 둘 다 대기열에 넣고, 「지금 보내기」는 도는 차례를 멈춘 뒤 그 말을 보낸다. 세션마다 흐름 입력 하나를 열어 두는 구조로 바꾸면 끼워 넣을 수 있다 |
| 권한 방식의 기본이 「자동」이라 실물 세션은 승인을 묻지 않는다 | 실물과 같게 두었다. 승인 카드를 보려면 「승인 요청」을 고른다. 11-04 녹취와 「항상 허용」 녹취는 「승인 요청」, 나머지 11-05 녹취는 「자동」으로 떴다 |
| 코디네이터가 규칙으로 돈다. 말 하나가 스레드 하나가 되고, 보고는 상태가 바뀔 때마다 정해진 문구로 선다 | 모델 코디네이터는 실물 열쇠로 녹취를 뜬 뒤에 들인다 |
| 마지막 차례의 비용과 턴, 고른 모델의 창은 실물 화면에 없다 | 세션 레일의 컨텍스트 아래에 작게 둔다 |
| 도는 줄의 토큰은 어림이다. 차례 중의 출력 토큰이 사건에 없어 모델이 쓴 글과 도구 입력을 네 글자에 한 토큰으로 센다. 생각한 글은 오지 않아 실물보다 작게 나온다 | 커널이 흐름의 `message_delta` 사용량을 사건으로 내면 정확해진다 |
| 세션 레일의 폭을 끌어서 바꿀 수 있다. 곁칸과 같은 자리를 써서 레일과 곁칸을 오가도 대화와 입력칸이 다시 서지 않게 했다. 곁칸이 열린 채 「세션 정보」를 누르면 곁칸을 닫고 레일을 보인다 | 실물이 어떤지 모른다 |
| 크게 보기 단추가 오른쪽 위 화살표다(아이콘 묶음에 넓히기 모양이 없다). 레일의 주황 · 청록은 차트 색 둘을 섞었다 | 아이콘 묶음을 다시 받을 때 |
| 컨텍스트 표와 대화의 작업 카드, 줄 그은 작업은 e2e 가 재지 않는다. 그것을 담은 녹취(`context.usage` · `TaskCreate`)가 없다 | 다음 실물 녹취에서 뜬다 |
| 하위 에이전트의 마지막 보고는 `SubagentHandback` 도구의 입력으로 온다(이 녹취의 Haiku 하위 에이전트는 글을 쓰지 않았다). 페이지는 그 호출을 빼고 보고를 그 에이전트의 마지막 말로 그린다 | 하위 에이전트가 글을 쓰는 녹취를 뜬 뒤 다시 본다 |
| 칩은 마지막 사람의 말 뒤에 백그라운드로 띄운 셸 작업만 센다. 앞에서 돈 명령과 하위 에이전트는 세지 않고, 칩은 지금 차례의 맨 아래에 서서 다음 말을 보내면 사라진다 | 실물의 규칙을 모른다 |
| 앞에서 돈 셸 명령 줄에는 ■ 가 없다. 그 명령은 SDK 의 작업이 아니라 멈출 수 없다(`stopTask` 가 false). 멈추기가 실패해도 화면에 알리지 않는다 | 실물이 앞에서 도는 명령을 어떻게 멈추는지 사진으로 확인한 뒤 |
| 실패한 줄은 걸린 시간 대신 「실패」만 보이고, 하위 에이전트 줄에 에이전트의 종류(Explore 등)를 보이지 않는다. 요약 안의 「N개 실패」는 빨갛지 않다 | 화면 사진과 견줘 다시 맞춘다 |
| 공유는 링크 복사뿐이고, 아티팩트 · 예약됨 · 사용자 지정은 빈 화면이다. 환경은 로컬(sample-todo · main)로 고정되어 있다 | 화면 사진을 받은 뒤 |
| 받아쓰기는 브라우저의 음성 인식(Web Speech API)이다 | 실물이 무엇을 쓰는지 모른다 |
| 「설명으로 만들기」는 설명을 이름 · 설명 · 프롬프트로 옮길 뿐이다. Console 은 모델이 초안을 짓는다 | 실물 열쇠가 생기면 모델이 초안을 짓게 한다 |
| 원격 앱의 「연결하기」(OAuth)는 앱 목록과 띄우지 못한 앱 화면에 선다. 세션 레일의 커넥터는 SDK 가 알린 상태만 보이고 도구 수를 세지 않는다 | 실물의 커넥터 화면 사진을 받은 뒤(아래 「7b-2」) |
| 앱 화면은 앱마다 다른 하위 도메인(`<이름>.sandbox.localhost`)의 샌드박스 프록시 안에 선다. Claude 는 `{hash}.claudemcpcontent.com`, ChatGPT 는 `web-sandbox.oaiusercontent.com` 이나 `ui.domain` 에서 지은 출처를 쓴다 | 7b-1 에서 지었다(아래 「7b-1」). 다른 브라우저가 `*.localhost` 를 푸는지는 재지 않았다 |
| `window.openai.callTool` 의 답 모양이 OpenAI 문서에 없다. CallToolResult(`content` · `structuredContent` · `_meta`)에 글 블록을 이은 `result` 를 더해 돌려준다 | 추측. ChatGPT 에서 화면을 띄워 본 뒤 맞춘다 |
| 앱 화면을 둘러싼 창의 글(「여기로 돌리기」 · 「크게 보는 중이에요」 · 「작은 창」)과, 크게 보기가 대화 칸만 덮고 입력칸은 남는 자리는 추측이다 | Claude 앱의 화면 사진을 받은 뒤 |
| 대화 안의 화면과 크게 보기 · 작은 창 사이를 옮기면 iframe 이 다시 뜬다(저장한 상태로 다시 선다). 크게 보기와 작은 창 사이, 새 사건, 화면 상태 저장에는 다시 뜨지 않는다 | 실물이 옮길 때 다시 띄우는지 모른다 |
| 화면을 내릴 때 `ui/resource-teardown` 을 보내지만 답을 기다리지 않는다. React 가 요소를 지우는 일을 늦출 수 없다 | 남은 일. 내릴 iframe 을 잠시 다른 층에 맡겨 두는 길이 있다 |
| 앱 도구가 도는 동안과 끝난 뒤의 줄은 도구 설명의 `openai/toolInvocation/invoking` · `invoked` 글이다. Claude 앱이 이 글을 쓰는지는 모른다 | ChatGPT 의 문서를 따랐다. Claude 앱의 화면 사진을 받은 뒤 |
| 모달(`requestModal`)은 대화 상자이고 제목은 앱의 이름이다. 파일 고르기(`selectFiles`)는 이 대화의 첨부에서 고른다 | 추측. ChatGPT 의 화면 사진이 없다 |
| 읽기 API 는 그 앱의 도구가 불린 차례만 돌려준다. 그 앱의 화면이 보낸 말로 연 차례라도 앱의 도구를 부르지 않았으면 빠진다 | 사람의 말에 「화면이 보냈다」는 표시를 더할지 정한 뒤 |
| 스킬 · 멀티에이전트 · 커스텀 도구는 정의에만 적고 클로드 코드 실행에는 넘기지 않는다 | 실물 녹취로 SDK 의 `skills` · `agents` · SDK MCP 도구를 확인한 뒤 |
| 배포의 일정은 서버 안의 30초 시계가 깨우고, 예약 시각에 흔들림(jitter)을 두지 않는다. Managed Agents 는 간격의 15%(5초~9분)만큼 흔든다 | 배포할 때 Vercel Cron 이나 Workflow 로 바꾼다 |
| 접힌 도구 묶음의 머리는 블록(`packages/blocks`, tyohnn 원본)의 것이 아니라 창이 같은 모양으로 그린다. 블록의 `labels.count` 가 글 하나만 받아 줄 수를 넣을 자리가 없다. 「작업 완료됨 N회」는 아직 세지 않는다 | 도구 호출 블록(`packages/blocks`, tyohnn 원본)을 다시 받거나 창에서 요약을 지을 때 |
| 검색 창의 「작업」이 새 세션 · 새 프로젝트다. 실물은 새 채팅 · 새 작업 · 새 문서 · 새 프레젠테이션이다 | 이 창에 그것들이 생길 때 |
| 실물 사이드바(다른 계정의 사진)에는 온콜 · 더 보기가 있고 프로젝트가 위에 없다 | 계정마다 다른지 확인한 뒤 |
| 차례마다 SDK 를 새로 열어서, 백그라운드 작업이 남은 동안 차례가 끝나지 않는다. 그 사이에 보낸 말은 대기열에 섰다가 작업이 끝나고 모델이 다시 답한 뒤에 나간다. 실물은 그 사이에도 말을 받는다 | 세션마다 흐름 입력 하나를 열어 두는 구조로 바꾸면 같아진다 |

## 3단계: 불편한 점 셋(후보)

설계 노트의 열린 질문 1번은 「클로드 데스크탑에서 불편했던 점 세 가지」입니다. 사람이 쓰며 느낀 것이 정본이고, 아래는 복제본을
지으며 실물과 SDK 의 경계에서 드러난 후보입니다. 사람의 셋으로 바꾸거나 고르면 이 절을 닫습니다.

| 후보 | 근거 | 이 저장소의 답 |
|---|---|---|
| 세션이 폴더에 묶여 기억이 세션마다 끊긴다. 같은 일을 맡겨도 지난 세션에서 배운 것을 다시 말해야 한다 | 문서(클로드 코드의 기억은 프로젝트 폴더의 CLAUDE.md 와 세션 기록이다) · 추측 | 5단계의 인스턴스. 정의 하나에 자기 홈과 메모리 저장소를 붙이고, 차례마다 맞춘다 |
| 여러 스레드를 사람이 돌봐야 한다. 승인을 기다리는 스레드를 찾아다니고, 끝난 스레드의 결과를 사람이 모은다 | 화면 사진(실물의 프로젝트 화면이 「내 답변 대기 중」을 따로 모은다) | 프로젝트의 코디네이터와 스레드 칸. 모델 코디네이터는 실물 녹취 뒤 |
| 에이전트는 사람이 말을 걸어야만 일한다. 정해진 때나 바깥 사건에 스스로 깨지 않는다 | 설계 노트(「앱이 먼저 깨우기」) · 추측 | 8단계의 깨우기. 일정과 웹훅이 배포의 세션을 연다(아래 「Managed Agents 의 예약 배포와 견준 것」) |

## Managed Agents 의 예약 배포와 견준 것

8단계(깨우기)는 Managed Agents 의 예약 배포(`/v1/deployments` · `/v1/deployment_runs`)와 그 웹훅 사건을 따랐습니다. 근거는 모두
문서(`platform.claude.com/docs/en/managed-agents/scheduled-deployments` · `…/webhooks`, 2026-11-05 에 읽음)입니다. 실물 열쇠로
Managed Agents 를 불러 보지는 않았습니다.

| Managed Agents 가 주는 것 | 우리가 지은 것 |
|---|---|
| `schedule: { type: "cron", expression, timezone }`. 다섯 칸 POSIX cron, IANA 시간대, 분 단위, 벽시계로 맞춘다 | 같다. `Intl` 로 맞추고 서머타임 규칙(봄의 없는 시각은 건너뛰고 가을의 두 번은 두 번)까지 테스트로 잰다 |
| 응답의 `schedule.upcoming_runs_at`(다음 세 번)과 `last_run_at` | 화면이 다음 실행 하나를 그 시간대의 벽시계로 보인다. 지난 실행은 실행 기록이 보인다 |
| `status: active · paused · archived`, `paused_reason: { type: "manual" }` 이나 실패의 오류. `pause` · `unpause` · `archive` | 같은 이름과 같은 규칙. 멈춰도 수동 실행은 되고, 되살리면 다음 시각부터 돌며, 보관은 끝이다 |
| 실행(`deployment_run`): `trigger_context`(`schedule` 과 `scheduled_at` · `manual`), `session_id` 나 `error`, 에이전트와 버전 | `trigger`(`schedule` · `webhook` · `manual`) · `scheduledAt` · `eventId` · `status`(`started` · `succeeded` · `failed`) · `sessionId` 나 `error`. 버전은 세션이 고정한 것을 본다 |
| 지난 실행은 몰아서 돌리지 않는다. 실행에 흔들림(간격의 15%, 5초~9분)을 둔다 | 몰아서 돌리지 않는다(90초 유예 안의 마지막 시각 하나). 흔들림은 두지 않았다 |
| 고쳐야 다시 도는 실패(보관한 환경 · 하위 에이전트 등)는 실패한 실행을 남기고 배포를 멈춘다. 세션 만들기의 속도 제한은 멈추지 않는다 | 일정이 깨웠는데 초기 메시지가 없으면 실패한 실행을 남기고 멈춘다. 그 밖의 실패는 멈추지 않는다 |
| 웹훅 사건 `deployment.created · updated · paused · unpaused · archived · deleted`, `deployment_run.started · succeeded · failed`(예약 실행만). 봉투는 번호와 종류만 싣는다 | `paused` · `unpaused` · `archived` 와 실행 셋을 같은 봉투로 커널의 갈고리에 낸다. 웹훅으로 깬 실행도 알린다. 보내는 일은 7단계의 앱 웹훅 발신이 맡는다 |
| 들어오는 웹훅이 없다. 나가는 웹훅은 Standard Webhooks 로 서명한다 | 들어오는 웹훅을 더했다(「앱이 먼저 깨우기」). 같은 Standard Webhooks 로 받고, 본문을 파일로 붙여 새 세션을 열거나 마지막 세션에 이어 말한다 |
| 예산(`budget.max_list_cost`)을 실행마다 세션에 옮긴다 | 배포의 예산(`budgetUsd`)을 실물 차례에 넘긴다(5단계부터 같다) |
| 조직마다 예약 배포 1,000개 | 상한을 두지 않았다 |

## 7단계: App SDK v0

본보기 앱「할 일 카드」(`examples/sample-app`)를 설치해 실물로 두 번 돌렸습니다. 결정은
`docs/decisions/2026-11-05-앱은-MCP-서버와-웹훅과-읽기-API-로-선다.md` 에 있습니다.

| 녹취 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-013642` 첫 말 하나(Haiku · 낮음, $0.003) | 화면은 섰지만 `add_card` 답의 `_meta`(`sample-todo/size`)가 빠졌다. 훅의 `tool_response` 만 읽었다 | 도구 결과 메시지의 `tool_use_result` 를 읽는다. 이 녹취의 SDK 메시지로 화면을 다시 세워 `_meta` 가 남는 것을 테스트로 잰다 |
| `20261105-024210` 세 차례(Haiku · 낮음, 차례마다 $0.0033 · $0.0035 · $0.0042) | 첫 말 → 화면이 보낸 말(정리 부탁) → 화면이 붙인 문맥과 화면이 보낸 말. 위 표의 앱 줄 넷을 이 녹취로 보았다 | 앱 서버를 통째로 `allowedTools` 에 넣지 않고 `readOnlyHint` 인 도구만 넣는다. 화면이 보낸 말이 사람이 고른 모델로 나간다 |

창의 e2e(`apps/shell/e2e/apps.spec.ts`)는 `20261105-024210` 의 앞 두 차례를 재생합니다. 두 방식의 화면(MCP Apps · `window.openai`),
화면의 단추가 부른 도구와 그 답, 화면만 부르는 도구가 읽기 API 로 읽은 대화, 화면이 보낸 말, 상태를 저장해도 새 차례가 와도 다시
뜨지 않는 iframe, 앱이 받은 웹훅의 수를 잽니다. 고치기 전의 화면 코드로 돌리면 상태를 저장한 뒤 실패합니다.

### 7b 로 미룬 것

7b 는 둘로 나눴다. 화면을 ChatGPT · Claude 처럼 서게 하는 일은 7b-1(아래)이 했고, OAuth 2.1 과 MCP 2026-07-28 은 7b-2 가 맡는다.

| 미룬 것 | 지금 |
|---|---|
| 원격 MCP 서버의 OAuth 2.1(연결 · 토큰 갱신 · 자격 증명 보관소) | 7b-2 에서 지었다(아래 「7b-2」) |
| 화면의 다른 출처 · `ui.domain` · `widgetDomain` · iframe 의 `allow` | 7b-1 에서 지었다 |
| ChatGPT 의 파일 API(`fileParams` · `uploadFile` · `selectFiles` · `getFileDownloadUrl`) | 7b-1 에서 지었다 |
| `requestModal` | 7b-1 에서 지었다 |
| `widgetState.modelContent` 를 모델에 보이기 | 7b-1 에서 지었다. `imageIds` 는 번호만 글로 적고 그림은 보내지 않는다 |
| 도구가 도는 동안의 글(`openai/toolInvocation/invoking` · `invoked`) | 7b-1 에서 지었다 |
| 넣은 값이 흘러드는 동안의 알림(`ui/notifications/tool-input-partial`) | 7b-1 에서 지었다. 실물 녹취로는 아직 재지 않았다 |
| `resources/list` 와 리소스 틀(templates) | 7b-1 에서 지었다 |
| `tools/list` 의 여러 쪽(`nextCursor`) | 7b-1 에서 지었다 |
| 화면 틀 · 화면의 도구를 읽는 길의 고정된 8초 제한과 진행 알림 | 7b-1 에서 지었다. 목록과 화면 틀은 8초 그대로다 |
| 읽기 API 토큰의 비밀이 서버를 다시 띄우면 바뀐다 | 그대로. `KERNEL_APP_SECRET` 이 없으면 프로세스마다 새로 만든다. 7b-1 의 프록시 주소와 내려받기 주소도 같은 비밀에서 열쇠를 뽑는다 |
| 나가는 웹훅의 서명과 재시도 | 그대로 |
| 8단계의 배포 사건을 앱 웹훅으로 잇기 | 그대로 |
| 화면이 부른 도구를 장부에 남기기 | 그대로. 파일만 `app.file` 사건으로 남는다 |
| MCP 2026-07-28 의 상태 없는 프로토콜 | 7b-2 에서 커널의 클라이언트가 먼저 묻고 옛 서버로 돌아간다. 본보기 앱은 아직 2025-11-25 서버다 |
| `ui/resource-teardown` 의 답을 기다렸다가 내리기 | 그대로 |

## 7b-1: 화면을 ChatGPT · Claude 처럼

ChatGPT 와 Claude 에 붙이던 앱이 고치지 않고 돌도록 화면의 호스트를 채웠습니다. 근거는 MCP Apps 명세 초안(`github.com/modelcontextprotocol/ext-apps`
의 `specification/draft/apps.mdx` 와 참조 구현 `examples/basic-host`, `src/app-bridge.ts` · `src/app.ts`)과 OpenAI 문서
(`developers.openai.com/plugins/reference.md` · `plugins/build/chatgpt-ui.md`)이고 모두 2026-11-05 에 읽었습니다. 실물 ChatGPT ·
Claude 에 붙여 보지는 않았고 실물 녹취도 뜨지 않았습니다. 결정은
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
| 실물 차례가 앱 도구의 호출 블록이 흐르기 시작할 때 `app.call`, 넣은 값이 흐를 때 `app.input` 을 낸다. 창은 답을 기다리지 않고 화면을 띄워 `tool-input-partial` → `tool-input` → `tool-result` 를 보내고, 실패 · 거부 · 멈춤에는 `tool-cancelled` 를 보낸다 | `app-calls.ts` · `view.ts` · `frameSync.ts` |
| 화면이 부른 도구는 NDJSON 으로 흘려 받아 진행을 건넨다. 앱이 알리지 않으면 10초마다 진행을 보낸다. 화면이 `notifications/cancelled` 를 보내거나 화면이 내려가면 끊는다. 기다림은 진행 없이 60초, 모두 10분이다 | `app-catalog.ts` · `widgetActions.ts` · `api/apps/[id]/tools` |
| 화면의 `tools/list`(화면이 부를 수 있는 것만) · `resources/list` · `resources/templates/list` 를 그 앱 서버로 넘긴다. 커널은 모든 목록을 `nextCursor` 끝까지 읽는다 | `widget-calls.ts` · `api/apps/[id]/lists` |
| 화면이 올린 파일은 세션의 `.attachments/` 에 두고 `app.file` 사건과 서버가 지은 번호를 남긴다. 내려받기 주소는 서버가 서명하고 5분 뒤에 끝난다. 파일 칸은 화면이 부르든 모델이 부르든 서버가 그 세션의 파일로 다시 채우고, 모르는 파일이면 부르지 않는다 | `app-files.ts` · `api/files/[fileId]` · `api/sessions/[id]/attachments` |
| 화면 상태의 `modelContent` 는 다음 말 앞에 `<widget-state>` 틀로, `openai/widgetDescription` 은 PostToolUse 의 덧붙일 문맥으로 모델에 간다 | `view.ts` · `app-turn.ts` |
| 화면이 부른 도구의 `_meta` 에 `openai/locale` · `openai/userAgent` 를 싣는다 | `widget-calls.ts` |

| 아직 열린 것 | 까닭 |
|---|---|
| 모델이 부른 도구의 파일 칸은 PreToolUse 훅의 `updatedInput` 으로 고친다. 묻기 · 허용을 정하지 않은 `updatedInput` 을 SDK 가 따르는지 실물로 재지 않았다 | 추측. 따르지 않아도 모델이 지은 주소는 서명이 없어 받지 못한다(닫힌 쪽으로 실패한다) |
| 모델이 부른 도구에는 `openai/locale` · `openai/userAgent` 를 싣지 못한다 | SDK 가 앱 서버를 바로 부른다. 머리(`x-os-playground-*`)로 줄 수는 있다 |
| `app.call` · `app.input` 과 화면의 `tool-input-partial` 을 실물 녹취로 재지 않았다 | 녹취 `20261105-024210` 에는 그 사건이 없다. 재생은 7단계처럼 답이 온 뒤에 화면을 띄운다 |
| `imageIds` 의 그림을 모델에 그림으로 보내기 · `ui/download-file` · `openai/widgetCSP.redirect_domains` · `requestCheckout` | 지은 것이 없다 |
| 진행의 값은 앱이 보낸 값과 창이 보낸 값이 섞이면 줄어들 수 있다 | 앱이 첫 진행을 보내면 창의 진행은 멈춘다 |

창의 e2e(`apps/shell/e2e/widgets.spec.ts`)가 다른 출처 · 저장소 · 쿠키 · Origin · 막는 길, 모달, 올린 파일과 내려받기 주소와 파일 칸, 끝난 줄의 글을 잽니다.
`modelContent` 가 다음 말에 붙는 것과 `widgetDescription` · `tool-input-partial` 은 재생으로 보이지 않아 단위 테스트(`app-calls.test.ts` ·
`app-view.test.ts` · `frameSync.test.ts`)가 잽니다.

## 8b: 앱 이벤트(MCP Events)

설치한 앱의 MCP Events 를 구독해 배포를 깨우는 길을 지으려고 초안과 ChatGPT 의 문서를 읽었습니다(2026-11-05). 실물 ChatGPT 나 실물
MCP 서버에 붙여 보지는 않았고, 본보기 앱이 문서의 모양대로 사건을 냅니다. 결정은
`docs/decisions/2026-11-05-앱이-배포를-깨우는-길은-MCP-Events-의-웹훅-하나다.md` 에 있습니다.

| 확인한 것 | 근거 |
|---|---|
| MCP 2026-07-28 의 본문에는 사건이 없다. 바뀐 것은 상태 없는 프로토콜(`initialize` 를 걷고 `server/discover` 를 더함) · `subscriptions/listen` · 오류 번호의 나눔(-32020~-32099 는 명세의 몫)이다 | 문서(modelcontextprotocol.io/specification/2026-07-28/changelog) |
| 사건은 확장 SEP-3415(「Events Extension」, 2026-10-05 제안, 검토 중)다. 능력은 `capabilities.extensions["io.modelcontextprotocol/events"]` 에 적는다 | 문서(github.com/modelcontextprotocol/modelcontextprotocol/pull/3415, hookdeck.com 의 두 안내) |
| ChatGPT 는 SEP 이전의 모양인 `capabilities.events` 를 읽는다. 2025-03-26 이면 `initialize` 의 능력에, 2026-07-28 이면 `server/discover` 의 능력에 적는다 | 문서(developers.openai.com/plugins/build/mcp-events) |
| 메서드는 `events/list` · `events/subscribe` · `events/unsubscribe` 이고, 초안에는 `events/poll` · `events/stream` 이 더 있다. ChatGPT 는 웹훅과 콜백 확인만 받고 poll · stream · `gap` · `terminated` 는 받지 않는다 | 문서(OpenAI · hookdeck · svix) |
| `events/list` 의 줄은 `name` · `description` · `delivery`(예: `["webhook"]`) · `inputSchema`(구독의 인자) · `payloadSchema`(사건의 `data`)다. 쪽이 넘으면 `nextCursor` 를 준다 | 문서(OpenAI · apidog) |
| `events/subscribe` 의 매개변수는 `name` · `arguments` · `delivery: { mode: "webhook", url, secret }` · `cursor`(없으면 `null`) · `ttlMs`(선택, `null` 이면 끝나지 않음)다. 비밀은 `whsec_` 로 시작하고 24~64바이트로 풀린다. 답은 `id` · `refreshBefore` · `cursor` · `truncated` 다 | 문서(OpenAI) |
| 구독은 (주체, 콜백 주소, 이름, 정준 JSON 의 인자)로 정해지고 같은 것을 다시 보내면 하나를 고친다. `events/unsubscribe` 는 구독 번호가 아니라 같은 이름 · 인자 · 콜백으로 가리키고 빈 결과를 준다 | 문서(OpenAI · hookdeck) |
| 콜백 확인은 서버가 보낸다. 구독을 받기 전에 `{ "type": "verification", "challenge": "…" }` 를 Standard Webhooks 로 서명해 콜백에 보내고, 콜백은 2xx 와 `{ "challenge": "…" }` 로 같은 값을 돌려준다. 서버는 시간이 일정한 견주기로 잰다 | 문서(OpenAI · svix · hookdeck) |
| 확인에 실패하면 JSON-RPC 오류 -32015(`CallbackEndpointError`, `data.reason` 은 `challenge_failed` · `timeout` 등)다. SEP-3415 는 같은 오류에 -32027 을 쓰고, -32023(NotFound) · -32024(Forbidden) · -32026(Unsupported) 과 함께 「임시 번호」라고 적었다 | 문서(OpenAI · PR #3415 · hookdeck) |
| 사건의 본문은 `eventId` · `name` · `timestamp`(ISO 8601) · `data` · `cursor` 이고 256KiB 까지다. 머리는 `webhook-id`(지금은 `eventId` 와 같다) · `webhook-timestamp`(초) · `webhook-signature`(`v1,<base64 HMAC-SHA256>`) · `X-MCP-Subscription-Id` 다 | 문서(OpenAI · apidog · hookdeck) |
| 다시 보낼 때는 같은 번호로 시각과 서명만 새로 짓고, 410 · 413 은 다시 보내지 않는다. 받는 쪽은 `webhook-id` 로 겹친 것을 거르고 5분 밖의 시각은 받지 않는다 | 문서(OpenAI · hookdeck · svix) |
| MCP TS SDK 1.31.0 에는 `events/*` 가 없고, 클라이언트는 `initialize` 의 답을 zod 로 읽으며 모르는 능력(`events`)을 버린다(`extensions` 는 남는다) | 코드(`node_modules/@modelcontextprotocol/sdk/dist/esm/types.js` 의 `ServerCapabilitiesSchema`) |
| SDK 서버는 생성자에 준 능력을 `initialize` 의 답에 그대로 싣는다. 본보기 앱의 `events: {}` 가 답에 남는다 | 본보기 앱을 띄워 `initialize` 를 보낸 답 |

그래서 이렇게 지었습니다.

| 지은 것 | 까닭 |
|---|---|
| 능력은 `events` 와 `extensions["io.modelcontextprotocol/events"]` 를 함께 읽는다. SDK 가 버리는 `events` 는 전송의 `onmessage` 를 먼저 걸어 첫 답에서 읽는다 | ChatGPT 에 붙이던 서버와 SEP 를 따르는 서버가 모두 돈다 |
| `events/*` 는 SDK 클라이언트의 `request` 로 보내고 답은 모양을 묻지 않는 `ResultSchema` 로 받는다 | zod 를 쓰지 않고 SDK 의 전송(세션 · SSE)을 그대로 쓴다 |
| 구독할 때 `cursor: null` · `ttlMs: null` 을 보낸다. 지난 사건은 받지 않고 끝나는 때를 두지 않는다 | 다시 구독하는 일(refresh)을 아직 짓지 않았다. 서버가 끝나는 때를 주면 그 뒤로는 사건이 오지 않는다 |
| 실패의 번호는 -32015 와 -32027 을 함께 「콜백 확인 실패」로 읽는다 | 두 문서가 다르고 SEP 의 번호는 임시다 |
| 실행의 사건 번호는 `<앱>/<webhook-id>` 다 | SEP 가 `webhook-id` 를 사건이 아니라 보낸 메시지의 번호로 바꾸는 중이라, 어느 쪽이든 다시 보낸 것은 같은 번호로 온다 |

아직 하지 않은 것은 다시 구독하기(refresh) · 비밀 바꾸기 · 구독의 인자(`arguments`) · poll 과 stream · `gap` 과 `terminated` 에 따른 처리 · 콜백
주소가 https 인지와 사설 주소인지 보는 일(앱 쪽의 몫) · 서버가 준 구독 번호(`X-MCP-Subscription-Id`)를 견주는 일입니다.

## 9: 앱에게 더 주기

앱이 7단계의 열쇠로 배포의 메모리 · 드라이브 · 받은편지함 · 다시 깨우기를 부르게 했습니다. 결정은
`docs/decisions/2026-11-05-앱에게-더-주는-것은-설치할-때-동의받고-부를-때마다-판정한다.md` 에 있습니다. 이번 단계는 실물 모델을 돌리지 않았고,
창의 e2e(`apps/shell/e2e/app-permissions.spec.ts`)는 7단계의 앱 녹취 `20261105-024210` 를 배포의 세션으로 재생해 화면의 단추로 새 도구를 부릅니다.

| 확인한 것 | 근거 |
|---|---|
| 화면이 부른 도구의 `_meta["os-playground/session"]` 에 실린 열쇠는 창이 지은 객체 그대로 간다. 칸(`apiUrl`)을 더해도 호스트를 고치지 않고 앱 서버까지 닿는다 | e2e(앱 화면의 「취향 기억하기」가 배포의 메모리에 쓴다) |
| 배포의 세션이 재생한 앱 녹취의 화면도 그 세션 번호로 열쇠를 받는다. 배포가 초대받은 프로젝트 공간이 그 앱의 「쓸 수 있는 공간」으로 선다 | e2e |
| 동의를 거두면 이미 화면에 있던 열쇠로 부른 다음 요청이 403 과 해요체 글로 돌아오고, 앱은 그 글을 도구의 답으로 그대로 보인다 | e2e · 커널 테스트(`app-api.test.ts`) |
| 모델이 부른 도구는 MCP 요청의 머리로 열쇠를 받으므로 `x-os-playground-api-url` 이 앱에 닿아야 한다 | 추측. SDK 가 `mcpServers` 의 `headers` 를 요청마다 싣는 것은 7단계 녹취로 보았지만, 새 머리는 실물로 보지 않았다 |
| 다시 깨우기가 연 세션의 첫 말에 `app-schedule.json` 이 붙고 앱의 메모가 말에 들어가지 않는다 | 커널 테스트(녹취 재생) |

### 9단계에서 미룬 것

| 미룬 것 | 지금 |
|---|---|
| 개발자 기록의 문(개발자 계정 · 조직의 「개발자에게 기록 보이기」 동의) | 로그인이 없어 누구나 부른다. 늘 가명이다 |
| 받은편지함의 사람마다 읽음 · 받는 이 고르기 · 메뉴의 자리 | 조직 하나에 읽음 하나다. `/inbox` 에 홀로 선다 |
| 앱 폴더만 읽는 메모리 권한 | `memory.read` 는 저장소 전체를 읽는다 |
| 다시 깨우기의 한도 · 거두기 · 앱 쪽의 목록 | 30일 안이라는 것만 본다 |
| 앱이 한 일의 보존 기간 | 덧붙이기만 한다 |
| 실물 녹취 | 모델이 새 도구를 부른 녹취가 없다 |

## 10c: 시스템 도구

시스템 도구를 커널 프로세스 안의 MCP 서버 `os` 로 붙이고(`packages/kernel/src/system-tools/`), 배포가 연 세션에서 실물로 한 번
돌렸습니다. 결정은 `docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 에 있습니다.

| 녹취 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-042952` 첫 말 하나(Haiku · 낮음 · 승인 요청, $0.0026) | 마케팅팀의 카피 배포가 연 세션이다. 모델이 `drive_list` 를 공간 없이 불러 공간의 번호를 알아내고(묻지 않음), 쓸 수 있다고 답한 프로젝트 공간에 `drive_write` 로 `brief.md` 판 1 을 썼다. 쓰기만 사람에게 물었다. 같은 차례에 자기 메모리의 `MEMORY.md` 를 Bash 로 먼저 열어 보았다(없어서 실패) | 없음. 공간 번호를 모델이 알 길이 필요해서 `drive_list` 를 공간 없이 부르면 읽을 수 있는 공간을 돌려주게 미리 만들었다 |

### 채널 도구로 미룬 것

| 미룬 것 | 지금 |
|---|---|
| `inbox.report` | 10c-3 에서 `system-tools/inbox.ts` 로 더했다(아래). 채널 도구 넷은 10c-2 에서 더했다 |
| 파일을 지우는 도구 | `drive.write` 는 지우지 않는다. 지우는 도구를 두면 되돌릴 수 없는 일(`destructive`)인지 다시 정한다 |
| 정의의 도구 정책으로 `os` 도구를 끄거나 늘 묻기 | 콘솔의 도구 권한 줄에 서지 않는다. 정의에 `mcp__os__…` 이름을 적으면 `disallowedTools` 와 늘 묻기(PreToolUse 훅)가 걸릴 것이다(추측). 읽기 도구는 `allowedTools` 에 있어 `canUseTool` 을 거치지 않으므로 늘 묻기가 이기는지 실물로 봐야 한다 |
| 앱 번호 `os` 를 막기 | 앱이나 정의가 `os` 라는 서버를 적으면 시스템 도구가 덮어 이긴다. 매니페스트에서 그 번호를 거절하지는 않는다 |

## 10c-2: 채널 컨텍스트

채널 도구 넷(`channel.read` · `channel.search` · `thread.open` · `summary.update`), 멘션되거나 불린 에이전트의 브리핑, 코디네이터의 층진
채널 요약을 더하고 깨어난 코디네이터를 실물로 한 번 돌렸습니다. 결정은 `docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`
와 `…-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 에 있습니다.

| 녹취 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-075601` 깨어난 코디네이터(Haiku · 낮음 · 자동, $0.0048 · 4턴 · 12초) | 카피의 스레드를 모델 없이 장부에 적고 커널이 일지와 스레드 파일을 쓴 뒤 팀장을 `wakeByEvent` 로 깨웠다. 팀장의 세션은 붙은 `thread-finished.json` 을 Read 로 읽고, 자기 메모리의 `MEMORY.md` 를 Read 로 열어 본 뒤(없어서 실패, 앞 녹취와 같다) `summary_update` 를 한 번 불러 판 1 을 썼다. 요약은 목표 · 진행 중인 일 · 결정 · 열린 질문 · 최근 스레드 · 최근 일지의 여섯 묶음이고, 스레드의 답에 적힌 「2번을 메인 카피로」를 결정으로 올렸다. 쓰는 도구인데 자동의 분류기(`classifier`)가 묻지 않고 허용했다. 문맥은 23,206 → 25,408 토큰이었다 | 없음 |

| 본 것 | 근거 |
|---|---|
| 처음 쓴 어림(한글 한 글자에 1, ASCII 네 글자에 1)은 한국어를 절반 가까이 모자라게 센다. 요약 425자가 어림 242, 실물 405 토큰이었다. 한글 사이의 빈칸과 부호가 따로 토큰이 되기 때문이다. 한글 1.5 · 영문과 숫자 0.3 · 빈칸과 부호 0.6 으로 고치자 요약 398(실물 405), 한국어 문장 122(103), 영어 문장 41(40)이 되었다 | 실물 `count_tokens`(Haiku 5.5) · `packages/agents/src/channel-memory.ts` |
| 첫 차례 브리핑은 고정 부분(머리 · 채널 · 더 꺼내 보기)이 450 토큰쯤이고, 위 녹취의 요약(400)과 짧은 캔버스와 스레드의 말 셋을 실으면 어림 1,113 · 실물 1,124 토큰이다. 상한은 4천(어림)이고 캔버스 600 · 요약 2천의 몫을 넘으면 자르고 무엇을 잘랐는지 적는다 | 실물 `count_tokens` · `packages/agents/src/channel-briefing.test.ts` |
| 브리핑은 사람의 말 앞에 `<channel-briefing>` 틀로 붙고 `user.said` 는 그대로다. 재생은 같은 말로 녹취를 찾고 브리핑은 지금의 장부로 다시 짓는다(`channel.briefed`) | `packages/kernel/src/channel-briefing.test.ts` |

| 지은 것 | 까닭 |
|---|---|
| 채널의 목적 칸은 없다. 브리핑의 「채널」은 이름 · 구성원 · 코디네이터를 적고 목적은 캔버스가 맡는다 | 팀과 프로젝트의 표에 목적이나 설명 칸이 없다. 칸을 더하는 대신 사람이 고치는 캔버스를 쓴다 |
| 위임장은 브리핑에 다시 싣지 않는다. 코디네이터가 연 스레드면 「위임」에 누가 넘겼는지만 적고, 위임장은 첫 말로 간다 | 같은 글이 두 번 들어가면 크기만 는다 |
| 코디네이터가 연 스레드는 뿌리 메시지를 코디네이터가 쓴다(`@팀원 제목`, `author_instance_id`) | 본문에서 누가 누구에게 넘겼는지 보이고, 브리핑이 뿌리 메시지의 쓴 이로 위임을 안다 |
| 일지와 스레드 파일은 커널이 쓰고 판의 쓴 이는 그 스레드의 세션이다 | 팀원 에이전트는 팀 공간에 쓰지 못한다. 에이전트가 고른 글이 아니라 세션의 기록을 옮긴 것이다 |
| 스레드의 차례가 끝날 때마다 코디네이터를 새 세션으로 깨운다. 코디네이터 자신의 스레드가 끝나도 깨운다 | 마지막 세션을 이으면 그 세션이 스레드일 때 끝날 때마다 다시 깨우는 고리가 선다. 줄이는 일(몇 분 모아 한 번)은 열린 질문이다 |
| 하루 한 번 깨우는 일정은 채널 공간의 `.channel/설정.json` 에 8단계 일정의 모양으로 둔다. 없으면 서울의 밤 11시 50분이고, `daily: null` 이면 깨우지 않는다. 그날 일지가 없으면 깨우지 않는다 | 표를 더하지 않고 사람이 「파일 및 링크」에서 고친다. 판이 남는다 |
| 일지 · 스레드 파일은 본문의 파일 카드로 세우지 않고, 캔버스 탭의 「요약」과 「파일 및 링크」에서 본다 | 스레드가 끝날 때마다 판이 올라 본문이 카드로 덮인다 |

아직 하지 않은 것은 주간 묶음(`요약/<연도>-W<주>.md`)과 코디네이터 깨우기를 몇 분씩 모으기입니다. `inbox.report` 와 배포한 서버의 시계 창구는
10c-3 에서 더했습니다(아래).

## 10c-3: 받은편지함 보고와 배포한 서버의 시계

코디네이터가 사람에게 보고하는 시스템 도구 `inbox.report` 와, Vercel Cron 이 매분 부르는 시계 창구(`/api/cron/tick`)를 더했습니다. 결정은
`docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 「10c-3」과
`…-깨우기는-실행을-먼저-잡고-Standard-Webhooks-로-받는다.md` 「배포한 서버의 시계」에 있습니다.

| 녹취 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-090646` 코디네이터의 보고(Haiku · 낮음 · 자동, $0.0039 · 2턴 · 6초) | 채널 요약에 결정 하나와 열린 질문 하나를 적어 둔 마케팅팀 채널에 사람이 아무도 부르지 않고 「오늘 정한 것과 내가 정해야 할 것을 받은편지함으로 보고해 줘」를 남겼다. 팀장의 스레드 세션이 브리핑의 요약만 보고 다른 도구 없이 `inbox_report` 를 한 번 불렀고, 제목은 「마케팅: 오늘 정한 것 1건, 사람이 정할 것 1건」, 본문은 정한 것 · 사람이 정할 것 · 출처의 세 단락이었다. 쓰는 도구인데 자동의 분류기(`classifier`)가 묻지 않고 허용했다. 문맥은 캐시 쓰기 24,740 · 읽기 24,043 토큰이었다 | 없음 |
| (지운 녹취) 같은 실행에서 이어 깨어난 팀장 | 팀장 자신의 스레드가 끝나자 커널이 팀장을 `THREAD_FINISHED_TEXT` 로 다시 깨웠고(10c-2 의 규칙), 녹취를 뜨던 테스트가 끝나며 그 세션은 첫 말만 적힌 채 멈췄다. SDK 의 첫 훅(`UserPromptSubmit`)도 적히지 않아 모델을 부르기 전에 멈춘 것으로 본다(추측: 청구서로 확인하지 않았다). 같은 말의 녹취 `075601` 과 겹치므로 지웠다 | 없음. 녹취를 뜨는 스크립트는 깨운 세션까지 기다리거나 깨우기를 끄고 떠야 한다 |

| 본 것 | 근거 |
|---|---|
| Vercel Cron 은 프로젝트의 `vercel.json` 의 `crons`(`path` 는 `/` 로 시작, `schedule` 은 다섯 칸)로 정하고, 운영 배포의 주소에 HTTP `GET` 으로 부른다. 사용자 에이전트는 `vercel-cron/1.0` 이고, 머리 `x-vercel-cron-schedule` 에 그 식이 실린다. 시간대는 늘 UTC 다 | 문서 `vercel.com/docs/cron-jobs` · `…/project-configuration/vercel-json`(mcp__Vercel__search_vercel_documentation 과 문서 원문, 2026-11-05 에 읽음) |
| 프로젝트에 환경 변수 `CRON_SECRET` 을 두면 Vercel 이 그 값을 `Authorization: Bearer <값>` 으로 실어 보낸다. 문서는 16자 이상의 무작위 글을 권하고, 본보기 처리기는 비밀이 없거나 틀리면 401 을 돌려준다 | 문서 `vercel.com/docs/cron-jobs/manage-cron-jobs` 「Securing cron jobs」 |
| 플랜마다 최소 주기가 다르다. Hobby 는 하루 한 번이고 그보다 잦은 식은 배포가 실패하며, 정한 시의 한 시간 안 아무 때나 부른다(±59분). Pro · Enterprise 는 매분이고 그 분 안에 부른다. 프로젝트마다 100개까지 둔다 | 문서 `vercel.com/docs/cron-jobs/usage-and-pricing` |
| 부름은 최선의 노력이다. 실패하면 다시 보내지 않고, 빠지는 분이 있으며, 같은 분을 두 번 부를 수도 있다. 리다이렉트는 따르지 않는다. 문서는 겹침에 잠금을, 두 번에 멱등을 권한다 | 문서 `vercel.com/docs/cron-jobs/manage-cron-jobs` 「Cron job delivery and idempotency」 |

| 지은 것 | 까닭 |
|---|---|
| 창구는 `GET /api/cron/tick` 하나이고 커널의 `tickClock`(배포의 일정 → 채널의 하루)을 부른다. 깨운 수(`deployments` · `channels` · `woke`)를 돌려준다 | 둘을 따로 두면 Vercel 의 cron 이 둘이 되고, 문서의 「한 분에 두 번」을 둘 다 견뎌야 한다 |
| `vercel.json` 은 `apps/shell/vercel.json` 에 두고 매분(`* * * * *`)이다 | Vercel 프로젝트의 뿌리를 창(`apps/shell`)으로 둘 것이라 그 자리에 둔다(추측: 아직 배포하지 않았다). 배포의 일정은 90초 유예 안의 마지막 시각만 돌므로 매분 불러야 한다 |
| 비밀은 SHA-256 으로 같은 길이로 만든 뒤 `timingSafeEqual` 로 견주고, 서버에 비밀이 없거나 비었으면 늘 401 이다 | 문서의 본보기는 `!==` 로 견주어 맞은 글자 수가 시간으로 샐 수 있다. 비밀 없이 열어 두면 누구나 매분 배포를 깨운다 |
| 두 번 깨우지 않는 것은 장부가 지킨다. 로컬의 30초 시계와 창구가 같은 때 불러도 같은 예약 시각 · 같은 사건 번호의 실행은 하나다 | 문서가 권하는 멱등이 8단계의 「실행을 먼저 잡기」로 이미 서 있다. 따로 잠금을 두지 않았다(`packages/kernel/src/scheduler.test.ts`) |
| Hobby 에서는 매분 cron 을 배포할 수 없다 | 이 창을 Hobby 에 올리면 `vercel.json` 의 식을 하루 한 번으로 바꿔야 하고, 그러면 배포의 일정은 90초 유예에 걸려 거의 돌지 않는다. 그때는 Workflow 로 잠들었다 깨는 길을 다시 본다 |

## 10b: 조직 레일 · 사이드바 · 채널 화면(추측)

결정은 `docs/decisions/2026-11-05-사이드바는-조직-먼저-루트-메뉴와-팀-채널-DM-으로-짠다.md` 와 `…-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 에
있습니다. 아래는 화면 사진으로 확인하지 못해 추측으로 정한 것입니다.

| 자리 | 추측 | 근거 |
|---|---|---|
| 루트 메뉴를 누르면 가는 곳 | 에이전트는 개요, 팀은 모든 팀, 앱은 설치한 앱, 드라이브는 공용 공간 | Console 의 에이전트 메뉴가 개요에서 시작한다 |
| 「나」와의 DM | 배포 없는 새 세션으로 간다. 배포 없이 연 세션은 그 아래 접힌 「최근 세션」에 모인다 | Slack 의 나에게 보내는 메시지 |
| 답글 수 | 사람의 답과 끝난 차례의 에이전트 답을 함께 세고 본문의 메시지는 세지 않는다. 도는 차례는 「답하는 중」으로 적는다 | 스레드의 답이 메시지가 아니라 세션이라 차례로 센다 |
| 반응 | 사람이 다는 반응은 아직 없고, 스레드 세션마다 그 상태의 반응 하나(👀 · ✋ · ✅ · ⚠️)를 단다 | Slack 의 봇이 이모지로 처리 상태를 알리는 관례 |
| 파일 카드 | 그 채널 공간의 지금 판마다 카드 하나가 그 판을 쓴 때에 선다 | 채널 본문에 파일을 붙이는 길이 아직 없다 |
| 캔버스 | 그 채널 공간의 `캔버스.md` 하나다 | 드라이브 문서를 캔버스로 쓴다는 사람의 결정 |
| 알림 · 채널에서 찾기 · 탭 더하기 · 첨부 · 이모지 | 자리만 세우고 꺼 두었다 | 아직 할 일이 없다 |
| 스레드에서 다른 에이전트를 부를 때 | 그 에이전트의 세션이 같은 스레드에 새로 서고, 첫 차례의 브리핑으로 앞서 스레드에 온 말을 받는다(10c-2). 다음 차례부터는 지난 차례 뒤 다른 세션에 새로 온 말만 받는다 | 브리핑의 차이는 `packages/agents/src/channel-briefing.test.ts` · `packages/kernel/src/channel-briefing.test.ts` |

## 11b: 팀 템플릿 화면(추측)

템플릿 화면의 사진은 없습니다. 사람이 「템플릿 구성쪽은 Claude Console 의 에이전트 화면을 참고하기」라고 했고, Console 의 에이전트 상세
(이동 경로 · 아이콘과 큰 제목 · 한 줄 설명 · 고정폭 번호 · 마지막 업데이트 · 만든 사람 · 주 단추와 ⋯ · 탭 · 「버전: N 최신」 ·
「렌더링됨 | 원본」 · 왼쪽 제목과 설명 · 오른쪽 칸)는 에이전트 상세가 이미 따른 것을 그대로 씁니다. 아래는 그 밖에서 추측으로 정한 것입니다.

| 자리 | 추측 | 근거 |
|---|---|---|
| 자리와 주소 | 「팀」 겹의 「템플릿」 메뉴, `/teams/templates`. 템플릿 목록은 표(이름과 설명 · 팀원 · 판 · 마지막 업데이트) | 팀이 템플릿의 단위다(결정 노트). 목록은 에이전트 목록과 같은 모양 |
| 주 단추 | 「넣기」(내려받기 아이콘). Console 의 「▷ 세션 시작」 자리 | 템플릿으로 하는 첫 일이 넣기다 |
| ⋯ 메뉴 | 새 판으로 저장 · 복제 · 원본 복사. 지우기는 없다 | 장부에 템플릿을 지우는 연산이 없다 |
| 탭 | 구성 · 팀원 · 일정 · 공간 틀 · 판 내력. 「버전」과 「렌더링됨 · 원본」은 앞의 네 탭에 함께 서고, 원본은 템플릿 JSON 전체다 | 지시. 정의의 원본이 정의 JSON 인 것과 같게 |
| 구성의 단락 | 일반(이름 · 설명) · 채울 칸(이름 · 표시 이름 · 종류 글/주소/목록/고르기 · 기본값 · 고를 것 · 꼭 채워야 해요) · 필요한 앱(앱 번호 · 권한 셋 · 쓰는 까닭) · 승인 자리(열쇠 · 자리 이름 · 하는 일) | 템플릿의 칸(`Template`) 그대로 |
| 팀원 탭 | 팀원마다 단락 하나(제목은 역할). 칸은 에이전트 상세의 일반 단락(이름 · 모델과 노력 · 설명 · 시스템 프롬프트)에 역할 · 팀장으로 정하기 · 첫 말 · 예산을 더하고, 도구 · Skills · MCP 서버는 수와 「정의 원본 보기」로만 보인다 | 지시(「에이전트 화면처럼 고치는 칸」) |
| 일정 · 공간 틀 탭 | 일정 줄마다 팀원 · cron · 시간대 · 보낼 말과 「다음 실행」. 틀 파일은 왼쪽 경로 목록과 오른쪽 경로 · 내용 편집기. 프로젝트 템플릿은 폴더(칩) · 파일 · 첫 말 · 일정 | 배포 만들기의 일정 칸 · 드라이브의 파일 칸 |
| 판 내력 | 왼쪽 판 목록, 오른쪽 「앞 판 → 뒤 판」과 렌더링됨(단락마다 더함 · 뺌 · 바뀜 배지) · 원본(JSON 의 통합 차이) | 「변경 사항」 곁칸의 차이 보기 |
| 넣기 | 네 걸음의 쪽(조직 · 채울 칸 · 승인자 · 계획 보기). 조직은 지금 「로컬」 하나지만 고르는 칸을 둔다. 걸음을 넘길 때 그 걸음의 고칠 곳만 칸 아래에 적는다 | 배포 만들기가 쪽이다. 단계 표시는 블록 `Stepper` |
| 계획 보기 | 팀 · 팀원 표(역할 · 정의 · 모델 · 일정) · 승인자 · 팀 공간의 틀 · 필요한 앱(빠진 앱마다 「설치하기」) · 그대로 남는 자리 · 팀 채널의 소개 미리 보기 | 도메인의 계획(`planInjection`)이 돌려주는 것 그대로 |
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
| 리디렉트 전에 issuer 를 PKCE 와 같은 기록에 적고, 콜백의 `iss` 를 RFC 9207 §2.4 의 표대로 정규화 없이 견준다. 어긋난 응답의 `error` 는 보이지 않는다(MUST) | 봉인한 흐름에 issuer · `authorization_response_iss_parameter_supported` 를 적고 표대로 견준다. 콜백은 화면에 까닭의 이름만 붙여 돌려보내고 인가 서버의 글은 싣지 않는다 | 문서(「Authorization Response Validation」, SEP-2468) |
| state 를 쓰고 견준다(SHOULD) | 192비트 state 를 시간이 일정하게 견준다. 다르면 흐름을 지우지 않는다 | 문서(「Open Redirection」) |
| `Authorization: Bearer` 를 모든 요청에 싣고, 주소에 싣지 않는다(MUST) | 화면 길은 SDK 의 `authProvider`, 모델 길은 `mcpServers` 의 `headers` 로 싣는다 | 문서(「Access Token Usage」) |
| 그 MCP 서버의 인가 서버가 준 토큰만 보낸다(MUST NOT 다른 토큰) | 금고의 `resource` 가 앱 서버 주소를 덮을 때만 보낸다. 주소가 바뀌면 보내지 않고 「다시 연결」이다 | 문서 |
| 갱신 토큰을 전송 · 저장에서 비밀로 둔다(MUST). 갱신 토큰을 기대하지 않는다 | AES-256-GCM 으로 봉인해 장부에 둔다. 갱신 토큰이 없으면 끝날 때까지 쓰고 「다시 연결(expired)」이다 | 문서(「Refresh Tokens」 · 「Token Theft」) |
| 403 `insufficient_scope` 면 받은 범위와 도전의 범위를 합쳐 다시 인가하고(SHOULD), 다시 시도에 한도를 둔다 | 합친 범위를 `required_scope` 에 적고 「다시 연결(scope)」로 둔다. 사람이 「다시 연결하기」를 눌러야 다시 인가한다(자동으로 되풀이하지 않는다) | 문서(「Step-Up Authorization Flow」) |
| 401 이면 토큰을 다시 얻는다 | 한 번 갱신해 다시 부르고, 그래도 401 이거나 갱신이 `invalid_grant` 면 「다시 연결(revoked)」 | 문서 · SDK 2.x 의 `AuthProvider.onUnauthorized` |

### 2026-07-28 과 SDK

| 확인한 것 | 근거 |
|---|---|
| 2026-07-28 은 `initialize` 를 걷고 요청마다 `_meta` 에 `io.modelcontextprotocol/protocolVersion` · `clientCapabilities`(그리고 SHOULD `clientInfo`)를 싣는다. 서버는 `server/discover` 를 꼭 갖고, 모르는 판이면 `-32022 UnsupportedProtocolVersion`(`data.supported`)이다. `Mcp-Session-Id` · GET 흐름 · 재개가 없어졌다 | 문서(변경 기록 · 「Versioning and Compatibility」 · 「Streamable HTTP」) |
| HTTP 에서 두 시대를 함께 받는 클라이언트는 새 요청을 먼저 보내고, 400 의 몸이 새 시대의 오류가 아니면 `initialize` 로 돌아간다. POST 마다 `MCP-Protocol-Version` · `Mcp-Method` · `Mcp-Name` 머리가 있어야 한다 | 문서(「Streamable HTTP」 「Backward Compatibility」) |
| `@modelcontextprotocol/sdk` 1.32.2(2026-10-23)는 2025-11-25 까지다. README 가 「2026-07-28 은 v1 에 없고 v2 에 있다」고 적었다 | 코드(npm 의 꾸러미) |
| `@modelcontextprotocol/client` 2.4.0(2026-10-23)의 `versionNegotiation: { mode: "auto" }` 가 `server/discover` 로 두드리고, 새 시대면 요청마다 `_meta` 를, 옛 시대면 `initialize` 를 쓴다. 옛 SDK 1.x 서버(`-32601` 을 준다)에는 옛 시대로 돌아간다 | 코드 · 커널 테스트(`mcp-client.test.ts`) |
| SDK 2.x 클라이언트는 새 시대의 결과에 `resultType` 이 없으면 사용자 정의 메서드(`events/*`)의 결과라도 받지 않는다(「servers implementing protocol revision 2026-07-28 MUST include it」) | 실물에서 본 것(SDK 를 직접 불러 봄) |
| SDK 2.x 도 능력을 zod 로 읽으며 모르는 칸(`events`)을 버린다. `server/discover` 를 결과 틀 없이 물으면 SDK 2.x 서버가 적은 `events: {}` 가 남는다 | 실물에서 본 것 · 커널 테스트 |
| SDK 2.x 의 전송은 토큰 없이 401 이면 `UnauthorizedError`, `onUnauthorized` 가 던진 오류는 그대로, 403 `insufficient_scope` 면 (OAuth 공급자가 없을 때) `InsufficientScopeError`(`requiredScope`)를 던진다 | 실물에서 본 것 |
| Agent SDK 0.3.318 은 `@modelcontextprotocol/sdk ^1.29.0` 을 피어 의존으로 둔다. 그래서 1.x 를 걷지 못한다 | 코드(`package.json`) |
| 클로드 코드는 http MCP 서버가 401 을 주면 제 OAuth 흐름으로 「로그인 필요(needs-auth)」 상태가 된다 | 추측(세션 레일의 커넥터 상태 이름이 그 흐름을 가리킨다). 그래서 연결하지 않은 앱은 모델 길에 넘기지 않는다 |

### 아직 하지 않은 것

| 하지 않은 것 | 지금 |
|---|---|
| 지켜지는 앱을 실물 클로드 코드에 붙인 녹취 | 모델 길은 커널 테스트가 `mcpServers` 의 머리로 잰다. e2e 는 녹취를 재생해 모델 길이 서버를 부르지 않는다 |
| 본보기 앱의 2026-07-28 | SDK 1.x 서버라 e2e 의 화면 길은 2025-11-25 로 붙는다. SDK 2.x 의 `createMcpHandler` 로 옮기면 두 시대를 함께 받는다 |
| 열쇠 돌리기 · 서버가 여럿일 때의 갱신 잠금 · 도는 차례 안에서 끝나는 토큰 | 결정 노트의 「아직 하지 않은 것」 |
| 실물 인가 서버와의 상호 운용 | 시험용 인가 서버 둘로만 쟀다. OIDC 서버의 `application_type` 거절, 토큰 끝점의 `client_secret_*`, 돌리지 않는 갱신 토큰은 단위 테스트로만 잰다 |

## 13: 환경과 배포의 컴퓨터(샌드박스 없는 몫)

환경을 Managed Agents 의 Environment 모양으로 세우고 배포가 가리키게 했다(`docs/decisions/2026-11-05-환경은-Managed-Agents-모양을-따르고-배포가-가리킨다.md`).
실물 모델의 동작과 상관없는 일이라 녹취는 새로 뜨지 않았다.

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
| 환경에는 버전이 없다. 자주 바꾸면 어느 세션이 어떤 설정으로 돌았는지 직접 기록하라고 한다 | 문서(Environments) |
| 보관하면 읽기 전용이고 이미 있는 세션은 계속 돈다. 지우기는 가리키는 세션이 없을 때만 된다 | 문서(Environments) |
| 세션을 만들 때 `agent` 와 `environment_id` 를 함께 넘긴다. 같은 환경을 가리켜도 세션마다 샌드박스가 따로 선다 | 문서(Sessions) |

### Vercel Sandbox 로 옮길 수 있는지

13단계의 샌드박스 어댑터가 커널의 `ComputerHost`(`start` · `stop`)와 컴퓨터 한 줄(뜬 환경 · 설정 · 때 · 상태)로 옮겨지는지 Vercel 문서로
확인했다. 계정에 쓰는 일은 하지 않았다.

| 본 것 | 우리 모양으로는 | 근거 |
|---|---|---|
| `Sandbox.create({ name })` 의 샌드박스는 기본으로 지속(persistent)이고 이름으로 다시 찾는다(`Sandbox.get({ name, resume })`). 멈추면 파일 시스템을 스냅숏으로 남긴다 | 배포 번호를 이름으로 쓰면 「배포 하나에 컴퓨터 하나」가 된다. `start` 는 처음이면 `create`, 아니면 `get` 으로 이어 쓰고, `stop` 은 `sandbox.stop()` 이다 | 문서(Sandbox SDK · Persistent sandboxes) |
| `resources` 는 `vcpus` 와 `memory` 이고, 메모리는 vCPU 하나에 2048MB 로 정해진다. vCPU 는 1 이나 짝수다 | `computer.resources.vcpus` 를 그대로 넘긴다. 메모리는 고르지 않는다 | 문서(Update a sandbox · `sandbox.memory`) |
| vCPU 의 위 끝 | 우리는 8 로 두었다 | 추측(문서에서 끝을 찾지 못했다) |
| `networkPolicy` 는 `allow-all` · `deny-all` 이나 도메인 목록(`allow`, `*.github.com` 같은 와일드카드)이다. `sandbox.update({ networkPolicy })` 는 도는 세션에도 바로 걸린다 | Unrestricted 는 `allow-all`, Limited 는 `allowed_hosts` 에 패키지 관리자 호스트(허용했으면 Managed Agents 의 목록)와 정의의 MCP 서버 호스트(허용했으면)를 더한 `allow` 다. 네트워크만 바뀐 「옛 설정」은 다시 띄우지 않고 고칠 수 있다 | 문서(Sandbox SDK · Firewall) |
| `*.example.com` 이 `example.com` 자체에도 맞는지 | Managed Agents 는 맞지 않는다. Vercel 의 예(`--allowed-domain "*.npmjs.org" --allowed-domain "registry.npmjs.org"`)는 둘을 함께 적는다 | 추측. 같다면 그대로, 다르면 어댑터가 맨 이름을 빼야 한다 |
| `mounts` 는 절대 경로마다 Drive 하나이고 샌드박스 하나에 넷까지다. 기본은 읽기 · 쓰기이고 `drive.snapshot()` 은 여러 샌드박스가 함께 붙이는 읽기 전용 스냅숏이다. `sandbox.update({ mounts })` 는 다음 세션부터 걸린다 | 홈은 읽기 · 쓰기 Drive, 팀 공간 · 프로젝트 공간은 스냅숏이다(결정 노트 「앱의 데이터와 에이전트의 컴퓨터와 프로젝트 드라이브의 모양」과 같다). 드라이브가 바뀐 옛 설정은 다시 띄워야 한다 | 문서(Drives · Sandbox SDK) |
| 네트워크 정책의 `transform` 은 허용한 도메인으로 가는 요청에 머리(`x-api-key` 등)를 넣는다(Pro · Enterprise) | 금고의 토큰을 샌드박스에 넣지 않고 허용한 앱의 호스트에만 싣는 길이다. `computer.app_credentials` 를 지키는 자리가 될 수 있다 | 문서(Sandbox SDK) |

### 로컬 어댑터가 하지 않는 것

| 본 것 | 근거 |
|---|---|
| 로컬 어댑터는 고용할 때 펼친 홈 폴더를 그대로 쓰고, 네트워크 · 패키지 · 자원 · 드라이브 · 금고 줄은 장부에 적기만 한다. 에이전트는 이 서버의 프로세스로 돌아 이 컴퓨터의 네트워크를 그대로 쓴다 | `packages/kernel/src/computers.ts` 의 `localComputers` |
| 실물 차례는 환경의 금고 줄을 보지 않고 연결한 앱의 토큰을 모두 싣는다 | `packages/kernel/src/app-turn.ts` |

## 12: 조직 레일 · 로그인

로그인과 조직 여럿을 지으려고 Next 16 의 문서 · Supabase 문서 · `@supabase/ssr` 의 코드 · Playwright 의 코드를 읽었습니다(2026-11-05). 원격 Supabase 에는
붙지 않았고, Supabase 어댑터는 지은 열쇠 쌍으로 서명한 토큰과 쿠키로만 쟀습니다. 실물 모델과 상관없는 일이라 녹취는 새로 뜨지 않았습니다. 결정은
`docs/decisions/2026-11-05-행위자는-요청마다-경계에서-넘기고-조직은-쿠키에-둔다.md` 에 있습니다.

### 확인한 것

| 본 것 | 근거 |
|---|---|
| Next 16 의 프록시(옛 미들웨어)는 기본이 Node 실행 환경이고, 인증에는 쿠키만 보는 낙관적 확인을 권한다. 미리 읽기마다 돌아서 DB 를 읽지 말라고 한다 | 문서(`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md` · `02-guides/authentication.md`) |
| 프록시는 rewrites(`beforeFiles`)보다 먼저 돈다. 그래서 샌드박스 출처의 요청도 프록시를 지나므로 호스트로 걸러 보낸다 | 문서(프록시의 실행 차례) · 추측(빌드에서 확인하지 않고 문서의 차례만 따랐다) |
| Supabase 의 JWKS 는 `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json` 이고 비대칭 열쇠(ES256 권장 · RS256)만 내준다. 가장자리가 10분 담는다 | 문서(「JWT Signing Keys」 · 「JWTs」) |
| 접근 토큰의 칸: `iss` 는 `https://<ref>.supabase.co/auth/v1`, 로그인한 사람의 `aud` · `role` 은 `authenticated`, `sub` 는 사람의 uuid. `user_metadata` 는 사람이 고칠 수 있어 판정에 쓰지 않는다 | 문서(「JWT Claims Reference」 · Supabase 스킬의 보안 점검표) |
| `@supabase/ssr` 의 세션 쿠키는 `sb-<ref>-auth-token` 이고, 3180자를 넘으면 `.0` · `.1` 로 나뉘며, 값은 `base64-` 와 세션 JSON 의 base64url 이다 | 코드(`@supabase/ssr` 0.12.7 의 `cookies.js` · `utils/chunker.js`) |
| Playwright 의 `request` 기본 장치도 프로젝트의 `storageState` 를 싣는다. 그래서 e2e 의 창구 부름도 로그인한 상태로 돈다 | 코드(`playwright/lib/index.js` 의 `runBeforeCreateRequestContext`) |

### 하지 않은 것

| 하지 않은 것 | 지금 |
|---|---|
| Supabase 의 로그인 화면 · 토큰 새로 고침 · 실물 프로젝트와의 상호 운용 | 서버는 쿠키를 확인만 한다. 이메일과 비밀번호로 들이는 창구는 Supabase 어댑터에서 501 이다 |
| 설치한 앱의 표 | 조직마다 파일 하나다. 배포한 창에서는 파일이 남지 않는다 |
| 조직 만들기 · 초대 · 구성원 빼기 | 시드의 조직 둘 · 계정 둘뿐이다 |
| 채널의 공개 여부 · DM 의 소유자 | `canSeeChannel` · `canSeeSession` 이 같은 조직이면 모두 본다(12b 가 더한다) |

## 더 받아야 할 화면 사진

- 권한 방식 메뉴(「자동」을 눌렀을 때)
- 「+」 의 커넥터 하위 메뉴, 「/」 를 적었을 때의 슬래시 명령 목록
- 공유 창, 「항상 허용」이 서는 승인 카드
- 접힌 도구 호출을 펼친 모습(종류별 요약의 규칙)
- 계획 곁칸이 비어 있을 때, 백그라운드 작업이 도는 중일 때(「실행 중」 묶음의 모양)
- Claude 앱에서 MCP 앱의 화면이 대화 안에 선 모습, 크게 보기 · 작은 창의 틀과 단추
- Console 의 배포 상세(상태 · 다음 실행 · 실행 기록의 모양). 지금 배포 카드의 배지 · 「일시 중지」 · 「실행 기록」의 글은 추측이다
- 팀 템플릿을 고르고 넣는 실물 화면(Buzz 의 기본 에이전트 소개 · 에이전트 팀 템플릿을 둔 다른 제품). 지금 템플릿 화면은 모두 추측이다
- Claude 앱에서 원격 커넥터를 연결하는 화면. 지금 「연결하기」 · 「다시 연결 필요」 · 「연결 끊기」의 자리와 글은 추측이다

## 2026-11-05 실물 녹취

Console 열쇠(`CLAUDE_API_KEY`)로 뜬 아홉 녹취와, 그것으로 도는 e2e 여섯(`apps/shell/e2e/recorded.spec.ts`)입니다. 비용은 모두 합쳐 약 $0.6 입니다.

| 녹취 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `002404` 항상 허용 두 번 | 처음에는 둘째 차례가 다시 물었다. 규칙이 `settings.local.json` 에 적히는데 읽지 않았다 | 커널이 로컬 설정을 읽는다 |
| `002531` 도는 명령 멈추기 | 위 「`query.interrupt()` 뒤에」 줄 | 없음. 화면은 진단 글을 숨기고 「멈췄어요」만 보인다 |
| `002551` 그림 | 모델이 그림을 바로 읽는다 | 없음 |
| `002601` · `002619` 자동 · 모델 · 노력 | 묻지 않고 고친다. Haiku · 낮음 $0.002, Opus · 중간 $0.050 | 없음 |
| `002634` 백그라운드 작업 | 결과 뒤에도 흐름이 열려 있다가 다시 깨어 답한다 | 답이 끝나도 백그라운드 목록을 비우지 않는다 |
| `003021` · `003036` · `003045` 배포의 메모리 | 처음에는 메모리를 두 곳(우리 폴더와 클로드 코드의 자동 메모리)에서 찾았다 | 배포의 메모리를 `autoMemoryDirectory` 로 넘긴다 |

아직 녹취로 보지 못한 것은 모델이 `TaskCreate` 를 쓰는 차례입니다. 하위 에이전트는 `20261105-015309`(Haiku, $0.004)로 떴습니다. SDK 0.3.318 은 하위 에이전트를 `Agent` 도구로 부르고, 그 에이전트의 Read · Bash · `SubagentHandback` 은 모두 `parent_tool_use_id` 로 Agent 호출을 가리킵니다. 앞에서 도는 하위 에이전트도 `task_started`(`local_agent`) · `task_progress` · `task_updated` · `task_notification` 을 받지만 `background_tasks_changed` 에는 서지 않습니다.
