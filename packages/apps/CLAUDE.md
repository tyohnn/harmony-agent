# apps

앱의 도메인입니다. 앱은 MCP 서버 하나와 우리가 주는 웹훅 · 읽기 API · MCP Events 구독으로 섭니다
(`docs/decisions/2026-11-05-앱은-MCP-서버와-웹훅과-읽기-API-로-선다.md`). 순수 규칙만 두고 `effect` 밖의 런타임 의존을 넣지 않습니다.
앱 서버를 부르고 서명을 확인하는 일은 커널이 합니다.

| 파일 | 맡는 것 |
|---|---|
| `manifest.ts` | 매니페스트의 칸과 읽기, 앱 번호의 규칙(`validAppId`), 동의받는 권한(`conversation.read` · `memory.read` · `agent.wake`) |
| `tools.ts` | 클로드 코드의 도구 이름(`mcp__<앱>__<도구>`)과 그 앱 |
| `webhooks.ts` | 장부의 사건을 번호와 종류만 실은 앱 웹훅으로 옮긴다 |
| `conversation.ts` | 읽기 API 가 돌려주는 범위. 앱의 권한이 정한다 |
| `widget.ts` · `bridge.ts` | 화면 틀 고르기(MCP Apps · ChatGPT), CSP, 화면과 호스트 사이 다리의 메시지 |
| `events.ts` | MCP Events 구독(8b): 구독의 모양(`AppSubscription`), `events/list` 읽기, 구독 · 끊기의 매개변수, 콜백이 받은 본문 읽기와 challenge, 사건을 깨우기로 옮기기(`appEventWake`) |

- ⚠ 구독의 모양은 여기서 정하고 장부의 포트(`@os-playground/agents` 의 `Store`)가 그 모양을 둔다. 의존은 `agents` → `apps` 한 방향이다.
- ⚠ 앱 이벤트의 data 는 말에 넣지 않는다. 깨운 세션의 말은 배포의 초기 메시지이고 data 는 파일로 붙는다
  (`docs/decisions/2026-11-05-앱이-배포를-깨우는-길은-MCP-Events-의-웹훅-하나다.md`).
