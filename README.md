# OS Playground

에이전틱 OS 를 짧은 사이클로 시험하는 놀이터입니다. 클로드 코드의 세션 화면을 Claude Agent SDK 위에 따라 만드는 것부터
시작합니다. 단계와 규약은 [CLAUDE.md](CLAUDE.md), 시작한 이유는 [docs/decisions/](docs/decisions/) 에 있습니다.

```
npx -y npm@11.6.2 install
npm run dev
```

셸은 <http://127.0.0.1:3800> 에서 열립니다. Postgres 위에서 실행하려면 맥 · 윈도는 `scripts/db-docker.sh`,
리눅스는 `scripts/db-local.sh` 가 찍어 주는 `DATABASE_URL` 을 붙입니다.

키(`CLAUDE_API_KEY` 등)는 저장소 밖 `~/.config/os-playground/.env` 에 한 번 두면 어느 워크트리의 개발 서버도 읽습니다.
셸의 값과 앱의 `.env.local` 이 먼저이고, 프로덕션 빌드는 이 파일을 읽지 않습니다. 다른 위치는 `OS_PLAYGROUND_ENV_FILE` 로 가리킵니다.

```
npx turbo typecheck lint test
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e -w @os-playground/shell
```
