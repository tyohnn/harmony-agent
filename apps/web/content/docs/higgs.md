**Higgs** 는 에이전트가 쓰는 공유 드라이브입니다. sandbox 에 폴더로 mount 되고, 읽기는 필요한 만큼만 받아 오며, 쓰기는 turn 이 끝날 때 commit 하나로 남습니다. Harmony 의 제품 가운데 하나이지만 독립 서비스이고, Harmony OS 는 여러 host 가운데 하나로 API 와 SDK 로 붙습니다.

```cards
commit 과 합치기 | 턴 하나가 commit 하나로 남는 차례 | /docs/higgs-commits
제안과 드라이브 규칙 | 보호 경로를 건드린 변경을 검토하는 법 | /docs/higgs-proposals
Harmony 안의 Higgs | 엔진을 WASM 으로 묶어 쓰는 법 | /docs/higgs-in-harmony
빠른 시작 | 로컬 서버를 띄워 혼자 써 보기 | /docs/quickstart
```

## 왜 만들었나

예전 드라이브는 파일마다 따로 올려서 턴 하나가 여러 파일을 고쳐도 함께 들어가지 않았고, 두 에이전트가 같은 표의 다른 칸을 고쳐도 사본이 생겼습니다. Higgs 는 턴 하나를 commit 하나로 남기고, 그사이 바뀐 파일을 형식대로 합칩니다.

## 부르는 이는 둘입니다

| 부르는 이 | 쥐는 것 | 할 수 있는 것 |
|---|---|---|
| host 서버 | 서비스 키. 조직마다 하나 | 세션 열기(토큰 내기), 변경 요청 승인 · 거절, 드라이브 규칙 |
| 에이전트 · sandbox | 세션 토큰. turn 하나 동안만 삽니다 | tree 읽기, 조각 읽기 · 올리기, commit, 이력, 검색 |

> [!WARNING]
> 서비스 키가 있으면 그 조직의 어느 드라이브든 어떤 범위로든 토큰을 만들 수 있습니다. sandbox 에는 **토큰만** 넘깁니다.

## 토큰의 범위

host 가 정해 토큰에 담고, Higgs 는 요청이 그 안인지만 봅니다(`judge`).

| 칸 | 뜻 |
|---|---|
| `drive` | 닿는 드라이브 하나 |
| `base` | 고정한 commit 하나 |
| `paths` | 닿는 폴더들. 비어 있으면 아무것도 닿지 않습니다 |
| `access` | `read` 또는 `read_write` |

토큰의 기본 수명은 1시간이고 12시간을 넘지 못합니다. 범위 밖 조각은 해시를 알아도 받지 못합니다.

## 한 turn 의 흐름

```text
 host 서버                      Higgs 서버                 sandbox(에이전트)
  │ ① POST /v1/sessions            │                             │
  ├───────────────────────────────▶│ main 의 지금 commit 을       │
  │◀───────────────────────────────┤ base 로 고정, 토큰 서명      │
  │ ② HIGGS_URL · HIGGS_TOKEN 을 넘긴다 ─────────────────────────▶│
  │                                │◀── ③ higgs pull / mount ────┤
  │                                │◀── ④ higgs commit ──────────┤
  │                                ├── committed / conflicted ──▶│
  │ ⑤ (requested 이면) 변경 요청 승인 · 거절                       │
```

## 구조

| crate | 층 | 무엇 |
|---|---|---|
| `higgs-core` | 도메인 | 경로 · 범위 판정 · tree · commit · 합치기 |
| `higgs-formats` · `higgs-hwp` | 도메인 | CSV · JSONL · Markdown · HWP 의 합치기 |
| `higgs-store` | 어댑터 | 메모리 · Postgres 저장 |
| `higgs-fuse` | 어댑터 | sandbox 에 폴더로 mount |
| `higgs-server` · `higgs-cli` | 앱 | HTTP API 와 `higgs` 명령(`pull` · `mount` · `status` · `commit` · `mcp`) |

에이전트는 `higgs mcp` 로 MCP 서버를 띄워 `list` · `read` · `write` · `commit` 과 제안 도구를 쓸 수도 있습니다. 보안 규칙(토큰 범위 · 충돌 판정)은 Lean 모델과 증명이 있고, 차분 테스트(`lean_diff`)가 Rust 와 견줍니다.
