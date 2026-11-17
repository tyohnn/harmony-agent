---
paths:
  - "apps/shell/src/**/*.{ts,tsx}"
  - "apps/console/src/**/*.{ts,tsx}"
---

# 데이터 읽기와 바꾸기

화면이 데이터를 읽고 바꾸는 코드를 고칠 때 읽힙니다. 정리한 이유는 「화면을 옮길 때마다 뼈대 → 값이 툭 들어오는 두 박자를 없앤다」입니다
(`docs/decisions/2026-11-11-화면의-값은-서버가-그리고-채널의-변화는-지문-신호로-다시-그린다.md`).

| 할 일 | 쓴다 | ❌ 쓰지 않는다 |
|---|---|---|
| 처음 그릴 값 | 서버 컴포넌트가 `<Suspense>` 안에서 읽어 클라이언트 잎에 값으로 넘긴다 | `useEffect` 안의 `fetch` · `*Api.ts` 호출과 `useState(null)` |
| 바꾸기 | Server Action 을 `useTransition` · `useActionState` 로 호출하고, 먼저 보여 줄 것은 `useOptimistic` 으로 그린다 | `fetch(…, { method: "POST" })` 한 뒤 `load()` 다시 호출하기 |
| 바꾼 뒤 맞추기 | 액션 안의 `refresh()`(캐시하지 않은 값), `use cache` 값이면 `updateTag()` | 클라이언트 상태를 손으로 고치기 |
| 실시간 | `useEffect` 는 바깥 시스템 구독(SSE · `EventSource`)에만 둔다. 신호가 오면 `startTransition(() => router.refresh())` | `setInterval` 로 창구 다시 호출하기 |

- **서버의 읽기와 액션은 창구를 다시 짜지 않고 그대로 호출합니다**(`(app)/_lib/route.ts`). 창구의 `GET` · `POST` 에 들어온 사람의 쿠키를
  담아 호출하므로 관문(`asPerson`) · 몸의 검증 · 커널의 판정 · 404 · 오류 문구가 브라우저에서 호출할 때와 같은 경로를 지납니다.
  ⚠ 액션도 공개된 진입점입니다. 커널을 바로 호출하는 액션을 새로 짜면 관문과 검증이 두 세트로 갈라집니다.
- 액션은 창구의 답을 `Sent<A>`(`lib/request.ts`)로 돌려줍니다. 화면은 지금처럼 `ok` · `status` · `error` 로 경우를 고릅니다.
- `/api/**` 창구는 삭제하지 않습니다. 확장 · 앱 · 콘솔 · e2e 가 그 창구를 호출합니다.
- 서버 컴포넌트는 `params` 를 `<Suspense>` 안쪽에서 기다립니다. 페이지 최상단에서 기다리면 라우트가 요청 시점으로 밀립니다(`next-react.md`).
- `router.refresh()` 는 레이아웃까지 다시 그립니다. 시계로 호출하지 않고 바뀌었다는 신호가 올 때만 호출합니다.
- ⚠ **옮기는 중입니다.** `useEffect` 로 읽는 화면이 아직 많습니다. 손대는 화면부터 이 방식으로 옮기고, 새 화면은 처음부터 이 방식으로 짭니다.
  옮긴 화면과 그 화면의 예외는 아래 「옮긴 화면」에 종류마다 적습니다.
- **탭과 다이얼로그는 주소에 둡니다**(`lib/urlState.ts`, `components/screen/useUrlParams.ts`). 연 파일(`?file=` · `&from=` · `&version=`, `lib/driveOpen.ts`) · 상세의 탭(`?tab=` · `?days=`) ·
  채널의 다이얼로그(`?details=` · `?people=1` · `?settings=1` · `?connections=1`)을 서버가 읽어 연 것의 값만 더 읽습니다(`agents/_lib/loadTabs.ts` · `(app)/_lib/loadChannelDialogs.ts`).
  서버가 읽을 것이 있으면(탭 · 다이얼로그 열기) `router.push` 로 옮기고, 닫기는 `history.replaceState` 로 주소만 바꿉니다(`useUrlParams`). 서버에 묻는 이동이 적을수록 신호의 `refresh()` 와 덜 겹칩니다.
  누른 탭은 `useOptimistic` 으로, 다이얼로그의 열고 닫힘은 화면의 상태로 곧바로 세우고, 서버가 읽는 동안 그 조각은 기다리는 얼굴로 둡니다. 다이얼로그 안의 탭처럼 다시 읽을 것이 없으면 주소에 두지 않습니다.
- 바뀌었다는 신호는 채널과 배포의 실행 기록(`components/screen/useChangeSignal.ts`, 창구의 흐름은 `api/_lib/changeStream.ts`), 셸 둘레(`ShellLive`), 앱 화면의 댓글(`useCommentsLive`, 값을 담는다)이 받습니다.
  ⚠ 신호가 호출하는 다시 그리기는 `scheduleRefresh`(`components/screen/scheduleRefresh.ts`, 규칙은 `lib/refreshPlan.ts`)로 화면 하나에서 한 줄로 모읍니다. ❌ 신호마다 `router.refresh()` 를 곧바로 호출하기.

## 옮긴 화면

종류마다 한 줄이고, 그 안의 ⚠ 는 그 화면에서 이 규약을 벗어난 부분과 이유입니다.

- 채널 · 드라이브 · 셸 둘레 · 에이전트: 팀 · 프로젝트 채널(본문 · 헤더 · 계획 · 메모리 · 「파일 및 링크」 · 팀 정보 · 참여자 · 프로젝트 설정 · 연결 다이얼로그와 그 안의 켜기), 드라이브(이름 · 공간 · 목록 · 연 파일과 내력 · 지난 버전),
  셸 둘레(아이콘 줄의 「내 활동」 배지 · 사이드바 목록 · 검색 바의 고정 · 풀기)와 받은편지함(목록 · 읽음 표시),
  에이전트 탐색 · 에이전트 상세(구성 탭의 도구 한계 · 멀티에이전트 목록, 세션 · 관찰 가능성 탭 포함) · 배포 상세(컴퓨터 · 환경 목록 · 메모리 · 앱 이벤트 · 실행 기록 포함) · 배포 만들기 · 프로젝트 목록의 첫 읽기. 환경 선택기는 목록을 받아서만 그리고, 「에이전트 배포하기」 · 환경 대화 상자(설치한 앱 목록 포함)는 열 때 읽습니다.
  에이전트 상세의 「배포」 탭(배포마다의 세션)은 아직 옛 방식입니다.
  배포 만들기 · 배포의 환경 바꾸기 · 컴퓨터 다시 실행하기(`(app)/_lib/deploymentActions.ts`), 환경 만들기 · 고치기 · 보관(`environmentActions.ts`),
  에이전트 만들기 · 고치기 · 보관(`agentActions.ts`), 배포의 일시 중지 · 보관 · 지금 실행 · 웹훅(비밀 · 웹훅이 오면) · 앱 이벤트 구독(`deploymentActions.ts`)은 Server Action 입니다(2026-11-12).
  셸 둘레와 받은편지함은 시계로 읽지 않습니다(2026-11-12). 배지의 두 수와 사이드바 목록은 레이아웃이 한 번에 읽어(`(app)/_lib/loadShell.ts`) 약속째 넘기고, 받은편지함은 `/inbox` 가 서버에서 읽어
  넘깁니다(`inbox/_lib/loadInbox.ts`). 바뀌었다는 신호는 `GET /api/changes`(SSE, 지문)이고 셸의 `ShellLive` 가 받으면 `router.refresh()` 합니다. 읽음 표시(`inboxActions.ts`) · 세션 고정
  (`sessionActions.ts`) · 프로젝트 고정(`channelActions.ts`)은 Server Action 입니다. 로그아웃 · 조직 바꾸기 · 조직 만들기는 쿠키를 심는 창구라 아직 브라우저에서 호출합니다.
  파일 업로드하기는 바이트 몸(4MB)이 액션의 몸 한도를 넘어 창구를 그대로 호출하고, 끝나면 `router.refresh()` 합니다.
- 조직 · 개인 화면(2026-11-12): 구성원(`/members`, 목록 · 공유 정책을 `members/_lib/loadMembers.ts` 가 함께 읽고 초대 · 역할 · 제거하기와 나가기 · 초대 취소 · 공유 정책은 `orgActions.ts`),
  「항상 허용한 것」(`permissions/_lib/loadPermissionRules.ts` · `permissionActions.ts`), 「브라우저 연결」(`browser-link/_lib/loadBrowserLinks.ts` · `browserLinkActions.ts`), 하모니 인사의 이름(`sessions/_lib/loadName.ts` 가 약속째 넘긴다)도 옮겼습니다.
  헤더(`ScreenFrame`)는 페이지가 세우고 값 부분만 `<Suspense>` 안에서 기다립니다. 역할 · 제거하기 · 초대 취소 · 공유 정책 · 규칙 거두기 · 연결 끊기는 먼저 그립니다(`useOptimistic`).
  ⚠ 만든 직후에만 보이는 값(초대 링크 · 연결 코드)은 액션의 답으로 받아 화면 상태에만 둡니다. 서버가 다시 그려도 사라지지 않고 기록에도 남기지 않습니다.
- 팀 · 프로젝트 · 템플릿(2026-11-12): 템플릿의 목록 · 상세 · 넣기 마법사는 서버가 읽어 넘기고(`teams/templates/_lib/loadTemplates.ts`), 저장 · 복제 · 계획 보기 · 넣기 · 「이 팀으로 템플릿 만들기」 · 「템플릿으로 프로젝트 만들기」는
  `templateActions.ts` 의 Server Action 입니다. 422 의 고칠 곳(`issues`)과 409 경우는 창구의 답을 순수 함수 `checkedOf`(`lib/templatesApi.ts`)로 읽어 화면에 그대로 돌려줍니다.
  상세는 서버가 새 버전을 다시 그리면(`version` · `updatedAt` 이 바뀌면) 초안과 보던 버전을 새 버전으로 맞추고, 같은 버전이 다시 오면 쓰던 초안을 건드리지 않습니다.
  팀 만들기 · 팀원 제거하기 · 팀 코디네이터(`teamActions.ts`), 팀원 더하기 · 참여(`channelActions.ts`), 프로젝트 만들기 · 코디네이터 · 초대(`projectActions.ts`), 채널의 목적 저장(`channelActions.ts`),
  메모리 충돌 해결하기(`driveActions.ts`)도 Server Action 입니다. 만들고 옮겨 가는 것(팀 · 프로젝트 · 템플릿 만들기 · 참여)은 `refresh()` 없이 `router.push` 하고, 그 화면에서 바꾸는 것은 `refresh()` 합니다.
  채널의 다이얼로그(팀 정보 · 참여자 · 프로젝트 설정 · 연결)의 값(목적 · 켜기 · 배포 목록 · 템플릿 출처 · 연결)은 다이얼로그를 연 주소로 서버가 읽습니다(위 「탭과 다이얼로그」). 「새 프로젝트」 다이얼로그의 팀 목록은 열 때 읽습니다. 「팀 둘러보기」는 `GET /api/teams` 가 내가 팀원인지를 담지 않아 팀마다 상세를 읽는 경로가 남아 있습니다.
  공유 대화 상자의 공유 정책 읽기(`components/apps/PublicLink.tsx`)는 대화 상자를 연 뒤에 읽으므로 그대로 둡니다.
- 앱 · 커넥터 · 스토어 · 깃허브 · 공유 목록(2026-11-12): 설치한 앱(줄마다의 연결을 `Promise.all` 로 함께) · 앱 열기(설치하지 않은 앱이면 서버가 스토어로 `redirect`) · 스토어의 앱 · 커넥터 목록과 상세(연결 · 도구 권한 · 쓰는 에이전트) ·
  사용자 지정 › 커넥터의 내 항목(표와 「앱 연결」 목록이 「내 연결」 읽기를 나눠 쓴다) · 기본 앱 · 깃허브(상태와 저장소를 함께) · 「공유한 화면」을 서버가 읽어 넘기고(`apps/_lib/loadApps.ts` · `loadConnectors.ts` · `loadLinkDefaults.ts`, `customize/github/_lib/loadGithub.ts`, `drive/_lib/loadShares.ts`),
  바꾸기는 Server Action 이다: 설치 · 삭제하기 · 권한 저장 · 스토어 앱 설치와 업데이트 · 도구 권한 · 기본 앱 잊기(`appActions.ts`), API 키 · 연결 끊기 · 에이전트 계정 · 커넥터 설치 · 이름 바꾸기(`connectionActions.ts`), 새 세션 열기(`sessionActions.ts`),
  공유 · 공개 링크 · 거두기(`shareActions.ts`), 연결 삭제하기(`githubActions.ts`), 채널의 스위치(`toggleActions.ts`). 도구 권한 칸과 채널 스위치는 먼저 그린다(`useOptimistic`).
  연결 버튼(`AppConnection`)은 상태를 읽지 않고 받은 값을 그리며(`initial`), 채널의 「연결」 다이얼로그 · 팀 정보의 연결도 다이얼로그를 연 주소로 서버가 읽은 목록을 받는다. 공유 · 공개 링크는 대화 상자의 상태를 액션의 답으로 맞추고 다시 그리지 않는다.
  DM 의 확인(`needsConfirm`)과 공개 링크 막힘(`publicLinksOff`)은 순수 함수(`lib/shareResult.ts`)로 읽어 화면에 돌려준다. OAuth 로 옮겨 가는 경로(「연결하기」)과 깃허브의 설치 링크는 사람이 정하기 전까지 브라우저에서 호출한다.
- 스킬(2026-11-12): 사용자 지정 › 스킬의 내 항목(직접 만든 스킬 · 앱의 스킬 · 심사 대기)과 탐색(게시된 앱 · 독립 스킬 · 설치 수) · 스킬 상세(스킬과 스토어의 게시 상태, 게시 줄은 서버가 이 스킬의 것만 걸러 넘긴다) ·
  스토어의 독립 스킬 상세(줄과 파일)를 서버가 읽어 넘기고(`skills/_lib/loadSkills.ts`, 스키마는 서버도 읽는 `lib/skillsApi.ts` 에 둔다), 바꾸기는 Server Action 이다(`(app)/_lib/skillActions.ts`):
  보관 · 심사 게시와 거절 · 스토어에 올리기와 거두기 · 텍스트로 만들기 · 텍스트로 버전 올리기 · 버전 승인과 거절 · 스토어의 스킬 추가. 만들고 옮겨 가는 것(만들기 · 스토어의 추가 · 상세에서의 보관)은 `refresh()` 없이 `router.push` 한다.
  ⚠ **바이트 업로드하기는 큰 몸 예외로 브라우저가 창구를 그대로 호출한다**(액션의 몸 한도 · Vercel 4.5MB. 서명한 올리기 주소로 옮길 몫): 스킬 업로드 화면(ZIP · 폴더)과, 만들기 · 버전 올리기에서 파일을 multipart 로 담는 경우(`createSkill` · `addSkillVersion`).
  같은 화면의 텍스트 경우만 액션이고, 폴더 경우는 끝나면 `router.refresh()` 한다. 파일을 선택한 뒤 읽는 미리보기(`SkillFolderView`)와 에이전트 구성의 스킬 선택기(`SkillPicker`, 열 때 읽는다)는 그대로 둔다.
  대화 상자 · 탭을 연 뒤 읽는 것(권한 대화 상자 · 스토어 파일 · 공유 대화 상자)과 앱 화면(위젯)의 다리는 아직 옛 방식이다.
- 세션 · 첫 메시지 · DM · 채널의 스레드 칸 · 입력칸 · 사이드 패널(2026-11-12): 세션 화면(`sessions/[id]`)은 `<Suspense>` 안의 `SessionLoader` 가 요약(제목 · 연 때 · 환경 · DM 의 종류 · 인스턴스) · 브라우저가 있는지 · 인스턴스의 메모리 ·
  DM 의 스레드 목록 · `@` 후보 · 「+」 메뉴를 함께 읽어 값으로 넘기고(`sessions/_lib/loadSession.ts`), 첫 메시지 화면(`/sessions`)은 배포 목록 · 받는 이 · `@` 후보 · 「+」 메뉴를 같은 모양으로 읽는다(`loadNewSession.ts`, 받는 이는 `lib/recipient.ts`).
  `useViewer` 는 셸이 읽은 「나」(`loadMe`)를 `ViewerContext` 로 받아 `use()` 로 읽으므로 세션 화면 · 채널의 스레드 칸 · 앱 화면의 댓글(`useWidgetComments`)이 따로 읽지 않는다.
  바꾸기(`sessionActions.ts`)는 Server Action 이다: 말 보내기 · 첫 메시지 · 승인 · 객관식 답 · 멈추기 · 대기열(지금 보내기 · 제거하기) · 백그라운드 작업 멈추기 · 이름 바꾸기 · 보관 · 삭제하기 · DM 스레드 열기 · 완료하기 · 「+」 메뉴의 켜고 끄기.
  ⚠ **세션 화면은 이벤트(SSE)로 그려지므로 대화를 맞추는 바꾸기는 `refresh()` 하지 않는다**(말 보내기 · 승인 · 대기열 · 멈추기 · 스레드 완료는 이벤트가 화면을 맞춘다). `refresh()` 하는 것은 서버가 그린 값이 바뀌는 둘이다:
  이름 바꾸기(제목, 먼저 그린다 `useOptimistic`)와 「+」 메뉴의 켜고 끄기(켜짐, 먼저 그린다 `useOptimistic`). 보관 · 삭제하기 · 스레드 열기 · 첫 메시지는 다른 화면으로 옮겨 가므로 `router.push` 만 한다.
  서버가 그린 값 가운데 사이드 패널의 메모리와 DM 의 스레드 목록은 이벤트가 맞추지 못하므로, 턴이 끝나거나 기억을 적거나 스레드를 열고 · 보내고 · 끝낸 이벤트가 올 때만 `router.refresh()` 로 다시 읽는다
  (`lib/sessionRefresh.ts` 의 수 · `components/session/useServerRefresh.ts`, 이벤트마다 읽지 않는다). 이벤트 흐름이 지난 이벤트부터 흘려보내므로 턴을 마친 세션을 열면 한 번 다시 읽는다.
  ⚠ **첨부가 있는 말 · 첫 메시지는 큰 몸 예외로 브라우저가 창구를 그대로 호출한다**(첨부는 base64 로 JSON 몸에 담겨 파일 하나가 20MB 까지라 액션의 몸 한도(1MB)와 Vercel 의 4.5MB 를 넘는다. 서명한 올리기 주소로 옮길 몫).
  첨부가 없을 때만 액션이고 어느 경로인지는 `components/session/sendDraft.ts` 가 선택한다. `next.config.ts` 의 액션 몸 한도는 올리지 않는다.
  실시간(`useSessionEvents`) · 원격 브라우저 · 앱 화면의 다리 · 연 뒤 읽는 「파일」 사이드 패널(`FilesPanel`)은 그대로 두었다.
- 연 파일의 공유 · 링크 · 공유한 화면 · 앱 화면의 댓글(2026-11-12): 연 파일을 읽을 때(`loadOpenFile`) 「공유」 화면(`shares`)과 링크 파일(`.link`)의 처음 연 결과(`link`)도 함께 읽어 넘기고
  (공유받은 파일과 지난 버전은 읽지 않는다), 공유하기 · 공유 끊기 · 선택한 앱으로 열기(「항상 이 앱으로 열기」 포함)는 `driveActions.ts` 의 Server Action 이다. 링크를 처음 여는 창구(`POST /api/drive/open`)는
  선택한 앱이 없으면 아무것도 저장하지 않아 서버 읽기에서 그대로 호출한다. 「다른 앱으로 열기」(기억을 삭제하고 다시 읽는다)와 「앱으로 열기」를 누른 뒤의 파일 방식 읽기는 누른 뒤 읽기라 그대로 둔다.
  「공유한 화면」 하나(`/shared/[id]`)는 `shared/_lib/loadShared.ts` 가 서버에서 읽는다. 세션 화면은 앱 화면의 댓글 스레드와 버전도 함께 읽어 무대(`WidgetStage`)에 값으로 넘기고(`sessions/_lib/loadComments.ts`, 버전을 먼저 읽는다),
  스레드 열기 · 답글 · 고치기 · 해결 · 삭제하기는 `commentActions.ts` 의 Server Action 이며 끝나면 `refresh()` 로 서버가 스레드를 다시 그린다. 스레드가 없는 세션(버전이 `EMPTY_COMMENTS_VERSION`)은 목록을 읽지 않는다.
  ⚠ **댓글은 시계로 읽지 않는다.** 4초마다 버전을 묻던 폴링을 세션 단위 신호(`GET /api/sessions/[id]/comments/changes`, SSE)로 바꿨다. 브라우저는 서버가 그린 버전을 담아 흐름을 열고(`useCommentsLive`, 탭이 보이고 댓글 층이 선 화면이 있고 댓글 모드를 켠 동안만),
  서버는 그 조직의 `changeBus` 알림이 올 때만 버전을 다시 보고 달라졌을 때만 한 줄 보낸다(`app/api/_lib/changeStream.ts`). **이 신호는 값(스레드 줄)을 담는다**(`{ version, threads }`, 값은 첫 읽기와 같은 창구의 처리기를 그대로 호출해 지은 것). `router.refresh()` 로 세션 화면 전체를 다시 그리거나 받은 쪽이 따로 창구를 호출하면 턴이 끝난 직후 서버가 다시 그리는 요청들과 연결 · 서버를 두고 다퉈 에이전트의 답이 몇 초 늦게 섰다.
  ⚠ 흐름 하나는 HTTP/1.1 에서 주소당 6개뿐인 연결을 길게 차지한다(탭마다 셸 · 세션 이벤트의 흐름이 이미 둘). 새 흐름은 필요한 때만 연다. 커널이 댓글의 쓰기와 에이전트의 답이 달리는 쓰기를 알림으로 내므로(`CHANGE_WRITES`) 에이전트의 답도 신호로 선다.
  턴이 끝난 뒤 답을 다시 읽던 재시도는 없앴고, 「…가 답하지 못했어요」는 이벤트의 없음이라 한 번의 기한(`ANSWER_WAIT_MS`)과 순수 함수 `answerState`(`lib/commentLive.ts`)로 판정한다.
