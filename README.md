# OS Playground

에이전틱 OS 를 짧은 사이클로 시험하는 놀이터입니다. 클로드 코드의 세션 화면을 Claude Agent SDK 위에 따라 만드는 것부터
시작합니다. 단계와 규약은 [CLAUDE.md](CLAUDE.md), 시작한 까닭은 [docs/decisions/](docs/decisions/) 에 있습니다.

```
npx -y npm@11.6.2 install
npm run dev
```

창은 <http://127.0.0.1:3800> 에 뜹니다.

```
npx turbo typecheck lint test
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e -w @os-playground/shell
```
