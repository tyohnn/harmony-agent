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
  옮긴 화면: 팀 · 프로젝트 채널(본문 · 머리 · 계획 · 메모리 · 「파일 및 링크」), 드라이브(이름 · 공간 · 목록 · 연 파일과 내력 · 지난 판),
  셸 둘레(아이콘 줄의 「내 활동」 배지 · 사이드바 목록 · 검색 창의 고정 · 풀기)와 받은편지함(목록 · 읽음 표시),
  에이전트 탐색 · 에이전트 상세(구성 탭의 도구 한계 · 멀티에이전트 목록 포함) · 배포 상세(컴퓨터 · 환경 목록 · 메모리 · 앱 이벤트 포함) · 배포 만들기 · 프로젝트 목록의 첫 읽기. 환경 고르개는 목록을 받아서만 그리고, 「에이전트 배포하기」 · 환경 대화 상자(설치한 앱 목록 포함)는 열 때 읽습니다. 연 파일은 주소(`?file=` · `&from=` · `&version=`, `lib/driveOpen.ts`)에 두어 서버가 읽습니다.
  상세 안의 탭 가운데 배포의 실행 기록(탭을 열 때와 「지금 실행」 뒤에 읽고 시계로는 읽지 않습니다) · 세션 · 관찰 가능성은 아직 옛 방식이고, 무언가를 바꾸면 `router.refresh()` 로 화면을 맞춥니다.
  창(팀 정보 · 참여자 · 설정)은 열 때 읽는 것만 옛 방식으로 두고 바꾸기는 Server Action 입니다(아래 「팀 · 프로젝트 · 템플릿」).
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
  팀 · 프로젝트 · 템플릿(2026-11-12): 템플릿의 목록 · 상세 · 넣기 마법사는 서버가 읽어 넘기고(`teams/templates/_lib/loadTemplates.ts`), 저장 · 복제 · 계획 보기 · 넣기 · 「이 팀으로 템플릿 만들기」 · 「템플릿으로 프로젝트 만들기」는
  `templateActions.ts` 의 Server Action 입니다. 422 의 고칠 곳(`issues`)과 409 갈래는 창구의 답을 순수 함수 `checkedOf`(`lib/templatesApi.ts`)로 읽어 화면에 그대로 돌려줍니다.
  상세는 서버가 새 판을 다시 그리면(`version` · `updatedAt` 이 바뀌면) 초안과 보던 판을 새 판으로 맞추고, 같은 판이 다시 오면 쓰던 초안을 건드리지 않습니다.
  팀 만들기 · 팀원 빼기 · 팀 코디네이터(`teamActions.ts`), 팀원 더하기 · 참여(`channelActions.ts`), 프로젝트 만들기 · 코디네이터 · 초대(`projectActions.ts`), 채널의 목적 저장(`channelActions.ts`),
  메모리 충돌 고르기(`driveActions.ts`)도 Server Action 입니다. 만들고 옮겨 가는 것(팀 · 프로젝트 · 템플릿 만들기 · 참여)은 `refresh()` 없이 `router.push` 하고, 그 자리에서 바꾸는 것은 `refresh()` 합니다.
  대화 상자를 열 때 읽는 것(팀 목록 · 팀원 명단 · 배포 목록 · 템플릿 출처 · 목적)은 그대로 둡니다. 「팀 둘러보기」는 `GET /api/teams` 가 내가 팀원인지를 싣지 않아 팀마다 상세를 읽는 길이 남아 있습니다.
  공유 대화 상자의 공유 정책 읽기(`components/apps/PublicLink.tsx`)는 대화 상자를 연 뒤에 읽으므로 그대로 둡니다. 말 보내기 화면(`NewSession`)의 배포 목록 · 사이드바 세션 읽기는 아직 옛 방식입니다.
  앱 · 커넥터 · 스토어 · 깃허브 · 공유 목록(2026-11-12): 설치한 앱(줄마다의 연결을 `Promise.all` 로 함께) · 앱 열기(설치하지 않은 앱이면 서버가 스토어로 `redirect`) · 스토어의 앱 · 커넥터 목록과 상세(연결 · 도구 권한 · 쓰는 에이전트) ·
  사용자 지정 › 커넥터의 내 항목(표와 「앱 연결」 목록이 「내 연결」 읽기를 나눠 쓴다) · 기본 앱 · 깃허브(상태와 저장소를 함께) · 「공유한 화면」을 서버가 읽어 넘기고(`apps/_lib/loadApps.ts` · `loadConnectors.ts` · `loadLinkDefaults.ts`, `customize/github/_lib/loadGithub.ts`, `drive/_lib/loadShares.ts`),
  바꾸기는 Server Action 이다: 설치 · 지우기 · 권한 저장 · 스토어 앱 설치와 업데이트 · 도구 권한 · 기본 앱 잊기(`appActions.ts`), API 키 · 연결 끊기 · 에이전트 계정 · 커넥터 설치 · 이름 바꾸기(`connectionActions.ts`), 새 세션 열기(`sessionActions.ts`),
  공유 · 공개 링크 · 거두기(`shareActions.ts`), 연결 지우기(`githubActions.ts`), 채널의 스위치(`toggleActions.ts`). 도구 권한 칸과 채널 스위치는 먼저 그린다(`useOptimistic`).
  연결 단추(`AppConnection`)는 상태를 읽지 않고 받은 값을 그리며(`initial`), 창을 연 뒤 읽는 연결 목록(채널의 「연결」 창)만 `onChanged` 로 다시 읽는다. 공유 · 공개 링크는 대화 상자의 상태를 액션의 답으로 맞추고 다시 그리지 않는다.
  DM 의 확인(`needsConfirm`)과 공개 링크 막힘(`publicLinksOff`)은 순수 함수(`lib/shareResult.ts`)로 읽어 화면에 돌려준다. OAuth 로 옮겨 가는 길(「연결하기」)과 깃허브의 설치 링크는 사람이 정하기 전까지 브라우저에서 부른다.
  스킬(2026-11-12): 사용자 지정 › 스킬의 내 항목(직접 만든 스킬 · 앱의 스킬 · 심사 대기)과 탐색(게시된 앱 · 독립 스킬 · 설치 수) · 스킬 상세(스킬과 스토어의 게시 상태, 게시 줄은 서버가 이 스킬의 것만 걸러 넘긴다) ·
  스토어의 독립 스킬 상세(줄과 파일)를 서버가 읽어 넘기고(`skills/_lib/loadSkills.ts`, 스키마는 서버도 읽는 `lib/skillsApi.ts` 에 둔다), 바꾸기는 Server Action 이다(`(app)/_lib/skillActions.ts`):
  보관 · 심사 게시와 거절 · 스토어에 올리기와 거두기 · 글로 만들기 · 글로 버전 올리기 · 버전 승인과 거절 · 스토어의 스킬 추가. 만들고 옮겨 가는 것(만들기 · 스토어의 추가 · 상세에서의 보관)은 `refresh()` 없이 `router.push` 한다.
  ⚠ **바이트 올리기는 큰 몸 예외로 브라우저가 창구를 그대로 부른다**(액션의 몸 한도 · Vercel 4.5MB. 서명한 올리기 주소로 옮길 몫): 스킬 업로드 화면(ZIP · 폴더)과, 만들기 · 버전 올리기에서 파일을 multipart 로 싣는 갈래(`createSkill` · `addSkillVersion`).
  같은 화면의 글 갈래만 액션이고, 폴더 갈래는 끝나면 `router.refresh()` 한다. 파일을 고른 뒤 읽는 미리보기(`SkillFolderView`)와 에이전트 구성의 스킬 고르개(`SkillPicker`, 열 때 읽는다)는 그대로 둔다.
  대화 상자 · 탭을 연 뒤 읽는 것(권한 대화 상자 · 스토어 파일 · 공유 대화 상자 · 채널 스위치 · 연결 목록의 창 안 읽기)과 앱 화면(위젯)의 다리는 아직 옛 방식이다.
