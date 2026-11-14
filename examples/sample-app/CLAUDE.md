# sample-app

본보기 앱 「할 일 카드」입니다. 포트는 3820 입니다.

- MCP 서버(SDK 2.x)는 MCP 2026-07-28 과 옛 버전을 함께 받습니다. 화면 하나(`widget.html`)가 MCP Apps 와 ChatGPT 확장(`window.openai`) 둘 다로 섭니다.
- 받은 웹훅을 세고(`api.mjs`), 카드의 이벤트를 MCP Events 로 냅니다(`events.mjs`).
- OAuth 로 지켜지는 같은 서버(`/secure/mcp`), 도구마다 인증을 적는 섞인 인증의 서버(`/mixed/mcp`), 시험용 인가 서버(`oauth.mjs`)를 둡니다.
- 에이전트 계정의 등록과 권한 화면은 `/secure/agents` 입니다(`agents.mjs`).
