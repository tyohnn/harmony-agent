---
paths:
  - "**/invariants.ts"
  - "packages/shared/src/invariants/**"
  - "packages/shared/scripts/check-invariants.mjs"
  - "docs/decisions/**"
---

# 약어와 불변식

불변식 카탈로그와 결정 문서를 고칠 때 읽힙니다. 약어는 **코드에 이름이 없는 것에만** 붙입니다.

| 약어 | 무엇 | 정본 |
|---|---|---|
| `INV-<도메인>-01` | 도메인 패키지 하나의 불변식 | `packages/<도메인>/src/invariants.ts` |
| `REQ-01` | 도메인이 없는 저장소 규약 | `packages/shared/src/invariants/requirements.ts` |

- 불변식은 `INV-<도메인>-<두 자리>` 이고 그 도메인 패키지의 `src/invariants.ts` 가 갖습니다. 결정은 `docs/decisions/` 의 파일
  이름이 곧 인용입니다.
- 도메인 패키지가 카탈로그를 처음 가지면 `packages/shared/scripts/check-invariants.mjs` 의 `CATALOGS` 에 줄을 더합니다.
- 인용은 정식 id 하나로 적습니다. `npm run check:invariants -w @os-playground/shared` 가 카탈로그를 함께 대조하고, 없는 id 를
  인용하거나 `enforced` 인데 지키는 **테스트 파일**이 없으면 실패합니다.
