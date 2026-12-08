Harmony 는 세 제품으로 이루어집니다. 사람과 에이전트가 함께 일하는 **Harmony OS**, 에이전트가 쓰는 공유 드라이브 **Higgs**, 에이전트가 만든 앱을 고객마다 따로 배포하는 **Orbital** 입니다. 이 문서는 세 제품을 처음 만지는 개발자가 개념부터 쓰는 법까지 한 길로 읽도록 짰습니다.

```cards
Harmony OS | 프로젝트 · 보드 · 세션 · 고용한 에이전트가 사는 에이전틱 OS | /docs/concepts
Higgs | 턴 하나를 commit 하나로 남기는 에이전트의 드라이브 | /docs/higgs
Orbital | 고객마다의 서버와 Postgres 로 앱을 세우는 배포 레이어 | /docs/orbital
빠른 시작 | 저장소 셋을 로컬에서 띄우고 첫 테스트를 돌리는 법 | /docs/quickstart
```

## 한 문단으로 보는 Harmony

사람이 프로젝트를 열면 **하모니**가 코디네이터를 맡습니다. 사람이 고용한 에이전트는 프로젝트의 **보드**에서 작업을 담당하고, 작업마다 열리는 **작업 스레드**에서 일합니다. 에이전트가 고친 파일은 **Higgs** 드라이브에 턴마다 commit 하나로 남습니다. 에이전트가 만든 앱을 고객에게 내놓을 때는 **Orbital** 이 고객마다의 서버와 DB 를 세웁니다.

## 세 제품은 서로를 모릅니다

세 저장소 모두 Harmony 의 제품이지만 서로의 코드 · 표 · 용어를 가져오지 않습니다. 누가 무엇을 할 수 있는지는 **host** 가 정해 토큰으로 넘기고, Higgs 와 Orbital 은 요청이 토큰의 범위 안인지만 봅니다.

| 제품 | 저장소 | 고객 | 스택 |
|---|---|---|---|
| Harmony OS | `tyohnn/harmony-agent` | 조직의 사람 | TypeScript · Next 16 · React 19 · Effect · Postgres |
| Higgs | `tyohnn/higgs` | host(Harmony OS 는 그 하나) | Rust · TypeScript/Python SDK · Lean |
| Orbital | `tyohnn/orbital` | 팩토리(앱을 만들어 파는 개발사) | Rust · TypeScript SDK · 대시보드 |

> [!NOTE]
> Harmony OS 는 2026-11-26 부터 Higgs 의 엔진만 WASM 으로 묶어 `packages/higgs` 에서 부릅니다. 토큰 · 서비스 키 · 웹훅은 가져오지 않았습니다. 자세한 내용은 [Harmony 안의 Higgs](/docs/higgs-in-harmony) 에 있습니다.

## 이 문서를 읽는 법

- **처음이라면** [빠른 시작](/docs/quickstart) → [아키텍처](/docs/architecture) → [개념 지도](/docs/concepts) 순서로 읽습니다.
- **기능을 고치려면** 그 기능의 개념 페이지를 읽고 [개발 과정](/docs/contributing) 과 [컨텍스트 구조](/docs/context) 를 봅니다.
- **말이 헷갈리면** [용어집](/docs/glossary) 에서 찾습니다. 같은 말이 제품마다 다른 뜻일 수 있습니다(「세션」 · 「토큰」 · 「작업」).
- 어디서든 `⌘K` 로 검색합니다.

> [!IMPORTANT]
> 이 문서는 세 저장소의 `main` 을 2026-12-07 에 읽고 정리했습니다. 규칙의 정본은 각 저장소의 **테스트 이름**이고, 지금 되는 것은 `docs/지도.md`, 까닭은 `docs/decisions/` 가 답합니다. 이 문서와 어긋나면 그쪽을 따릅니다.
