# @os-playground/shared

도메인이 아닌 공용 모듈을 둡니다. 도메인 코드는 그 도메인 패키지에 두고, 여기에 새 모듈을 계속 더하지 않습니다.

| 모듈 | 쓰는 곳 |
|---|---|
| `utils/formatters` · `utils/dateFormatting` | `packages/blocks` 의 표 셀 표기 |

## 저장소 검사 스크립트

`scripts/` 의 셋은 `turbo test` 가 함께 실행합니다.

| 스크립트 | 무엇을 막나 |
|---|---|
| `check-dependencies.mjs` | 선언하지 않은 `@os-playground/*` import · 층을 거스르는 의존 · 도메인의 effect 밖 런타임 의존 |
| `check-size.mjs` | 줄 수가 한도를 넘는 새 파일, 예외 목록보다 늘어난 파일(`size-baseline.json`) |
| `check-claude-md.mjs` | 루트 `CLAUDE.md` 의 줄 수 한도, 폴더 `CLAUDE.md` 가 예외 목록보다 늘어난 것(`claude-md-budget.json`) |
