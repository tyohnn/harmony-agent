---
paths:
  - "**/invariants.ts"
  - "packages/shared/src/invariants/**"
  - "packages/shared/scripts/check-invariants.mjs"
  - "docs/decisions/**"
---

# 약어와 불변식

불변식 카탈로그와 결정 문서를 고칠 때 읽힙니다.

약어는 **코드에 이름이 없는 것에만** 붙입니다. 정본은 `docs/decisions/2026-09-14-약어-규약.md` 입니다.

| 약어 | 무엇 | 정본 |
|---|---|---|
| `INV-ACCESS-01` | 접근 축의 불변식 | `packages/access/src/invariants.ts` |
| `INV-NOTE-01` | 예시 도메인의 불변식 | `packages/notes/src/invariants.ts` |
| `INV-AGENT-01` | agent 도메인의 불변식 | `packages/agents/src/invariants.ts` |
| `INV-DISPATCH-01` | 발송 봉투의 불변식 | `packages/dispatch/src/invariants.ts` |
| `REQ-01` | 도메인이 없는 저장소 규약 | `packages/shared/src/invariants/requirements.ts` |

- 불변식은 `INV-<도메인>-<두 자리>` 이고 그 도메인 패키지의 `src/invariants.ts` 가 갖습니다. 결정은 `docs/decisions/` 의 파일
  이름이 곧 인용입니다.
- 도메인이 늘면 그 패키지가 자기 카탈로그를 갖고 `packages/shared/scripts/check-invariants.mjs` 의 목록과 위 표에 줄을 더합니다.
- 인용은 정식 id 하나로 적습니다. `npm run check:invariants -w @os-playground/shared` 가 카탈로그를 함께 대조하고, 없는 id 를
  인용하거나 `enforced` 인데 지키는 **테스트 파일**이 없으면 실패합니다.
