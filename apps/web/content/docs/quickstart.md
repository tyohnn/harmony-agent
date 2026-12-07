세 저장소는 따로 세웁니다. 도구의 버전은 저장소마다 `rust-toolchain.toml` · `.nvmrc` · `spec/lean/lean-toolchain` 이 정합니다.

## Harmony OS

```bash
npx -y npm@11.6.2 install
npm run dev
```

창이 `http://localhost:3800` 에 뜹니다. 커널은 녹화를 재생하므로 모델 키 없이 돕니다. 로컬 어댑터면 로그인 화면에 「김지수 님으로 들어가기」 같은 단추가 서고, 누르면 시드 조직으로 들어갑니다.

> [!TIP]
> 실물 모델로 돌리려면 키를 넣고 `KERNEL_MODE=real` 로 띄웁니다. 키는 `CLAUDE_API_KEY` → `ANTHROPIC_API_KEY` → `AI_GATEWAY_API_KEY` 차례로 읽습니다.

```bash
KERNEL_MODE=real npm run dev
```

### 테스트

```bash
npx turbo typecheck lint test
scripts/db-local.sh
DATABASE_URL=… npx turbo test
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e -w @os-playground/web
```

`scripts/db-local.sh` 는 로컬 Postgres 를 띄우고 `DATABASE_URL` 을 찍습니다. 그 값을 주면 DB 의 계약과 RLS 까지 잽니다. 맥 · 윈도는 `scripts/db-docker.sh` 를 씁니다.

## Higgs

```bash
npm install
cargo test --workspace
```

서버를 메모리 저장소로 띄우면 혼자 써 볼 수 있습니다. 비밀은 32바이트 이상, 서비스 키는 16글자 이상입니다.

```bash
HIGGS_SECRET=0123456789abcdef0123456789abcdef \
HIGGS_SERVICE_KEYS=org-1=host-key-aaaaaaaaaaaa \
cargo run -p higgs-server
```

다른 창에서 세션을 열고, 받은 토큰으로 CLI 를 씁니다.

```bash
curl -s http://127.0.0.1:8787/v1/sessions \
  -H 'Authorization: Bearer host-key-aaaaaaaaaaaa' \
  -H 'Content-Type: application/json' \
  -d '{"drive":"project-b","paths":["/"],"access":"read_write","author":{"actor":"agent:a","on_behalf_of":"person:kim"}}'

export HIGGS_URL=http://127.0.0.1:8787
export HIGGS_TOKEN=<받은 token>
higgs pull work
echo "안녕" > work/hello.md
higgs commit work -m "첫 파일"
```

## Orbital

```bash
npm install
cargo test --workspace
scripts/pg-local.sh
ORBITAL_PG=… cargo test --workspace
```

> [!WARNING]
> `ORBITAL_PG` 가 없으면 DB 테스트는 건너뛰었다고 찍고 통과합니다. 역할 · 권한 · 격리는 실제 PostgreSQL 이 지키는 규칙이라, PR 전에는 반드시 DB 를 띄우고 돌립니다.

## PR 전에

세 저장소 모두 같은 게이트를 씁니다.

```bash
npm run pr:check
```

fmt · clippy(또는 typecheck · lint) · test · 층 검사 · 지시문 검사 · SDK 타입 검사를 한 번에 돕니다. 자세한 흐름은 [개발 과정](/docs/contributing) 에 있습니다.
