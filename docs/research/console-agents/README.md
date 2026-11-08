# Claude Console 의 Agents 화면

2026-11-08 에 Claude Console(platform.claude.com)의 Agents 영역을 화면마다 열어 보고 적은 기록이다. 우리 창의 에이전트 화면(`apps/shell` 의 `/agents/**`)을 이 모양으로 옮길 때 기준으로 쓴다.

- **1부(3 ~ 11절).** 워크스페이스 「Default」가 비어 있는 상태에서 메뉴 여덟(Overview · Create · Agents · Sessions · Deployments · Environments · Memory · Credential vaults)과 그 만들기 폼 · 다이얼로그 · 메뉴 · 팝오버 · 툴팁 · 검증 오류 · 나가기 확인을 열었다. 창 폭은 1126 과 1423 이다.
- **2부(14 ~ 20절).** 사람의 허락을 받아 예시를 만들고(환경 · 에이전트 v2 · 메모리 저장소와 메모리 하나 · 금고 · 수동 배포, 배포의 Run now 로 세션 하나) 목록의 줄 · 상세 · 탭 · Quickview · 버전 · 저장 띠 · 토스트 · 세션 트레이스 · 보관 확인과 보관된 모습을 찍었다. 창 폭은 1383 이다. 다 찍은 뒤 예시 여섯을 모두 보관했다. 세션 비용은 $0.00 으로 보였다.
- **누르지 않은 것.** Use this template · Generate · Guided edit 의 보내기 · Ask Claude · Connect(OAuth) · 자격 증명 추가(키 값을 넣는 걸음) · Delete 는 누르지 않았다.
- 원본을 이 문서에서는 「Claude Console」이라 부른다. 우리 쪽 대상은 `apps/shell` 이고 `apps/console`(개발자 콘솔)과는 관계없다.
- 글은 화면에 적힌 영어 그대로 옮겼다. 우리 화면에 옮길 때는 `ux-writing` 을 따라 우리말로 다시 쓴다.
- 사진은 `shots/` 에 있다. 파일 이름의 앞 숫자는 아래 절의 차례다.

## 1. 셸

| 자리 | 모양 |
|---|---|
| 위 띠 | 왼쪽 로고 「Claude Console」 · 가운데 검색 「Search Console…」 + `⌘ K` 칩 · 오른쪽 Documentation(책 아이콘) · 종 · 잔액 칩(`$4.13`) |
| 왼쪽 레일 | 맨 위 `←` + 「Agents」(이 묶음의 이름, 누르면 모든 묶음으로) · 워크스페이스 고르기(보라 점 + 「Default」 ▾) · 메뉴 여덟 · 맨 아래 계정(아이콘 · 이름 · 조직 ▾) |
| 메뉴 상태 | 고른 메뉴는 채운 회색 알약, 호버는 옅은 회색(`122-sidebar-hover`) |
| ⌘K | 다이얼로그 「Search docs, pages, workspaces, agents」, 「Pages」 묶음(Dashboard ↵ · Messages › … · Agents › Overview / Create / Agents / Sessions / Deployments …), 아래 「Select ↑↓ · Open menu ⌘K」(`141-command-k`) |
| 계정 메뉴 | 이메일 · 조직(✓, 요금제) · Create individual organization · Use old navigation · Feedback · Get help · Language · Legal center › · Chat with Claude ↗ · Log out |
| 로딩 | 페이지를 처음 열면 본문은 빈 판이고, 워크스페이스 고르기 자리와 잔액 칩이 회색 막대다(`30-create-loading`, `50-agents-loading`). 목록의 뼈대 줄은 없다 |
| 넓은 창 | 1423 폭에서 목록은 꽉 차고, 만들기 폼은 가운데 약 720 폭으로 서며 양옆이 빈다(`99-wide-layout`) |

## 2. 공통 무늬

**목록 화면.** 제목(크게) · 회색 설명 한 줄 · 오른쪽 위 흰 주 단추(`+ Create …`). 그 아래 필터 줄: 검색칸(「Search by name or exact ID」)과 「라벨 값 ▾」 꼴 알약 고르기(라벨 회색, 값 흰색). 본문은 둥근 테두리 큰 판이고, 비면 가운데 선 아이콘 · 굵은 한 줄 · 회색 설명 · (있으면) 회색 단추.

| 필터 | 고를 것 |
|---|---|
| Created by | 열면 「Loading options」 스피너(`11-sessions-createdby-loading`) |
| Created | All time ✓ · Today · Last hour · Last day · Last 7 days · Last 30 days · Custom range |
| Agent · Deployment | 팝오버 검색 「Search agents by name or exact ID」 + 「No agents yet.」 |
| Status(Agents) | Active ✓ · All |
| Status(Deployments) | Active ✓ · Paused · All |
| Status(Sessions) | 체크박스 Running ☑ · Idle ☑ · Rescheduling ☑ · Terminated ☐. 이 묶음이 「Active」다 |

**만들기 폼(페이지).** 브레드크럼(`Agents / New agent`) · 제목 · 설명은 스크롤해도 위에 붙어 있고, 아래 `[Cancel] [Create …]` 띠도 붙어 있다. 구획마다 왼쪽에 제목 · 회색 설명 · `Learn more ↗`, 오른쪽에 칸이 선다. 접히는 구획은 `›` 와 함께 접힌 요약 값(None · Built-in tools · Configured · Blank agent)을 오른쪽에 보인다.

- 필수 칸을 비우고 만들면 칸 테두리가 빨갛고 아래에 ⓘ 「Name is required」 꼴 글이 선다(`20-session-dialog-errors`, `98-deployment-errors`, `118-environment-errors`).
- 바꾼 것이 있는데 떠나면(Cancel · 사이드바 · 주소 이동) 작은 확인 창 「Unsaved changes」 「If you leave this page, your changes will be lost.」 `[Stay]`(포커스) `[Leave]`(빨강)(`88-unsaved-changes`, `100-unsaved-from-sidebar`).
- 첫 칸(Name)은 들어오면 바로 포커스가 간다. 포커스된 칸은 파란 테두리다.
- 고르기 칸 위 오른쪽에 「Manage agents ↗」 「Manage environments ↗」 「Manage credential vaults ↗」 링크가 붙는다.

**다이얼로그.** 제목 · 설명 · 오른쪽 위 ✕ · 오른쪽 아래 흰 주 단추. 칸이 비면 주 단추가 꺼진 회색이거나(Create memory store) 눌렀을 때 검증 오류를 보인다(Create session).

**세그먼트.** 둘이나 셋을 고르는 칸은 회색 판 안의 알약이고 고른 칸이 밝다(Describe your agent | Template · Rendered | Raw · Manual | Schedule · Cloud | Self-hosted · Unrestricted | Limited · AM | PM). 아이콘이 붙기도 한다.

## 3. Overview `/agents-overview`

사진: `01-overview`, `02-overview-bottom`, `03-create-menu`.

- 제목 「Agents」 · 「Agents run your prompts, tools, and knowledge on Anthropic infrastructure.」 · 오른쪽 `[+ Create ▾]`.
- `Create ▾` 메뉴(아이콘 + 글): Agent · Session · Deployment · Environment · Memory store. Session 을 고르면 다이얼로그가 아니라 `/sessions` 로 간다.
- 지표 카드 셋: Sessions ⓘ `0` 「Last 30 days」 · Error rate ⓘ `—` 「No sessions in the last 30 days」 · Agents `0` 「With sessions in the last 30 days」.
- 빈 카드: 에이전트 아이콘 · 「Create your first agent」 · 「Describe what you want to build, or start from a template.」 · `[Get started]`(흰).
- 「Sessions over time」 카드: 「Sessions started each day in the last 30 days, by agent.」 비면 차트 아이콘 + 「Sessions per day will appear here once an agent runs.」
- 「Resources」 카드 셋(색 아이콘 칸 · 제목 · 한 줄 · `›`): Skills 「Package instructions, tools, and files.」 · Deployments 「Run agents on a schedule and track each…」 · Outcomes 「Define how sessions are graded and catch regressions.」

## 4. Create `/agent-quickstart`

사진: `30-create-loading` ~ `41-builder-key-tooltip`.

**첫 화면.** 가운데 「What do you want to build?」 · 「Describe your agent, or pick a template to start from.」 · 큰 입력칸(placeholder 「A support agent that answers questions from our docs and escalates to Slack when it's stuck…」) + 오른쪽 아래 주황 `↑` 보내기.

**템플릿 카드** 3열 × 4줄. 제목 · 두 줄 설명(넘치면 …) · 아래 줄 왼쪽 연결 앱 로고 칩(겹친 원), 오른쪽 꼬리표(점선 밑줄, 호버하면 툴팁).

| 템플릿 | 꼬리표 |
|---|---|
| Deep researcher | Outcome-optimizing |
| Structured extractor | |
| Field monitor | Notion · Recurring |
| Support agent | Notion · Slack |
| Incident commander | Linear · Sentry · Slack · GitHub |
| Contract tracker | Box · Asana |
| Sprint retro facilitator | Linear · Slack · docx · Recurring |
| Support-to-eng escalator | Intercom · Jira · Slack |
| Data analyst | (앱 하나) |
| Bug hunter · Stock watchlist scanner · Video explainer maker | Dynamic workflow |

- 툴팁 Outcome-optimizing: 「An outcome defines the end result and how to measure it. The agent checks and revises its work until it meets the outcome or reaches the iteration limit.」(`33-create-tooltip-outcome`).
- 카드에 키보드 포커스가 가면 파란 테두리(`34-create-card-focus`).
- 맨 아래 「Or start from a blank agent.」 링크.

**템플릿 다이얼로그**(`?template=deep-research`, `35` ~ `38`). 제목 · 설명 · ✕ / 「Outcome」 + 파란 꼬리표 / 결과 설명 / 아코디언 「› How the result is judged」(펼치면 점 목록) / 「Agent config」 코드 판(형식 고르기 `YAML ▾` = YAML ✓ · TypeScript · Python · cURL, 복사 단추 툴팁 「Copy code」) / `[Cancel] [Use this template]`.

**빈 에이전트 빌더**(`/agent-quickstart/new`, `39` ~ `41`).

- 왼쪽 위 `← Templates`. 가운데 빈 상태 「Describe your agent」 · 「Say what it should do. The config takes shape on the right, and you create it from here.」. 아래 입력 「Describe your agent…」 + 꺼진 `↑`.
- 오른쪽 기둥 카드 넷.
  - **Progress**: ① Create agent(파란 원) · ② Configure environment · ③ Start session · ④ Integrate(회색 원).
  - **Agent**: 로봇 아이콘 · Untitled agent · `Draft` 꼬리표 · `›`. 누르면 오른쪽이 「Agent config」 판으로 바뀐다(YAML ▾ · 복사 · ✕, 줄 번호 · 접기 ⌄, 키에 점선 밑줄, 호버하면 아래 띠에 형식 「mcp_servers array of objects」).
  - **Resources**: 빈 상태 「Track the environment, vault, and deployment as they're created.」
  - `[⤓ Export as code]`: 화면 없이 ZIP 을 내려받는다(`<이름>/agents/<이름>.md` · `README.md`).
- 빈 에이전트의 기본 설정:

```yaml
name: Untitled agent
description: A blank starting point with the core toolset.
model:
  id: claude-opus-5-5
  effort: low
system: You are a general-purpose agent that can research, write code, run commands, and use connected tools to complete the user's task end to end.
mcp_servers: []
tools:
  - type: agent_toolset_20260401
    default_config:
      permission_policy:
        type: auto
skills: []
```

## 5. Agents `/agents`

사진: `50-agents-loading`, `51-agents-empty`, `52-agents-status`.

- 제목 「Agents」 · 「Create and manage autonomous agents.」 · `[+ Create agent]`.
- 필터: 검색 · Created by · Created · Status.
- 빈 상태: 에이전트 아이콘 · 「No agents yet」 · `[Get started with agents]`.

## 6. Create agent `/agents/new`

사진: `60-agent-new` ~ `88-unsaved-changes`. 우리 정의 화면과 가장 가까운 폼이다.

**Starting point**(아코디언, 접으면 요약 「Blank agent」).

- 세그먼트 `Describe your agent | Template`.
- Describe: 여러 줄 입력(「Summarizes new GitHub PRs and posts a digest to Slack.」) + 오른쪽 아래 `[Generate]`(글이 없으면 꺼짐).
- Template: 카드 그리드 3열. 첫 카드 「Blank agent」 「Start from scratch with just the core toolset and a generic prompt.」가 골라져 있고 테두리가 밝다.

**Agent config** + 오른쪽 세그먼트 `Rendered | Raw`.

- **General** 「What this agent is and how it's prompted.」: Name · Model · Description (optional) · System prompt (optional, 크기 조절 손잡이).
- **Model 고르기**(`62` ~ `64`): 칸에 모델 이름 + 회색 「Low effort」. 메뉴는 모델 목록(고른 것 ✓, 은퇴 예정은 ⚠ 와 툴팁 「Retires Nov 30, 20…」) · 구분선 · 「Effort Low ›」(하위 메뉴 「How thoroughly Claude responds; lower effort saves tokens.」 Default · Low ✓ · Medium · High · Extra high · Max) · 「Speed」 Fast 「Quicker output at a higher price.」 토글.
  - 모델 목록: claude-haiku-5-5 · claude-sonnet-5-5 · claude-opus-5-5 · claude-fable-5-1 · claude-opus-5 · claude-sonnet-5 · claude-fable-5 · claude-opus-4-8 · claude-opus-4-7 · claude-sonnet-4-6 · claude-opus-4-6 · claude-opus-4-5-20251101 · claude-haiku-4-5-20251001 · claude-sonnet-4-5-20250929 ⚠.

**Tools (optional)** 「Built-in tools, MCP servers, and custom tools this agent can use. Learn more ↗」. 접힌 요약은 「Built-in tools」, MCP 를 붙이면 「Built-in tools and 1 MCP server」.

- **Built-in tools 카드**: 가방 아이콘 · 「Built-in tools」 · `agent_toolset_20260401`(mono) · ✕(Disable built-in tools).
- 「› Tool permissions `8`」 + 오른쪽 전체 정책 단추 `⚡ Auto ▾`. 메뉴: Auto(파랑 번개) · Always allow(초록 체크) · Always ask(노랑 손) · Always deny(빨강 x). 도구 하나라도 바꾸면 단추가 `··· Custom` 이 된다(`71`, `72`).
- 펼치면 도구마다 한 줄: 이름(mono) · 회색 설명 · 네 칸 아이콘 세그먼트 ⚡ ✓ ✋ ⊗(툴팁 Auto · Always allow · Always ask · Always deny, 고른 칸은 채운 회색).

| 도구 | 설명 | 더 있는 것 |
|---|---|---|
| bash | Execute bash commands | |
| read | Read files | |
| write | Write files | |
| edit | String replacement in files | |
| glob | File pattern matching | |
| grep | Text search with regex | |
| web_fetch | Fetch URL content | `›` 펼침: 도메인 제한 |
| web_search | Search the web | `›` 펼침: 도메인 제한 |

- **도메인 제한**(`73`, `74`): 세그먼트 `No restrictions | Allowed domains | Blocked domains`. 제한을 고르면 여러 줄 입력(「example.com, docs.example.com」) + 「No restriction applies until you add a domain. Separate several with commas or new lines.」
- **`+ Add MCP server`**(`75` ~ `77`): 팝오버 검색 「Search MCP servers or enter a URL」 + 카탈로그(로고 · 이름 · URL: Google Drive · Gmail · Google Calendar · Canva · Microsoft 365 · Notion …). 고르면 카드 `[로고 Notion https://mcp.notion.com/mcp ▾] [Connect] ✕` 와 「› Tool permissions `69`」 + `Auto ▾`. 펼치면 notion-search · notion-fetch · notion-create-pages … 가 안에서 스크롤된다.
- **`+ Add custom tool`**(`78`, `79`): 카드(렌치 아이콘 · `new_tool` · `custom` · ✕) / 「› Definition」 펼치면 Name · Description(「What the tool does, and when to call it」) · Input schema(JSON 편집기, 기본 `{"type":"object","properties":{}}`).

**Skills (optional)** 「Instructions and scripts this agent loads when it needs them. Learn more ↗」: `[+ Add skill]` → 팝오버 검색 「Search skills」 · xlsx · pptx · pdf · docx(파란 「Anthropic」 꼬리표) · 구분선 · 「+ Create skill ↗」(`80`).

**Multiagent (optional)** 「Subagents this agent can hand work to. Learn more ↗」(`81` ~ `85`). 체크박스 셋이고, 켜면 아래에 하위 칸이 선다. 접힌 요약은 켜면 「Configured」.

| 체크박스 | 설명 | 켜면 |
|---|---|---|
| Workflows | Plans the work itself, then runs it as a workflow of agents working in parallel. | ☑ Can define its own agents 「Agents it writes for one task. They aren't saved.」 · 「Saved agents it can use」 `[+ Add agent]`(검색 팝오버) |
| Subagents | Hands tasks to other agents, each in a thread of its own. | 위와 같음 |
| Advisor | A stronger model this agent consults mid-turn. | 모델 고르기(기본 claude-haiku-5-5) |

**Raw**(`87`): `YAML ▾` 코드 편집기(줄 번호) + 복사. 폼에서 바꾼 것이 바로 들어간다. 예를 들어 bash 를 Always ask 로, Notion 을 붙이면 이렇게 된다.

```yaml
mcp_servers:
  - name: notion
    type: url
    url: https://mcp.notion.com/mcp
tools:
  - type: agent_toolset_20260401
    default_config:
      permission_policy:
        type: auto
    configs:
      - name: bash
        enabled: true
        permission_policy:
          type: always_ask
  - type: mcp_toolset
    mcp_server_name: notion
    default_config:
      enabled: true
```

## 7. Sessions `/sessions`

사진: `10-sessions-empty` ~ `20-session-dialog-errors`.

- 제목 「Sessions」 · 「Trace and debug Claude Managed Agents sessions.」 · `[+ Create session]`.
- 필터: 검색 「Find session by ID」 · Created by · Created · Agent · Deployment · Status(기본 Active). 필터가 많아 두 줄로 접힌다.
- 빈 상태: 말풍선 아이콘 · 「No active sessions」 · 「New sessions will appear here. Archived and terminated sessions are hidden from this view.」 · `[Show all sessions]`.

**Create session 다이얼로그.** 「Set up an instance of your agent in its environment.」

| 칸 | 모양 |
|---|---|
| Title (optional) | 「Name this run」 |
| Agent | 「Manage agents ↗」 · 「Select an agent」 → 팝오버 검색 + 「No agents yet.」 + 「+ Create new agent」 |
| Environment | 「Manage environments ↗」 · 「Select an environment」 → 「No environments available. Create one first.」 |
| Credential vaults (optional) | 「Manage credential vaults ↗」 · `[+ Add vault]` → 검색 「Search vaults by name or exact ID」 |
| Budget (optional) | 「Stop the session once it reaches this cost, priced at public list rates. Leave empty for no limit. Agents may occasionally exceed the budget by at most one turn.」 · `$` 입력 |
| Resources | 「Mount files, GitHub repositories, or memory stores into the session.」 · `[Add resource ▾]` → GitHub repository · File · Memory store |

빈 채로 만들면 Agent · Environment 에 「Agent is required」 「Environment is required」.

## 8. Deployments `/deployments`

사진: `90-deployments-empty` ~ `98-deployment-errors`.

- 제목 「Deployments」 · 「A deployment binds an agent to credentials, an environment, and a schedule so it can run on its own.」 · `[+ Create deployment]`.
- 필터: 검색 · Created by · Agent · Status(Active · Paused · All).
- 빈 상태: 달력 격자 아이콘 · 「No deployments」 · 설명 · `[+ Create deployment]`(회색).

**Create deployment**(`/deployments/new`) 「Deploy an agent with a trigger, environment, and credentials.」

- **General** 「What this deployment runs and where.」: Name(「Nightly inbox triage」) · Agent · Environment · Initial message(「Summarize today's support tickets and post to #digest」, 도움말 「Sent to the agent at the start of every run.」) · Budget (optional).
- **Trigger** 「Start runs on demand or on a schedule.」: 세그먼트 `✋ Manual | 📅 Schedule`.
  - Manual: 「Trigger runs from this Console with the Run now button, or via the API with `POST /v1/deployments/:id/run`.」
  - Schedule: Frequency(Every minute · Every hour · Daily · Weekdays ✓ · Weekly · Custom cron) · Timezone(`(GMT+09:00) Asia/Seoul`) · At(`9:00` + `AM | PM`) · cron 미리보기 `0 9 * * 1-5` + 「Edit cron」 · 「Next 5 runs ⓘ」(시계 아이콘 목록 다섯).
  - Weekly 를 고르면 「On」(Monday ▾) 칸이 생긴다(`97`).
  - Edit cron 을 누르면 Frequency 가 Custom cron 이 되고 「Cron expression」 입력과 도움말 「minute hour day month weekday — * any, */5 every 5th, 1-5 range」가 선다(`96`).
  - ⓘ 툴팁은 실행 시각의 오차를 알린다. 분 단위 일정은 수 초, 시간 단위 이상은 약 9분까지 늦을 수 있고 「Times shown are targets, not exact start times.」(`95`, 앞부분은 잘려 보였다).
- **Resources** 「Credentials and resources available to each run.」: Credential vaults (optional) `[+ Add vault]` · Session resources (optional) 「Files, GitHub repositories, or memory stores mounted into each run's session.」 `[Add resource ▾]`.
- 빈 채로 만들면 Name · Agent · Environment · Initial message 가 필수다.

## 9. Environments `/environments`

사진: `110-environments-empty` ~ `118-environment-errors`.

- 제목 「Environments」 · 「Configuration template for containers, such as sessions or code execution.」 · `[+ Create environment]`.
- 필터: 검색 · Status.
- 빈 상태: 구름 아이콘 · 「No environments yet」 · 「Create your first environment to get started.」(단추 없음).

**Create environment**(`/environments/new`) 「A reusable container template for sessions.」

- **General** 「What this environment is, and where it runs. Learn more ↗」: Hosting `☁ Cloud | 🖥 Self-hosted` + 「Can't be changed after creation」 · Name(「E.g. data-analysis」) · Description (optional)(「What sessions in this environment are for」).
- **Networking (optional)** 「What the container can reach over the network.」: `🌐 Unrestricted | 🔒 Limited`(기본 Limited).
  - Limited: 「Outbound traffic is blocked except for what's allowed below.」 · ☐ Allow package managers 「Reach PyPI, npm, and the other package registries.」 · ☐ Allow MCP servers 「Reach the MCP servers configured on the agent.」 · Allowed hosts `0/16`(여러 줄 mono, `api.example.com` / `*.internal.example.com`) · 「Hostnames or IPv4 addresses, one per line. *.example.com covers subdomains.」
  - Unrestricted: 「Sessions can reach any host on the internet.」
- **Packages (optional)** 「Installed into the container before sessions start.」: 「No packages beyond the standard image ↗.」 + 알약 단추 `+ Python pip` `+ Node.js npm` `+ System apt` `+ Rust cargo` `+ Ruby gem` `+ Go go`(둘째 낱말은 회색). 고르면 그 관리자 줄(로고 · Python packages · PyPI · `+ Add`)이 서고, Add 는 팝오버 입력 「pandas==2.2.0」 + 「Type or paste package names, then press Enter.」를 연다.
- **Metadata (optional)** 「Key-value pairs for your own bookkeeping, not shown to the agent.」: `[+ Add metadata]` → `Key | Value | 🗑` 줄.
- Self-hosted 를 고르면 Networking 과 Packages 가 사라지고 Metadata 만 남는다(`112`, `113`).
- 빈 채로 만들면 「Name is required.」, 빈 메타데이터 줄은 「Metadata key is required.」

## 10. Memory `/memory-stores`

사진: `120-memory-empty`, `121-memory-dialog`.

- 제목 「Memory stores」 · 「Browse and manage persistent memory for your agents.」 · `[+ Create memory store]`.
- 필터: 검색 · Created · Status.
- 빈 상태: 책 아이콘 · 「No memory stores yet」 · 「Memory stores give agents persistent, cross-session memory.」
- **Create memory store 다이얼로그**(페이지가 아니다): Name(「My memory store」) · Description (optional)(「What this store contains and how agents should use it」) · 도움말 「Name and description are rendered in the agent system prompt when this store is attached.」 · `[Create memory store]`(이름이 비면 꺼짐).

## 11. Credential vaults `/vaults`

사진: `130-vaults-empty`, `131-vault-dialog`.

- 제목 「Credential vaults」 · 「Manage credential vaults that provide your agents with access to MCP servers and other tools.」 · `[+ Create vault]`.
- 필터: 검색 · Created by · Status.
- 빈 상태: 자물쇠 아이콘 · 「No vaults yet」 · 「Create your first vault to get started.」
- **Create vault 다이얼로그**: 주황 경고 띠 「Vaults are shared across this workspace. Credentials added to this vault will be usable by anyone with API key access. Learn more about vaults.」 · Name(「Production vault」) + 「255 characters or fewer.」 · `[Continue]`. 다음 걸음이 있는 흐름이고 누르지 않았다.

## 12. 우리 창과 견주기

우리 창(`apps/shell`)의 에이전트 묶음은 이미 Managed Agents 의 모양을 따른다(`docs/decisions/2026-11-04-DB-는-Managed-Agents-모양을-따른다.md`). 아래 표의 「우리」 칸은 라우트가 있는지만 본 것이고, 화면 안의 칸 하나하나는 아직 견주지 않았다.

| 콘솔 | 우리 라우트 | 메모 |
|---|---|---|
| Overview | `/agents/overview` | 지표 카드 · 빈 카드 · Sessions over time · Resources 카드 견주기 |
| Create(템플릿 · 빌더) | 없음 | 대화로 정의를 짓는 빌더와 Progress 넷은 새로 지어야 한다 |
| Agents | `/agents` | 필터 넷과 빈 상태 |
| Create agent | `/agents/new` · `/agents/[id]`(구성 탭) | 우리 구성 탭에 Rendered · Raw, 도구 권한 아이콘 넷이 이미 있다. Starting point · 모델 메뉴의 Effort · Fast · MCP 카탈로그 · custom tool · Multiagent 셋은 견주기 |
| Sessions · Create session | `/agents/sessions` · `/sessions` | 세션 만들기 다이얼로그(환경 · 금고 · 예산 · 리소스)는 없다 |
| Deployments · Create deployment | `/agents/deployments` · `/agents/[id]/deploy` | 우리는 정의 화면에서 배포를 연다. Trigger 의 Schedule(빈도 · 시간대 · Next 5 runs · Edit cron)을 견주기 |
| Environments | `/agents/environments` · `[id]` · `[id]/edit` · `new` | Hosting · Networking · Packages · Metadata 견주기 |
| Memory stores | 없음 | 우리 메모리는 드라이브 공간의 `memory/` 다. 메뉴를 둘지부터 정해야 한다 |
| Credential vaults | 없음 | 우리 금고는 환경의 「앱 자격 증명」 줄과 앱 연결이다. 메뉴를 둘지부터 정해야 한다 |

## 13. 아직 보지 못한 것

- 값이 있는 Overview 지표와 Sessions over time 차트. 세션을 돌린 직후에도 0 이었다(관찰 가능성의 「Updated approximately every 3 hours」와 같은 지연으로 보인다, 추측).
- 템플릿 「Use this template」 뒤의 걸음, 빌더 · Guided edit 에 말을 보냈을 때의 흐름, 도구를 부르는 세션의 트레이스(도구 호출 카드 · Threads · Resources 탭), 자격 증명이 든 금고의 줄, 일정 배포의 실행 기록.

# 2부. 예시가 있을 때

## 14. 목록 화면의 공통 무늬(줄이 있을 때)

- 표 머리 맨 왼쪽 ☐(전체 고르기), 첫 열은 mono ID(길면 가운데를 `…` 로 줄임, 호버하면 「id ⧉ Copy」 칩), 이름은 넘치면 `…`.
- 줄에 호버하면 옅은 배경과 함께 오른쪽 끝에 `[Quickview ◨]` 단추가 나오고, 늘 보이는 `···` 줄 메뉴가 있다(`206-environments-row-hover`).
- 줄을 고르면 머리 ☐ 도 켜지고, 아래 가운데에 떠 있는 띠 「1 selected ✕ │ 🗄 Archive │ 🗑 Delete」가 선다(`208-environments-selected`).
- **Quickview**(`209`, `210`, `234`, `249`, `290`): 오른쪽에서 겹쳐 나오는 판(주소에 `?environment=…` 꼴). 머리는 「종류 id」 · ↑ ↓(이전 · 다음 줄) · ✕, 그 아래 아이콘 + 이름 + (에이전트면 V2 꼬리표) · `[Open →]` · `···`. 본문은 키-값 줄과 구획(Description · Networking · Tools · Contents · Initial message …), 아래 오른쪽 세그먼트 `Rendered | API`. API 는 「↙ GET /v1/environments/env_…」 + Docs ↗ + 응답 JSON 그대로다.

| 목록 | 열 | 줄 메뉴 |
|---|---|---|
| Agents | ID · Name · Model(mono) · Created by(아바타 + 이름) · Created · Last updated | ▷ Start session · Archive agent(빨강) |
| Sessions | ID · Name · Status(꼬리표) · Agent(아이콘 칩) · Cost ⓘ · Tokens in / out(점선 밑줄) · Created by · Created | (보지 않음) |
| Deployments | ID · Name · Agent(칩 + `v2` 꼬리표) · Trigger · Created by · Created | (보지 않음) |
| Environments | ID · Name · Type(Cloud 꼬리표) · Scope(🏢 Organization) · Updated at · Archived at | Archive · Delete(빨강) |
| Memory stores | ID · Name · Created | Archive store · Delete store(빨강) |
| Credential vaults | ID · Name · Created by · Created | (상세의 ··· : Rename · Archive · Delete) |

## 15. 상세 화면의 공통 무늬

- 브레드크럼(`Agents / 이름`) · 종류 아이콘 + 제목(호버하면 「Rename」 툴팁, 눌러 바로 고친다) · 설명 · mono id(호버하면 Copy) · 「Last updated just now」 · 만든 사람 아바타(호버 카드: User · 이름 · Email · Role · Open →) · 오른쪽 위 주 단추와 `···`.
- 상세는 만들기 폼과 같은 칸을 그 자리에서 고치는 꼴이다. 고치면 아래 가운데에 떠 있는 띠 「Unsaved changes · Discard · [Save]」가 선다. 에이전트는 「Save new version」이다(`203`, `228`).
- 저장 · 만들기 · 보관이 끝나면 오른쪽 아래 토스트(ⓘ 글 · ✕): 「Saved new agent version.」 「Memory store created.」 「Memory created.」 「Run started.」 「Deployment archived.」 「Agent archived.」
- 스크롤하면 제목 · 설명 · id · 탭이 위에 붙는다(`227`).
- 보관하면 제목 옆에 「🗄 Archived」 꼬리표가 붙고 칸이 꺼지며, 주 단추(Start session · Run now · Add credential)가 사라진다(`302`, `304`, `308`).

## 16. 에이전트 상세 `/agents/agent_…`

사진: `220` ~ `236`.

- 오른쪽 위 `[▷ Start session]`(회색) · `···`(✳ Guided edit · + Create deployment · 구분선 · Archive).
- 탭(밑줄형, `?tab=`): **Configuration** · **Sessions** · **Deployments** · **Observability**.
- **Configuration**: 왼쪽 위 「Version: 2 Latest ▾」, 오른쪽 `Rendered | Raw`, 그 아래는 만들기 폼의 구획과 같다.
  - 버전 메뉴: 「v2 Latest ✓ Created Nov 8, 2026」 / 「v1 Created …」(`230`).
  - 지난 버전(`?version_id=1`): 「Version: 1 ▾」(Latest 없음), Rendered | Raw 가 없고 칸이 모두 꺼진 읽기 전용, 구획은 접지 않고 펼쳐 보인다. Tools 카드 오른쪽에 「⚡ Auto」 글, Skills 「No skills configured. Learn more ↗」, Multiagent 「No subagents configured. Learn more ↗」(`231`, `232`).
- **Sessions**: 필터 Created by · Created · Version · Deployment · Status(All) / 빈 상태 「No sessions yet」 「Run this agent to create a session.」
- **Deployments**: 빈 상태 「No deployments」 「Deploy this agent to run it on a schedule or manually.」 `[+ Create deployment]`.
- **Observability**: Range(Last 30 days ▾) · Group by(Version ▾) · 오른쪽 「Updated approximately every 3 hours」 / 지표 넷(Sessions · Error rate ⓘ · Total input tokens · Total output tokens) / 「Session activity」 차트(Version All ▾) / 분포 카드 넷(Turns · Active time · Input tokens · Output tokens, 각각 `p50 | p90 | p95` 세그먼트와 「per session」) / Tool usage · Stop reasons 카드.
- **Guided edit**(`/guided-edit`, `223`): 「← 이름」 / 가운데 「What would you like to change?」 「Ask for changes here, or edit the config on the right. Either saves as a new version.」 / 제안 카드 셋(Improve the system prompt · Find skills and tools · Refine the personality) / 아래 「Ask for a change…」 / 오른쪽 Agent 카드(이름 · v1 · ›) · Resources · Export as code.
- 에이전트가 생기면 Overview 설명이 「How your agents are doing across this workspace.」로 바뀌고, 빈 카드 자리에 「Agents」 표(Name · Sessions · Error rate · Last active)가, Sessions over time 오른쪽 위에 「View sessions」 링크가 선다(`236`).

## 17. 세션 트레이스 `/sessions/sesn_…`

사진: `237`, `238`, `280` ~ `288`. 우리 세션 화면과 가장 가까운 화면이다.

- **머리**: 브레드크럼(Sessions / mono id) · 오른쪽 `[Actions ▾]` `[✳ Ask Claude]` `···` / 제목(세션 이름, 눌러 Rename) + 상태 꼬리표(Idle) / 칩 줄: 🤖 에이전트 · 📅 배포 · ⏱ 1.5s · ◐ 6.2K/21 · 💳 $0.00 · 🕒 22 seconds ago. 칩마다 호버 카드가 있다: Duration 「1.5s wall-clock since created, 1.4s active (inference + tools)」, Tokens in / out(cache read · cache creation · uncached · output), 「List cost before any discounts」, Last activity.
- **Actions ▾**: ▢ Send interrupt · ⚑ Define outcome… · 💳 Edit budget(예산 없이 만든 세션이면 꺼짐) · 구분선 · Archive session(빨강, 확인 없이 바로 보관).
- **···**: 🌐 Translate Off › · ⧉ Copy all events · ⤓ Download all events · ⌨ Keyboard shortcuts · 📣 Feedback.
- **왼쪽 대화**: 「Find in transcript」 + 확대 · 축소 / 타임라인 막대(파란 구간, 호버하면 시각) / 메시지 카드(꼬리표 User 빨강 · 에이전트 이름 파랑 + 시각 + 본문). 카드를 고르면 파란 테두리와 오른쪽 위 「↑ 6.2K ↓ 21」 칩이 서고 검사판이 그 이벤트로 간다 / 아래 입력 「Send a message to the agent ↵」.
- **오른쪽 검사판**(✕ 로 닫는다, `?inspector=`): 탭 Session · Events · Tools · Resources · Threads(비면 흐림).
  - Session: ID · Status · Created · Updated · Agent · Environment · Vaults · Deployment(점선 밑줄 = 호버 카드) / Cost + 누적 비용 선 차트 / Usage(Session total): Input tokens · Output tokens · Cache read · Cache write · Active time.
  - Events: 「All events ▾」 · `[Copy]` `[Download]` / 표 Event · Preview · Time. 이벤트 이름은 앞부분 색(session · user · agent · span), 모델 요청 하나(span.model_request_start · agent.message · span.model_request_end)는 테두리로 묶는다. 고르면 아래 판 「Event span.model_request_end sevt_… ✕」 + 시각 + JSON.

    | 이벤트 | Preview |
    |---|---|
    | session.status_running | |
    | session.thread_status_running | 에이전트 이름 |
    | user.message | 보낸 글 |
    | span.model_request_start | |
    | agent.message | 답 |
    | span.model_request_end | 1s · 4 in · 21 out · 6.2K cache… |
    | session.thread_status_idle | 에이전트 이름… |
    | session.usage | $0.00 · 4 in · 21 out · 6.2K ca… |
    | session.status_idle | end_turn |
  - Tools: 「Filter tools」 / 표 Name(아이콘) · Permission(⚡ Auto) · Calls · Failed · p50 / 아래 Overview 「8 tools, 0 used, 0 calls」.
- **Create session 다이얼로그**(에이전트 · 환경이 하나씩 있을 때): 둘이 미리 골라져 있다. 고르기 줄은 이름 + 회색 「3 minutes ago」 · 고른 줄 ✓ · 아래 「+ Create new agent」(`237`, `238`).

## 18. 배포 상세 `/deployments/depl_…`

사진: `270` ~ `277`, `289`, `290`, `301`, `302`.

- 만들 때 Agent 를 고르면 오른쪽에 「Version v2 Latest ▾」 칸이 생기고 도움말 「Runs use this version until you change it.」 / 환경 고르기 줄은 이름 · 「19 minutes ago」 · Cloud · 🏢 Organization 꼬리표.
- 머리: 제목 · mono id · 「Created Nov 8, 2026」 · `[▷ Run now]`(회색) · `···`(Archive 빨강). 탭 **Configuration** · **Runs**.
- **Runs**: 「Find run by ID」 · Trigger All · Result All / 열 ID · Started at (GMT+9) · Trigger · Status · Agent version · Session · Session status / 빈 상태 「No runs yet」 「Runs appear here each time this deployment's schedule triggers or a manual run is started.」
  - Run now 를 누르면 토스트 「Run started.」와 줄: `drun_…` · 4:20:30 PM just now · ✋ Manual · `Success`(초록) · v2 · `sesn_…`(mono 칩) · `Running`(파랑) · 호버 Quickview.
- 보관 확인: 「Archive deployment?」 「Archived deployments stop firing scheduled runs. Run history is kept.」 보관된 상세는 칸이 아니라 읽기 요약(Agent 칩 + v2 · Environment 칩 · Initial message 판 · Budget None · Trigger ✋ Manual · 「No vaults configured.」 · 「No resources configured.」)이다.

## 19. 환경 · 메모리 저장소 · 금고 상세

**환경**(`200` ~ `210`, `305`): 제목 앞 구름 아이콘 · 꼬리표 Cloud · 🏢 Organization · mono id · 「Last updated just now」 · `···`(Archive 빨강). Hosting 은 글로만 보인다(☁ Cloud · Can't be changed after creation). 보관 확인 「Archive environment」 「Archived environments can no longer be used to create new sessions.」

**메모리 저장소**(`240` ~ `250`, `306`). 우리 메모리 화면(드라이브의 `memory/`)과 견줄 곳이다.

- 머리: 데이터베이스 아이콘 + 이름(Rename) · 설명 · mono id · 「Created just now」 · `[+ Add memory]`(흰).
- 본문은 두 칸 판. 왼쪽 「Contents」 나무(비면 「Empty」, 머리 오른쪽 모두 펼치기 · 접기), 오른쪽은 고르기 전 빈 상태 「Select a memory」 「Choose a file from the tree to view its contents.」
- **Add memory 다이얼로그**: Path(「/」로 시작, 「Folders are derived from the slashes in your path.」) · Content(큰 여러 줄) · `[Add memory]`(비면 꺼짐).
- 메모리를 고르면(`?memory=`): 머리 📄 `/campaigns/autumn.md` · `[✎ Edit]` · `···`(⤓ Download · Delete 빨강) / 메타 줄 ID(`mem_…`) · Size 80B · Updated · Updated by / `Rendered | Raw` / 마크다운 렌더 본문. 나무는 📁 campaigns ⌄ › 📄 autumn.md 80B.
- **Edit**: 머리 단추가 「✕ Cancel」 「✓ Save ⌘↵」로 바뀌고 본문이 마크다운 원문 편집기가 된다. 아래에 크기 「0.1kB / 100kB」.
- Quickview: Created · Updated / Description / Contents 1(📁 campaigns/) / Metadata None.
- 보관 확인 「Archive "campline-marketing"」 「Archived memory stores are hidden from the default view and can't be written to or used by new sessions. This can't be undone.」

**금고**(`260` ~ `267`, `307`, `308`).

- Create vault 에서 Continue 를 누르면 목록에 줄이 바로 서고 두 번째 다이얼로그 「Add a credential」 「<이름> is ready. Add its first credential so agents can use it.」가 뜬다. 칸: Name (optional)(「Example credential」) · Type · MCP server · `[Skip for now]` `[Connect]`.
- Type: MCP OAuth ✓ 「For MCP servers that support OAuth.」 · Bearer token 「For MCP servers that accept a long-lived API key or personal access token.」 · Environment variable 「For CLIs, SDKs, or direct API calls. The agent never sees the value.」
- MCP server 고르기: 「Search Anthropic's MCP registry or enter a custom URL」 + 카탈로그(로고 · 이름 · URL).
- 상세: 🔑 아이콘 + 이름 · mono id · Created · Updated · `[+ Add credential]` · `···`(✎ Rename · Archive · Delete) / 「Find credential by ID」 · Status / 표 ID · Name · Auth · Last used · Updated / 빈 상태 「No credentials yet」 「Add a credential to give agents access through this vault.」
- Add credential(「Add a credential to this vault for agents to use.」): MCP OAuth 는 Name · Type · MCP server · `[Connect]`, Bearer token 은 같은 칸 + `[Add credential]`, Environment variable 은 Variable name(「MY_API_KEY」) | Value · Networking `Limited | Unrestricted` · Allowed hosts(「Separate hosts with commas or newlines.」) · Injection location ☑ Request headers ☐ Request body(「Limiting to request headers is recommended unless the service reads the secret from the request body.」) · 주황 경고(워크스페이스에 공유되어 API 키가 있는 누구나 세션에서 쓸 수 있다) · ☐ 「I acknowledge this credential is shared and that I am responsible for its storage and use.」 · `[Add credential]`. 값은 넣지 않았다.
- 보관 확인 「Archive vault」 「Are you sure you want to archive "<이름>"? Any active sessions using this vault will lose their credentials, and it can no longer be used to create new sessions.」

## 20. 보관 확인 창 모음

| 대상 | 확인 창 | 단추 |
|---|---|---|
| 세션 | 없음(바로 보관하고 목록으로) | |
| 배포 | Archive deployment? / Archived deployments stop firing scheduled runs. Run history is kept. | Cancel · Archive |
| 에이전트 | Archive agent / Are you sure you want to archive "…"? Archived agents can't be used to create new sessions. | Cancel · Archive agent |
| 환경 | Archive environment / Archived environments can no longer be used to create new sessions. | Cancel · Archive |
| 메모리 저장소 | Archive "…" / … can't be written to or used by new sessions. This can't be undone. | Cancel · Archive |
| 금고 | Archive vault / … Any active sessions using this vault will lose their credentials … | Cancel · Archive |

빨간 주 단추에 포커스 링이 먼저 가 있다.
