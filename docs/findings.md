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
| MCP 서버의 「연결」(OAuth)과 자격 증명 보관소가 없다. 도구 수도 세지 않는다 | 7b(아래 「7b 로 미룬 것」) |
| 앱 화면의 iframe 은 창과 같은 문서 안의 `srcdoc` 하나(`sandbox="allow-scripts allow-forms"`)다. MCP Apps 명세의 이중 iframe(다른 출처의 샌드박스 프록시)과 `ui.domain` · ChatGPT 의 `widgetDomain`, iframe 의 `allow` 권한이 없다 | 7b |
| `window.openai.callTool` 의 답 모양이 OpenAI 문서에 없다. CallToolResult(`content` · `structuredContent` · `_meta`)에 글 블록을 이은 `result` 를 더해 돌려준다 | 추측. ChatGPT 에서 화면을 띄워 본 뒤 맞춘다 |
| 앱 화면을 둘러싼 창의 글(「여기로 돌리기」 · 「크게 보는 중이에요」 · 「작은 창」)과, 크게 보기가 대화 칸만 덮고 입력칸은 남는 자리는 추측이다 | Claude 앱의 화면 사진을 받은 뒤 |
| 대화 안의 화면과 크게 보기 · 작은 창 사이를 옮기면 iframe 이 다시 뜬다(저장한 상태로 다시 선다). 크게 보기와 작은 창 사이, 새 사건, 화면 상태 저장에는 다시 뜨지 않는다 | 실물이 옮길 때 다시 띄우는지 모른다 |
| 화면을 내릴 때 `ui/resource-teardown` 을 보내지만 답을 기다리지 않는다. React 가 요소를 지우는 일을 늦출 수 없다 | 7b |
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

| 미룬 것 | 지금 |
|---|---|
| 원격 MCP 서버의 OAuth 2.1(연결 · 토큰 갱신 · 자격 증명 보관소) | 매니페스트의 서버 주소로 인증 없이 붙는다 |
| 화면의 다른 출처. 이중 iframe 이나 다른 출처의 `allow-same-origin`, `ui.domain` · `widgetDomain`, iframe 의 `allow` 권한(카메라 · 클립보드 등) | 같은 문서 안의 `srcdoc` 하나다 |
| ChatGPT 의 파일 API(`fileParams` · `uploadFile` · `selectFiles` · `getFileDownloadUrl`) | 흉내에 없다. 화면은 있는지 보고 쓴다 |
| `requestModal` | 흉내에 없다 |
| `widgetState.modelContent` 를 모델에 보이기 | 화면 상태는 화면을 다시 띄울 때만 쓰고 모델에 가지 않는다 |
| 도구가 도는 동안의 글(`openai/toolInvocation/invoking` · `invoked`) | 쓰지 않는다. 앱의 도구 호출 줄은 다른 도구와 같은 모양이다 |
| 넣은 값이 흘러드는 동안의 알림(`ui/notifications/tool-input-partial`) | 도구 호출이 끝난 뒤 넣은 값을 한 번에 보낸다 |
| `resources/list` 와 리소스 틀(templates) | 도구가 가리킨 `ui://` 리소스만 읽는다 |
| `tools/list` 의 여러 쪽(`nextCursor`) | 첫 쪽만 읽는다 |
| 화면 틀 · 화면의 도구를 읽는 길의 고정된 8초 제한과 진행 알림 | 8초가 지나면 「앱에 닿지 않아요」로 끝난다 |
| 읽기 API 토큰의 비밀이 서버를 다시 띄우면 바뀐다 | `KERNEL_APP_SECRET` 이 없으면 프로세스마다 새로 만든다. 앞서 준 토큰은 듣지 않는다 |
| 나가는 웹훅의 서명과 재시도 | 서명 없이 한 번 보내고 3초 뒤 끊는다. 8단계가 들어오는 웹훅에 쓴 Standard Webhooks 를 그대로 쓰면 된다 |
| 8단계의 배포 사건(`onDeploymentEvent`, `deployment.*` · `deployment_run.*`)을 앱 웹훅으로 잇기 | 갈고리는 있고 아직 듣는 쪽이 없다. 매니페스트의 웹훅 종류에 배포 사건을 더해야 한다 |
| 화면이 부른 도구를 장부에 남기기 | 창의 API 가 앱 서버로 넘기기만 한다. 사건이 없어 읽기 API 와 웹훅에도 서지 않는다 |
| MCP 2026-07-28 의 상태 없는 프로토콜 | 클라이언트는 부를 때마다 붙고 끊는다. 본보기 앱은 요청마다 서버를 세운다 |
| `ui/resource-teardown` 의 답을 기다렸다가 내리기 | 보내고 바로 내린다 |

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

## 10c: 시스템 도구

시스템 도구를 커널 프로세스 안의 MCP 서버 `os` 로 붙이고(`packages/kernel/src/system-tools/`), 배포가 연 세션에서 실물로 한 번
돌렸습니다. 결정은 `docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 에 있습니다.

| 녹취 | 무엇을 보았나 | 고친 것 |
|---|---|---|
| `20261105-042952` 첫 말 하나(Haiku · 낮음 · 승인 요청, $0.0026) | 마케팅팀의 카피 배포가 연 세션이다. 모델이 `drive_list` 를 공간 없이 불러 공간의 번호를 알아내고(묻지 않음), 쓸 수 있다고 답한 프로젝트 공간에 `drive_write` 로 `brief.md` 판 1 을 썼다. 쓰기만 사람에게 물었다. 같은 차례에 자기 메모리의 `MEMORY.md` 를 Bash 로 먼저 열어 보았다(없어서 실패) | 없음. 공간 번호를 모델이 알 길이 필요해서 `drive_list` 를 공간 없이 부르면 읽을 수 있는 공간을 돌려주게 미리 만들었다 |

### 채널 도구로 미룬 것

| 미룬 것 | 지금 |
|---|---|
| `channel.read` · `channel.search` · `thread.open` · `summary.update` · `inbox.report` | 장부(`registry.ts`)와 서버는 그대로 두고 묶음 파일 하나와 `SYSTEM_TOOLS` 한 줄로 더한다. 코디네이터만 쓰는 도구의 문(`access: "coordinator"`)은 서 있고, 어느 채널의 코디네이터인지는 처리기가 채널마다 다시 판정한다 |
| `summary.update` 의 크기 상한과 거절 | 드라이브 API 는 1MB 만 본다. 요약의 상한(2천 토큰쯤)은 그 도구가 따로 지킨다 |
| 파일을 지우는 도구 | `drive.write` 는 지우지 않는다. 지우는 도구를 두면 되돌릴 수 없는 일(`destructive`)인지 다시 정한다 |
| 정의의 도구 정책으로 `os` 도구를 끄거나 늘 묻기 | 콘솔의 도구 권한 줄에 서지 않는다. 정의에 `mcp__os__…` 이름을 적으면 `disallowedTools` 와 늘 묻기(PreToolUse 훅)가 걸릴 것이다(추측). 읽기 도구는 `allowedTools` 에 있어 `canUseTool` 을 거치지 않으므로 늘 묻기가 이기는지 실물로 봐야 한다 |
| 앱 번호 `os` 를 막기 | 앱이나 정의가 `os` 라는 서버를 적으면 시스템 도구가 덮어 이긴다. 매니페스트에서 그 번호를 거절하지는 않는다 |

## 더 받아야 할 화면 사진

- 권한 방식 메뉴(「자동」을 눌렀을 때)
- 「+」 의 커넥터 하위 메뉴, 「/」 를 적었을 때의 슬래시 명령 목록
- 공유 창, 「항상 허용」이 서는 승인 카드
- 접힌 도구 호출을 펼친 모습(종류별 요약의 규칙)
- 계획 곁칸이 비어 있을 때, 백그라운드 작업이 도는 중일 때(「실행 중」 묶음의 모양)
- Claude 앱에서 MCP 앱의 화면이 대화 안에 선 모습, 크게 보기 · 작은 창의 틀과 단추
- Console 의 배포 상세(상태 · 다음 실행 · 실행 기록의 모양). 지금 배포 카드의 배지 · 「일시 중지」 · 「실행 기록」의 글은 추측이다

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
