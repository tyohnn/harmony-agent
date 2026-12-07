## harmony-agent

| 명령 | 무엇 |
|---|---|
| `npx -y npm@11.6.2 install` | 의존 설치 |
| `npm run dev` | 창(3800). 커널은 녹화를 재생합니다 |
| `KERNEL_MODE=real npm run dev` | 실물 세션 |
| `npx turbo typecheck lint test` | 타입 · 린트 · 규칙과 시나리오 시험 |
| `scripts/db-local.sh` | 로컬 Postgres 를 띄우고 `DATABASE_URL` 을 찍습니다 |
| `DATABASE_URL=… npx turbo test` | 통합 층까지 |
| `npm run e2e -w @os-playground/web` | 창의 e2e(`PLAYWRIGHT_CHROMIUM_PATH` 를 함께) |
| `npm run record -- <이름>` | 실물 세션을 녹화합니다 |
| `npm run build:engine -w @os-playground/higgs` | Higgs 엔진(WASM)을 다시 짓습니다 |
| `npm run pr:check` | PR 전의 게이트 |
| `npm run test:scripts` | 저장소 검사 스크립트의 시험 |

## higgs

| 명령 | 무엇 |
|---|---|
| `cargo test --workspace` | 모든 crate 의 시험 |
| `scripts/db-local.sh` | 로컬 Postgres. `HIGGS_DATABASE_URL` 을 주면 Postgres 시험까지 |
| `cargo run -p higgs-server` | 서버(`HIGGS_SECRET` · `HIGGS_SERVICE_KEYS`) |
| `higgs pull` · `mount` · `status` · `commit` | 드라이브를 끌어오고, 붙이고, 보고, 남깁니다 |
| `higgs mcp` | MCP 서버 |
| `cd spec/lean && lake build` | Lean 모델과 증명 |
| `npm run pr:check` | fmt · clippy · test · 층 검사 · 지시문 검사 · SDK 타입 검사 |

## orbital

| 명령 | 무엇 |
|---|---|
| `cargo test --workspace` | DB 없이 도는 시험 |
| `scripts/pg-local.sh` | 로컬 PostgreSQL 을 띄우고 `ORBITAL_PG` 를 찍습니다 |
| `ORBITAL_PG=… cargo test --workspace` | 실제 DB 에 역할을 세우는 시험까지 |
| `ORBITAL_PG=… npm run test:sdk` | SDK 와 CLI 를 실제 관리 서버에 붙여 한 바퀴 |
| `orbital check` · `plan` · `diff` | 선언 파일과 권한 표의 검사 · 계획 · 차이 |
| `scripts/drill-local.sh` | 복구 훈련 |
| `node scripts/new-factory.mjs` | 팩토리의 시작 템플릿 복사 |
| `npm run pr:check` | PR 전의 게이트 |
