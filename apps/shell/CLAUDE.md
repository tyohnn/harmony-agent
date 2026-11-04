# shell

사람이 보는 창입니다. 클로드 코드의 세션 화면을 따라 만듭니다. 개발 포트는 `3800`, e2e 는 프로덕션 빌드를 `3801` 에 띄웁니다.

## 라우트

| 라우트 | 무엇 |
|---|---|
| `/` | `/sessions` 로 보낸다 |
| `/sessions` | 새 세션. 첫 말을 보내면 세션을 열고 그 세션의 화면으로 간다 |
| `/sessions/[id]` | 세션 하나. 사건을 받아 `fold` 로 접고 대화 블록으로 그린다. 아래 칸에서 이어 말하고, 머리의 단추로 사건 곁칸을 연다 |
| `GET /api/sessions` | 지난 세션의 목록(세션 기록). 사이드바가 주소가 바뀔 때마다 읽는다 |
| `POST /api/sessions` | 첫 말로 세션을 연다(`startSession`) |
| `POST /api/sessions/[id]/messages` | 이어 말한다(`sendMessage`). 도는 차례가 있으면 409 |
| `GET /api/sessions/[id]/events` | 사건을 SSE 로 흘린다. 줄의 `id` 가 사건의 차례라 끊겼다 붙으면 그다음부터 받는다. 차례가 끝나도 닫지 않는다 |
| `POST /api/sessions/[id]/permissions` | 승인의 답을 넘긴다 |

주소는 `src/lib/paths.ts` 한 곳에서 만듭니다. 메뉴의 정본도 그 파일의 `navigation` 입니다.

## 지키는 것

- 로그인이 없습니다. 0~3단계는 한 사람이 자기 컴퓨터에서 쓰는 창이고, 테넌트와 로그인은 4단계에서 들어옵니다.
- 셸의 생김새는 `@os-playground/blocks/app-shell` 이 갖고 `layout="full"` 입니다. 화면마다 `ChatPane` 이 제 머리를 갖고
  사이드바 여닫기 단추도 그 머리에 둡니다. 사이드바는 `ChatNav`(새 세션 · 지난 세션)입니다.
- 화면은 사건만 보고 그립니다. 세션의 규칙(무엇이 한 답인지, 언제 기다리는지)은 `packages/session` 의 `reduce` 가 갖고,
  여기서는 그 상태를 블록의 줄로 옮기기만 합니다(`src/lib/conversation.tsx`).
- `cacheComponents` 를 켜 두었습니다. 요청 시점 값(`usePathname()` · 쿠키 · `params`)은 `<Suspense>` 안쪽에서만 읽습니다.
- e2e 는 커널을 녹취 재생(`KERNEL_MODE=replay` · `KERNEL_REPLAY_SPEED=0`)으로 띄웁니다. 실물 모델을 부르는 e2e 는 두지 않습니다.
