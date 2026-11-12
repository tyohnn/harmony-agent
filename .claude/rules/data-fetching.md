---
paths:
  - "apps/shell/src/**/*.{ts,tsx}"
  - "apps/console/src/**/*.{ts,tsx}"
---

# 데이터 읽기와 바꾸기

화면이 데이터를 읽고 바꾸는 코드를 고칠 때 읽힙니다. 정리한 까닭은 「화면을 옮길 때마다 뼈대 → 값이 툭 들어오는 두 박자를 없앤다」입니다
(`docs/decisions/2026-11-11-화면의-값은-서버가-그리고-채널의-변화는-지문-신호로-다시-그린다.md`).

| 할 일 | 쓴다 | ❌ 쓰지 않는다 |
|---|---|---|
| 처음 그릴 값 | 서버 컴포넌트가 `<Suspense>` 안에서 읽어 클라이언트 잎에 값으로 넘긴다 | `useEffect` 안의 `fetch` · `*Api.ts` 호출과 `useState(null)` |
| 바꾸기 | Server Action 을 `useTransition` · `useActionState` 로 부르고, 먼저 보여 줄 것은 `useOptimistic` 으로 그린다 | `fetch(…, { method: "POST" })` 한 뒤 `load()` 다시 부르기 |
| 바꾼 뒤 맞추기 | 액션 안의 `refresh()`(캐시하지 않은 값), `use cache` 값이면 `updateTag()` | 클라이언트 상태를 손으로 고치기 |
| 실시간 | `useEffect` 는 바깥 시스템 구독(SSE · `EventSource`)에만 둔다. 신호가 오면 `startTransition(() => router.refresh())` | `setInterval` 로 창구 다시 부르기 |

- **서버의 읽기와 액션은 창구를 다시 짜지 않고 그대로 부릅니다**(`(app)/_lib/route.ts`). 창구의 `GET` · `POST` 에 들어온 사람의 쿠키를
  실어 부르므로 관문(`asPerson`) · 몸의 검증 · 커널의 판정 · 404 · 오류 문구가 브라우저에서 부를 때와 한 길입니다.
  ⚠ 액션도 공개된 진입점입니다. 커널을 바로 부르는 액션을 새로 짜면 관문과 검증이 두 벌로 갈라집니다.
- 액션은 창구의 답을 `Sent<A>`(`lib/request.ts`)로 돌려줍니다. 화면은 지금처럼 `ok` · `status` · `error` 로 갈래를 고릅니다.
- `/api/**` 창구는 지우지 않습니다. 확장 · 앱 · 콘솔 · e2e 가 그 창구를 부릅니다.
- 서버 컴포넌트는 `params` 를 `<Suspense>` 안쪽에서 기다립니다. 페이지 최상단에서 기다리면 라우트가 요청 시점으로 밀립니다(`next-react.md`).
- `router.refresh()` 는 레이아웃까지 다시 그립니다. 시계로 부르지 않고 바뀌었다는 신호가 올 때만 부릅니다.
- ⚠ **옮기는 중입니다.** `useEffect` 로 읽는 화면이 아직 많습니다. 손대는 화면부터 이 방식으로 옮기고, 새 화면은 처음부터 이 방식으로 짭니다.
  옮긴 화면: 팀 · 프로젝트 채널(본문 · 머리 · 계획 · 메모리 · 「파일 및 링크」 · 팀 정보 · 참여자 · 프로젝트 설정 · 연결 창과 그 안의 켜기), 드라이브(이름 · 공간 · 목록 · 연 파일과 내력 · 지난 판),
  셸 둘레(아이콘 줄의 「내 활동」 배지 · 사이드바 목록 · 검색 창의 고정 · 풀기)와 받은편지함(목록 · 읽음 표시),
  에이전트 탐색 · 에이전트 상세(구성 탭의 도구 한계 · 멀티에이전트 목록, 세션 · 관찰 가능성 탭 포함) · 배포 상세(컴퓨터 · 환경 목록 · 메모리 · 앱 이벤트 · 실행 기록 포함) · 배포 만들기 · 프로젝트 목록의 첫 읽기. 환경 고르개는 목록을 받아서만 그리고, 「에이전트 배포하기」 · 환경 대화 상자(설치한 앱 목록 포함)는 열 때 읽습니다.
  에이전트 상세의 「배포」 탭(배포마다의 세션)은 아직 옛 방식입니다.
  배포 만들기 · 배포의 환경 바꾸기 · 컴퓨터 다시 띄우기(`(app)/_lib/deploymentActions.ts`), 환경 만들기 · 고치기 · 보관(`environmentActions.ts`),
  에이전트 만들기 · 고치기 · 보관(`agentActions.ts`), 배포의 일시 중지 · 보관 · 지금 실행 · 웹훅(비밀 · 웹훅이 오면) · 앱 이벤트 구독(`deploymentActions.ts`)은 Server Action 입니다(2026-11-12).
  셸 둘레와 받은편지함은 시계로 읽지 않습니다(2026-11-12). 배지의 두 수와 사이드바 목록은 레이아웃이 한 번에 읽어(`(app)/_lib/loadShell.ts`) 약속째 넘기고, 받은편지함은 `/inbox` 가 서버에서 읽어
  넘깁니다(`inbox/_lib/loadInbox.ts`). 바뀌었다는 신호는 `GET /api/changes`(SSE, 지문)이고 셸의 `ShellLive` 가 받으면 `router.refresh()` 합니다. 읽음 표시(`inboxActions.ts`) · 세션 고정
  (`sessionActions.ts`) · 프로젝트 고정(`channelActions.ts`)은 Server Action 입니다. 로그아웃 · 조직 바꾸기 · 조직 만들기는 쿠키를 심는 창구라 아직 브라우저에서 부릅니다.
  파일 올리기는 바이트 몸(4MB)이 액션의 몸 한도를 넘어 창구를 그대로 부르고, 끝나면 `router.refresh()` 합니다.
  조직 · 개인 화면(2026-11-12): 구성원(`/members`, 목록 · 공유 정책을 `members/_lib/loadMembers.ts` 가 함께 읽고 초대 · 역할 · 빼기와 나가기 · 초대 취소 · 공유 정책은 `orgActions.ts`),
  「항상 허용한 것」(`permissions/_lib/loadPermissionRules.ts` · `permissionActions.ts`), 「브라우저 연결」(`browser-link/_lib/loadBrowserLinks.ts` · `browserLinkActions.ts`), 하모니 인사의 이름(`sessions/_lib/loadName.ts` 가 약속째 넘긴다)도 옮겼습니다.
  머리(`ScreenFrame`)는 페이지가 세우고 값 자리만 `<Suspense>` 안에서 기다립니다. 역할 · 빼기 · 초대 취소 · 공유 정책 · 규칙 거두기 · 연결 끊기는 먼저 그립니다(`useOptimistic`).
  ⚠ 만든 직후에만 보이는 값(초대 링크 · 연결 코드)은 액션의 답으로 받아 화면 상태에만 둡니다. 서버가 다시 그려도 사라지지 않고 기록에도 남기지 않습니다.
  공유 대화 상자의 공유 정책 읽기(`components/apps/PublicLink.tsx`)는 대화 상자를 연 뒤에 읽으므로 그대로 둡니다. 말 보내기 화면(`NewSession`)의 배포 목록 · 사이드바 세션 읽기는 아직 옛 방식입니다.
- **탭과 창은 주소에 둡니다**(`lib/urlState.ts`, `components/screen/useUrlParams.ts`). 연 파일(`?file=` · `&from=` · `&version=`, `lib/driveOpen.ts`) · 상세의 탭(`?tab=` · `?days=`) ·
  채널의 창(`?details=` · `?people=1` · `?settings=1` · `?connections=1`)을 서버가 읽어 연 것의 값만 더 읽습니다(`agents/_lib/loadTabs.ts` · `(app)/_lib/loadChannelDialogs.ts`).
  서버가 읽을 것이 있으면(탭 · 창 열기) `router.push` 로 옮기고, 닫기는 `history.replaceState` 로 주소만 바꿉니다(`useUrlParams`). 서버에 묻는 이동이 적을수록 신호의 `refresh()` 와 덜 겹칩니다.
  누른 탭은 `useOptimistic` 으로, 창의 열고 닫힘은 화면의 상태로 곧바로 세우고, 서버가 읽는 동안 그 조각은 기다리는 얼굴로 둡니다. 창 안의 탭처럼 다시 읽을 것이 없으면 주소에 두지 않습니다.
- 바뀌었다는 신호는 채널과 배포의 실행 기록(`components/screen/useChangeSignal.ts`, 창구의 흐름은 `api/_lib/changeStream.ts`), 셸 둘레(`ShellLive`)가 받습니다.
  ⚠ 신호가 부르는 다시 그리기는 `scheduleRefresh`(`components/screen/scheduleRefresh.ts`, 규칙은 `lib/refreshPlan.ts`)로 창 하나에서 한 줄로 모읍니다. ❌ 신호마다 `router.refresh()` 를 곧바로 부르기.
