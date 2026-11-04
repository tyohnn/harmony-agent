# agents

정의(에이전트와 버전) · 인스턴스 · 메모리의 도메인과 장부의 포트입니다. 모양은 Anthropic Managed Agents API 를 따릅니다
(`docs/decisions/2026-11-04-DB-는-Managed-Agents-모양을-따른다.md`). `effect` 밖의 런타임 의존을 넣지 않습니다.

| 파일 | 맡는 것 |
|---|---|
| `definition.ts` | 정의의 칸(Effect Schema)과 버전 규칙. 바뀐 것이 없는 고침 · 버전이 어긋난 고침을 가린다(`updateOutcome`) |
| `memory.ts` | 메모리 저장소 · 메모리 · 판의 모양, 경로와 크기의 규칙, 시스템 프롬프트에 붙이는 메모리의 자리(`memoryNote`) |
| `store.ts` | 장부의 포트. 세션 · 사건 · 프로젝트 · 정의 · 인스턴스 · 메모리의 연산마다 메서드 하나 |
| `memory-store.ts` | 메모리 장부. 계약의 기준이고, 갈고리(`LedgerHooks`)를 걸면 파일 장부가 된다 |
| `contract.ts` | 장부의 계약 테스트 한 벌(`@os-playground/agents/contract`). **테스트 이름이 장부의 규칙이다** |

- ⚠ 읽기는 모두 테넌트로 좁힌다. 다른 테넌트의 행은 없는 것으로 답한다.
- ⚠ 장부의 규칙을 바꾸면 `contract.ts` 의 테스트 이름부터 고치고, 메모리 · 파일 · Postgres 구현이 모두 지나게 한다.
