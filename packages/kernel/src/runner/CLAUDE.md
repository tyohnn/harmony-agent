# runner

실물 차례의 실행기입니다(실행 구조 C-1). 서버(`../real.ts`)가 조합한 차례 명세 하나를 받아 Agent SDK 의 `query()` 를 열고, 흐름과 콜백을
연결 하나의 말로 옮깁니다. 왜 이렇게 나눴는지는 `docs/decisions/2026-11-06-에이전트는-자리마다의-샌드박스-안에서-돌고-서버가-조합하고-지킨다.md` 의
「만들며 더 정한 것」에 있습니다.

| 파일 | 맡는 것 |
|---|---|
| `spec.ts` | 차례 명세(`TurnSpec`, Effect Schema). 작업 폴더 · 모델 입력(글과 base64 그림) · 모델 · 노력 · 권한 방식 · 세션 설정(울트라코드 · 정의의 명령 훅 · 자동 메모리) · 덧붙일 시스템 프롬프트 · 도구 허용과 끄기 · MCP(주소 · 머리) · 플러그인 · 스킬 필터 · 예산 · `resume` |
| `wire.ts` | 연결의 말(줄마다 JSON). 서버 → 실행기: `start` · `hook.answer` · `permission.answer` · `interrupt` · `stop-task`. 실행기 → 서버: `message` · `hook` · `permission` · `context` · `task.stopped` · `end` |
| `execute.ts` | 실행기의 몸통(`executeTurn`). 명세를 SDK 옵션으로 옮기고(`optionsOf`), 훅은 SDK 의 `HOOK_EVENTS` 를 모두(`OBSERVED`) 듣고 서버에 묻는다. 승인은 서버에 묻고 넣은 값 · 「항상 허용」의 규칙은 실행기가 들고 있다 싣는다. Stop 훅의 답이 재라고 하면 문맥을 재고 결과 뒤에 `context` 로 보낸다 |
| `host.ts` | 「배포 × 자리의 실행기를 띄운다」 포트(`RunnerHost`) · 자리의 이름(`seatKey`) · 같은 프로세스 어댑터(`inlineHost`, 말을 줄로 옮겼다 다시 읽는다) · 비동기 줄(`messageQueue`) |
| `local.ts` | 로컬 어댑터(`processHost`): 차례마다 `node --import tsx runner/main.ts` 자식 프로세스. 어댑터 고르기(`runnerHost`: `KERNEL_RUNNER=inline` 이거나 Vercel 이면 같은 프로세스) |
| `serve.ts` · `main.ts` | 실행기 프로세스의 입구. 첫 말 `start` 로 차례를 열고 끝나면 나간다. stdout 은 연결만 쓴다 |
| `sdk.ts` | 실행기가 쓰는 SDK 의 자리(`SdkQuery`). 테스트는 녹취를 다시 내는 가짜(`../testing/fake-sdk.ts`)를 넣는다 |

## 지킬 것

- ⚠ **실행기는 판정하지 않는다.** 장부 · 허락의 장부 · 사람의 답이 드는 일은 모두 서버가 하고, 실행기는 서버의 답을 SDK 에 그대로 돌려준다.
  실행기가 서버의 모듈(장부 · 설정 · 앱)을 부르지 않아야 샌드박스로 옮길 수 있다. 실행기가 부르는 커널 파일은 `../context-usage.ts` 하나다.
- ⚠ **명세에 비밀을 싣지 않는다.** 모델의 열쇠 같은 환경은 어댑터가 실행기 프로세스에 준다. MCP 머리의 열쇠는 그 차례에만 듣는 짧은 열쇠다.
- ⚠ **사건의 차례는 나누기 전과 같아야 한다.** `../real-order.test.ts` 가 녹취를 가짜 SDK 로 다시 내 같은 프로세스 · 자식 프로세스 둘 다 잰다.
  말을 더하거나 서버가 받는 차례를 바꾸면 그 테스트부터 돌린다.
- 재생은 실행기를 지나지 않는다(`../replay.ts`). 녹취의 모양 · 장부 · 사건 흐름은 실물 모드에서도 그대로다.
