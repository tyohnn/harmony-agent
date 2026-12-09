# OS Playground

에이전틱 OS 를 짧은 사이클로 시험하는 놀이터입니다. 클로드 코드의 세션 화면을 Claude Agent SDK 위에 따라 만드는 것부터
시작합니다. 단계와 규약은 [CLAUDE.md](CLAUDE.md), 시작한 이유는 [docs/decisions/](docs/decisions/) 에 있습니다.

```
npx -y npm@11.6.2 install
npm run dev
```

창은 <http://127.0.0.1:3800>, 콘솔은 <http://127.0.0.1:3830> 에 뜹니다.

앱마다 환경 변수 본보기가 있습니다. 로컬은 `.env.example` 을 `.env.development.local` 로 복사해 채우고, 배포에 걸 키는
`.env.vercel.production.example` 와 대조합니다. 값을 채운 파일은 커밋되지 않습니다.

```
cp apps/web/.env.example apps/web/.env.development.local
cp apps/console/.env.example apps/console/.env.development.local
scripts/db-docker.sh                          # 도커 Postgres(54422)를 띄우고 마이그레이션을 적용한다. 리눅스는 scripts/db-local.sh
```

키(`CLAUDE_API_KEY` 등)를 워크트리마다 복사하기 싫으면 저장소 밖 `~/.config/os-playground/.env` 에 한 번 둡니다. 셸의 값과 앱의
`.env*` 파일이 먼저이고 비어 있는 변수만 이 파일에서 채우며, 프로덕션 빌드는 읽지 않습니다. 다른 자리는 `OS_PLAYGROUND_ENV_FILE` 로 가리킵니다.

```
npx turbo typecheck lint test
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e -w @os-playground/web
```
