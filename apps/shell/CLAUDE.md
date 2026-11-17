# shell

사람이 보는 창입니다. 클로드 코드의 세션 화면을 따라 만듭니다. 개발 포트는 `3800`, e2e 는 프로덕션 빌드를 `3801` 에 띄웁니다.

## 라우트

| 라우트 | 무엇 |
|---|---|
| `/` | `/sessions` 로 보낸다 |
| `/login` · `/welcome` | 셸 밖의 자리. 로그인(이메일 · 비밀번호, 로컬 어댑터면 시드 계정마다 「김지수 님으로 들어가기」처럼 「{이름} 님으로 들어가기」, `?next=` 로 돌아간다)과 온보딩(속한 조직이 없는 사람이 이름 → 첫 조직 두 걸음으로 시작한다. 이름은 조직을 만들 때 `ownerName` 으로 함께 보내 그 조직의 구성원 줄에 남고, 따로 저장하지 않는다. 옛 `/no-access` 는 여기로 실행한다) |
| `/invite/[token]` | 초대 링크의 자리(12c). 셸 밖이고 프록시를 지나지 않아 로그인 전에 열린다. 초대받은 이메일로 들어와 있으면 「참여하기」, 다른 이메일이면 「로그아웃」, 들어와 있지 않으면 로컬 어댑터에서 계정을 만들고 참여하거나 로그인한 뒤 돌아온다 |
| `/browser-link` | 「브라우저 연결」(계정 메뉴, 2026-11-09). 내 Chrome 의 확장에 넣을 연결 코드(코드의 잇기 키)를 만들고(만든 직후에만 보인다) 연결한 브라우저의 상태(연결됨 · 꺼짐 · 연결 전 · 연결 끊김, `linkState`)를 보고 끊는다. 사람의 것이라 조직을 바꿔도 같다. 화면에서는 「잇기」를 쓰지 않고 「연결」이라 호출한다 |
| `GET` · `POST /api/browser-links` · `DELETE …/[id]` | 잇기 키의 목록 · 만들기(원문은 이 답에만) · 끊기(남의 키 · 이미 끊은 키는 404). 세션만 본다(`asSignedIn`) |
| `GET /api/browser-links/commands` · `POST …/commands/[id]` | 확장이 쿠키 없이 잇기 키(`Bearer osb_…`)로 다음 명령을 묻고(`?wait=` 25초까지 긴 폴링) 답한다(202, 남의 명령 · 두 번째 답 409, 키가 맞지 않으면 401) |
| `/permissions` | 「항상 허용한 것」(계정 메뉴, 2026-11-11). 내가 지금 조직에서 승인 카드의 「항상 허용」으로 허락한 규칙을 자리(에이전트 · DM · 팀 · 프로젝트 · 배포 없는 세션)마다 묶어 보이고 줄마다 「거두기」가 선다. 지금 볼 수 없는 자리(빠진 비공개 채널 · 보관한 배포)는 이름 없이 「지금은 볼 수 없는 자리」 한 묶음이다(`lib/permissionRules.ts` 의 `ruleGroups`). 거두면 그 자리에서 내가 시작하는 다음 턴부터 다시 묻는다 |
| `GET` · `DELETE /api/me/permission-rules` | 내 규칙과 자리의 이름(`places`, 볼 수 없는 자리는 `hidden`) · 하나 거두기(본문 `{ seat, toolName, ruleContent? }`, 사람 번호는 늘 세션에서 와서 남의 줄 · 없는 줄은 404) |
| `/members` | 지금 조직의 구성원(계정 메뉴의 「구성원」). 소유자는 초대 링크를 만들어 복사하고(링크는 만든 직후에만 보인다) 기다리는 초대를 취소하며 구성원의 역할을 바꾸거나 뺀다. 맨 아래 「조직 설정」의 「공개 링크 허용」은 소유자에게만 서고, 끌 때 확인 창을 거친다(`components/org/SharePolicy`, 2026-11-11) |
| `/sessions` | 받는 이에게 첫 메시지를 보낼 화면(머리에 받는 이의 이름). 받는 이가 하모니면 가운데만 하모니의 방이다(큰 얼굴 · 인사 · 입력칸의 안내 · 해 볼 말, `components/harmony/HarmonyWelcome`, 2026-11-11). 받는 이 없이 열면 하모니와의 DM 으로 보낸다: DM 세션이 있으면 `/sessions/<번호>` 로 가고, 없으면 주소를 그대로 두고 하모니를 받는 이로 선택한다(`sessionsLanding`, 2026-11-10. 주소를 바꾸는 이동은 그사이 사람이 누른 이동을 덮어서 하지 않는다). 첫 메시지를 보내면 그 DM 에 잇고 그 화면으로 간다 |
| `/sessions/[id]` | 세션 하나. 이벤트를 받아 `fold` 로 접어 대화로 그리고, 머리의 단추로 오른쪽 사이드 패널을 위아래로 나눠 연다 |
| `/teams/[id]` · `/projects/[id]` | 팀 채널과 프로젝트 채널(공개는 #, 비공개는 🔒, 12b). 구성원이 아니면 입력칸 대신 「참여하기」 막대가 선다. Slack 의 채널: 머리 · 탭(메시지 · 메모리 · 파일 및 링크) · 메시지와 스레드 줄 · 입력칸, 누르면 오른쪽에 스레드 칸. `?thread=<메시지 번호>` 면 그 스레드 칸을 연 채로 연다. `?file=<경로>`(공유받은 파일은 `&from=`, 지난 버전은 `&version=`)면 그 파일을 「파일 및 링크」(메모리 파일이면 「메모리」) 탭에 연 채로 연다(`lib/driveOpen.ts`). 코디네이터의 채널 세션이 있으면 머리의 「팀 코디네이터」 · 「코디네이터」가 그 세션 하나로 간다. 프로젝트 채널은 ⋮ 메뉴의 「연결」 창에서 앱의 연결을 맺고(`?connections=1` 이면 그 창을 연 채로 연다), 「프로젝트 설정」 창에서 채널의 목적을 고친다 |
| `/projects` | 프로젝트 목록과 머리의 「새 프로젝트」. 만들기는 창(`CreateProjectDialog`, 사이드바 「프로젝트」 묶음의 「+」 · 검색 창의 「새 프로젝트」와 같다, 2026-11-09): 이름 · 목적 · 팀(팀 코디네이터가 있는 팀 또는 「팀 없음」, 코디네이터가 하모니인 「전체」 팀은 서지 않는다) · 공개 범위. 팀을 선택하면 그 팀의 팀 코디네이터가 코디네이터를 맡고, 「팀 없음」이면 코디네이터로 맡을 에이전트를 꼭 선택한다 |
| `/agents` · `/agents/new` | 에이전트 탐색(2026-11-11, Grok 의 봇 마켓플레이스를 따른다: 갈래 칩 · 검색 · 「추천」 넷 · 갈래마다의 줄 묶음과 「모두 보기」, 규칙은 `lib/agentExplore.ts`)과 만들기(설명 · 템플릿 · 빈 에이전트). 조직의 에이전트 줄은 「배포」로 배포 만들기에, 템플릿 줄은 「추가」로 조직의 에이전트를 만든 뒤 배포 만들기에 간다. 아이콘 줄의 「에이전트」는 2차 사이드바 없이 이 화면을 연다(`drillsDown`) |
| `/agents/[id]` | 에이전트 상세. 구성(버전 · 렌더링됨/원본 · 일반 · 도구 권한 · MCP · Skills · 멀티에이전트 · Agent SDK) · 세션 · 배포(상태 · 다음 실행 · 일시 중지 · 보관 · 메모리 · 웹훅 · 앱 이벤트 · 실행 기록) · 관찰 가능성 |
| `/agents/[id]/deploy` | 배포 만들기(이름 · 버전 · 환경 · 초기 메시지 · 예산 · 트리거 · 리소스). 배포는 코드 안의 인스턴스다. 환경은 선택기로 보관하지 않은 것 가운데 선택하고 처음에는 기본 환경이다 |
| (환경) | 환경은 모아 보는 화면 없이 선택기(`components/environments/EnvironmentPicker`: 이름으로 걸러 선택하는 콤보박스, 줄을 호버하면 오른쪽에 서는 「편집」, 목록 아래의 「새 환경 추가」)에서 선택하고, 「새 환경 추가」 · 「편집」이 대화 상자(`EnvironmentDialog`)를 연다(2026-11-11). 양식은 이름 · 네트워크 제한/제한 없음과 위험 안내 · 허용 호스트 · 패키지 관리자 · MCP 서버 · 패키지 관리자마다의 패키지, 「harmonybot」 꼬리표의 환경 변수 · 네트워크 시크릿(값은 쓰기만 하고 저장한 값은 다시 보이지 않는다, `docs/decisions/2026-11-08-금고-대신-환경.md`) · 컴퓨터 칸: vCPU · 드라이브 · 앱 자격 증명이고, 호스팅은 만들 때만 선택한다. 편집의 「환경 보관」은 기본 환경에 서지 않는다. 배포 만들기와 배포 카드의 컴퓨터 줄이 선택기를 쓴다 |
| `/agents/deployments/[id]` | 배포 상세(구성 · 실행 기록 탭, 지금 실행 · 일시 중지 · 보관, 메모리 · 웹훅 · 앱 이벤트 · 컴퓨터. 붙이기 칸은 2026-11-11 에 걷었다). 배포를 모아 보는 목록은 두지 않고, 배포는 사이드바의 다이렉트 메시지와 채널에서 만난다(2026-11-11) |
| `/scheduled` | 옛 주소. `/agents` 로 보낸다 |
| `/customize/templates` · `/customize/templates/[id]` | 팀 템플릿 목록과 상세. Console 의 에이전트 상세를 따른다: 「넣기」 · ⋯(새 버전으로 저장 · 복제 · 원본 복사), 탭(구성 · 팀원 · 일정 · 공간 프레임 · 버전 내력), 「버전」과 「렌더링됨 · 원본」. 팀의 목적은 구성 › 일반, 프로젝트의 목적은 공간 프레임 › 프로젝트 템플릿에 서고 넣기의 계획 보기 「팀」이 칸을 채운 목적을 보인다 |
| `/customize/templates/[id]/inject` | 넣기 마법사(조직 · 채울 칸 · 승인자 · 계획 보기). 넣으면 새 팀의 채널로 가고, 넣은 팀원의 소개가 그 배포의 메시지로 서 있다 |
| `/apps` · `/apps/mine` · `/apps/review` | 「앱」은 설치하는 단위인 앱 하나를 모으는 한 곳이다(2026-11-16, `docs/decisions/2026-11-16-설치하는-단위는-앱-하나이고-조직이-만든-스킬은-조직-앱에-든다.md`). 2026-11-17 에 실물 Claude 의 플러그인 화면을 따라 다시 짰다. 사이드바는 2차 겹 없이 맨 위 겹에 머물고, 제목 오른쪽 `···` 는 「제출」(개발자 콘솔의 제출 목록) · 「공개 디렉터리」(스토어)와 심사자에게만 「스킬 심사」(`/apps/review`)다. 위 줄(`AppsToolbar`)은 검색 · 갈래 칩(전체 · 커넥터 · 스킬, `?kind=`) · 거르기(모든 앱 · 내 앱 · 스토어) · 「추가 ▾」(앱 설치: 매니페스트와 권한마다의 동의 · 앱 만들기: 조직 앱)이고 주소만 보고 그려 기다리는 얼굴과 같다. 머리와 위 줄은 위에 붙고 본문만 굴러가며 굴리면 칸 전체 폭의 선이 선다(`ScreenFrame` 의 `sticky`). 첫 화면은 「내 앱」(앞의 넷과 「A, B, C 외 N개」)과 「많이 쓰는 앱」(설치하지 않은 스토어 앱 · 커넥터의 두 칸 격자, `storeEntries.ts`)이고 둘 다 「모두 보기 →」가 선다. 줄의 회색 글은 「무엇이 들었나 · 출처」(커넥터 · 스킬 · 커넥터와 스킬, 만든 곳 · 우리 조직 · 내가 만듦 · 기본 제공)이고 칩은 커넥터가 든 앱 · 스킬이 든 앱을 가른다(`apps/_components/myApps.ts`). 「내 앱」 모두 보기(`/apps/mine`)는 확인이 필요해요(연결이 만료된 앱) · 활성화(작은 묶음 커넥터 · 다른 앱) · 비활성화(연결하지 않은 앱)이고 묶음 안은 이름 차례다. 줄은 로고 · 이름(그 앱의 상세로) · 회색 한 줄 · `···` 뿐이고, 할 일이 있는 줄에만 「로그인 만료」와 「다시 연결」, 또는 「연결하기」가 선다(조직 전체 연결, `rowActionOf`). 줄 사이의 선은 줄의 테두리가 아니라 이름의 칸에서 시작하는 곧은 1px 선이다. 커넥터가 든 줄의 `···` 는 도구 목록 새로고침 · (키를 받는 커넥터면 API 키) · 연결 끊기 · 삭제(조직 앱은 보관), 스킬만 든 줄은 열기 · 보관 / 삭제다. 내 연결 · 에이전트 계정 · 허용한 권한은 앱마다의 상세(커넥터 줄을 펼친 자리와 권한 탭)에서 다룬다. 옛 `/apps/connections` 는 `/apps/mine` 으로 보낸다. 스토어(`?view=store`)는 같은 위 줄에 옛 스토어의 앱 · 커넥터 카드와 스킬의 탐색을 쓴다 |
| `/apps/installed/[id]` | 설치한 앱 하나(2026-11-17). 스토어 · 커넥터 카탈로그 · 조직 앱의 상세가 없는 앱(붙여 넣은 매니페스트)과 슬러그를 모르는 커넥터 연결의 앱 상세: 「커넥터」 줄을 펼친 자리의 조직 연결 · 내 연결, 「권한」 탭의 허용한 권한 · 「권한 관리」 · 에이전트 계정(조직 소유자). 앱 화면의 「커넥터 열기」가 여기로 온다 |
| `/customize/defaults` | 사용자 지정 › 기본 앱(탭, 2026-11-17 에 「앱」에서 옮겼다, 옛 `/apps/defaults` 는 `redirects` 가 보낸다) |
| `/apps/org/[id]` | 조직 앱 하나(2026-11-16): 앱 상세의 한 모양(아래)에 「커넥터」(소유자에게만 「커넥터 연결하기」, 이으면 연결 상태) · 「스킬」(누르면 스킬 편집기, 머리의 「스킬 추가」는 스킬 만들기 창 · 업로드 화면에 이 앱의 번호를 싣는다) · `···` 의 「보관」(만든 사람과 소유자) · 오른쪽 칸의 만든 곳(우리 조직 · 내가 만듦) · 안전과 접근 · 인증 · 만든 날 |
| `/apps/connectors/[slug]` | 커넥터 상세(옛 `/customize/connectors/[slug]`, 앱 상세의 한 모양). 주소 프레임 칸 · 동의 · 머리의 「조직에 설치하기」, 설치 뒤 「커넥터」 카드의 연결마다 줄(로그인이나 API 키로 연결, 여럿이면 `···` › 이름 바꾸기, 하나이고 안 붙었으면 줄을 펼쳐 상태 버전) · 머리의 「다른 계정 연결하기」, 「권한」 탭의 도구와 도구 권한. 옛 `/customize/connectors`(`?view=store` 면 스토어의 커넥터 갈래)와 상세는 `next.config.ts` 의 `redirects` 가 영구히 보낸다 |
| `/customize/github` | 사용자 지정 › 깃허브(「사용자 지정」의 처음, `/customize` 가 여기로 보낸다). 조직의 깃허브 앱 설치(소유자만 「설치하기」 · 「저장소 선택하기」 · 「연결 끊기」)와 설치가 닿는 저장소. 설치 콜백의 결과는 `?result=` 로 온다. 운영이 앱을 켜지 않았으면 그렇다고만 보인다 |
| `/apps/[slug]` | 스토어에 게시된 앱 하나(옛 `/apps/store/[slug]`). 앱 상세의 한 모양(2026-11-17, 실물 Claude 의 플러그인 상세, `apps/_components/detail/`): 「← 앱」 · 로고 · 이름 · 「만든 곳 · 한 줄 설명」 · `···`(링크 복사 · 앱 열기 · 권한 · 삭제) · 설치와 업데이트, 탭 개요(설명 · 해 볼 말 · 본문 칸의 「커넥터」 다음 「스킬」 · 오른쪽 칸의 만든 곳 · 안전과 접근 · 인증 · 분류 · 버전 · 게시일 · 「관련 앱」) · 권한(동의 · 「개발자에게 세션 보여 주기」, 기본 꺼짐, 7d-3) · 파일. `?then=open` 이면 설치한 뒤 열기로 간다. 조직 앱 · 커넥터 · 스토어의 독립 스킬 상세가 같은 모양을 쓴다 |
| `/apps/skills/[id]` · `/apps/skills/upload` · `/apps/skills/store/[id]` | 스킬 편집기(이동 경로의 「앱」은 스킬이 든 조직 앱으로 간다) · 스킬 업로드(`?app=` 의 조직 앱에 더한다, 없으면 스킬마다 조직 앱을 세운다) · 스토어의 독립 스킬 상세. 옛 `/customize/skills…` 는 `redirects` 가 보낸다(목록은 `/apps`, `?view=store` 면 스토어의 스킬 갈래) |
| (개발자 콘솔) | 앱을 올리고 내고 심사하는 화면과 창구는 콘솔(`apps/console`)로 옮겼다(7d). 앱 화면 위 탭 끝의 「개발자 콘솔」이 `NEXT_PUBLIC_CONSOLE_URL`(기본 3830)로 간다 |
| `/apps/open/[id]` | 딥링크 「앱 열기」(ChatGPT 의 `?open_in_app`). 설치했으면 첫 메시지(`?prompt=`)를 채운 새 세션 열기 화면, 아니면 스토어 상세로 보낸다. 주소만으로 세션을 열지 않는다 |
| `/inbox` | 호출한 사람의 받은편지함(앱의 알림 · 코디네이터의 보고 · 나를 멘션한 채널의 멘션, 2026-11-09). 읽음은 사람마다이고, 보고와 멘션에는 그 채널 · 스레드로 가는 「스레드 보기」 · 「채널 보기」가 붙어 누르면 읽음으로 적는다. 아이콘 줄의 「내 활동」 배지는 승인을 기다리는 요청과 읽지 않은 알림을 더한 수다(`activityBadge`) |
| `/drive` · `/drive/teams/[id]` · `/drive/projects/[id]` · `/drive/agents/[id]` · `/drive/agents/[id]/dm` | 조직 드라이브의 공용 · 팀 · 프로젝트 · 에이전트 · 다이렉트 메시지 공간. 드라이브 겹의 「에이전트 공간」 묶음에 배포마다 그 공간이(누구나 읽고 소유자만 쓴다. 소유자가 아니면 만들기 단추 없이 「조직 소유자만 파일을 업로드하고 만들 수 있어요.」), 「다이렉트 메시지」 묶음에 배포마다 들어온 사람과 그 배포의 공간이 선다(주소에 사람 번호가 없어 남의 DM 은 가리키지 못하고, 창구에 남의 번호를 실으면 404). 공간 맨 위의 `memory/` 는 「메모리」로 맨 앞에 선다(2026-11-06). 파일 칸의 「파일 업로드하기」(4MB 까지), 글 파일은 고치고(고칠 수 있는 사람에게만 「고치기」) 그림은 미리 보며, PDF · DOCX · PPTX · XLSX 는 출처 없는 미리 보기 프레임에서 보고(그리지 못하면 「받기」 안내) 그 밖은 「받기」, 내력의 버전을 누르면 그 버전을 따로 읽고 미리 본다. 파일 칸과 내용 칸은 테두리 상자 없이 콘텐츠 칸을 채운다. 주인 공간에 쓸 수 있는 사람은 파일의 「공유」로 다른 공간에 보기 · 고치기로 공유하고 거둔다. 공유받은 파일은 파일 나무 밑 「공유받은 파일」에 어느 공간에서 왔는지와 함께 서고, 주인 공간의 주소로 열린다. 채널의 「파일 및 링크」도 같은 칸이다. 연 파일은 주소(`?file=` · `&from=` · `&version=`)에 두고 서버가 그 파일과 내력을 읽는다. 「링크 붙여 넣기」는 주소(와 제목)를 링크 파일(`.link`)로 두고, 링크의 지금 버전은 열 수 있는 앱의 화면으로(여럿이면 처음에 「어느 앱으로 열까요?」와 「항상 이 앱으로 열기」, 연 뒤에는 「다른 앱으로 열기」), 앱이 없으면 창 안의 샌드박스 iframe 패널로 열며 「새 탭으로 열기」가 늘 선다(2026-11-06) |
| `GET` · `PUT` · `DELETE /api/drive/shares` | 파일 하나의 공유(`?space=<주인 공간>&path=`). 공유 화면(공유할 수 있는지 · 공유한 공간 · 선택할 수 있는 공간, 읽지 못하는 파일은 404) · 공유하기와 권한 바꾸기(`{ target, access }`, 주인 공간에 쓸 수 없으면 403 · 주인 공간 자신 400 · 볼 수 없는 공간 404) · 거두기(`&target=`). 공간의 목록(`GET /api/drive`)은 공유받은 줄에 `shared` 를, 메모리 파일에 frontmatter 의 `meta` 를, 파일 읽기는 `writable` 을 싣는다 |
| `/drive-preview` | 드라이브 문서의 미리 보기 프레임. 데이터 없는 정적 쪽이고 프록시를 지나지 않는다. `next.config.ts` 의 `headers` 가 CSP `sandbox allow-scripts` · `connect-src 'none'` 를 걸어 출처 없이 서고, 창(`FilePreview`)이 받기 창구에서 받은 바이트를 메시지로만 받는다 |
| `GET` · `POST /api/drive/raw` | 파일의 바이트. 받기(`?space=&path=[&version=]`, 판정 뒤 Supabase 면 60초짜리 서명한 주소로 302, 로컬이면 바이트. 그림만 `inline` 이고 나머지는 `attachment`, 늘 `nosniff` · 샌드박스 CSP)와 올리기(본문은 바이트, 형식은 `Content-Type`, `&baseVersion=`, 4MB 를 넘으면 413 · 같은 이름이면 409) |
| `POST /api/drive/open` | 링크 파일 하나를 연다(`?space=&path=`, 본문 `{ appId?, remember?, ask? }`). 커널의 `openDriveLink` 그대로 `none` · `choose` · `connect` · `failed`(이유의 글 `error`) · `opened`(화면)로 답한다. 읽지 못하는 파일 404 · 링크가 아닌 파일 400 |
| `GET /api/auth` · `POST /api/auth/login` · `POST /api/auth/logout` | 어느 인증 어댑터인지(로컬이면 시드 계정), 들어가기(세션 쿠키를 싣고 조직 쿠키를 삭제한다, 401 · Supabase 어댑터면 501), 나가기 |
| `GET /api/me` · `PUT /api/me/org` | 들어온 사람 · 지금 조직 · 속한 조직들(401 · 403 에 `reason`), 조직 바꾸기(구성원이 아닌 조직이면 403) |
| `POST /api/orgs` | 조직 만들기(12c). 세션만 본다(`asSignedIn`). 만든 사람이 소유자이고 조직 쿠키를 실어 옮긴다. 이름이 틀리면 400 |
| `GET /api/org/members` · `PATCH` · `DELETE /api/org/members/[userId]` | 구성원과 기다리는 초대(소유자에게만), 역할 바꾸기 · 제거하기. 소유자가 아니면 403, 마지막 소유자는 409 |
| `GET` · `PUT /api/org/share-policy` | 조직의 공유 설정(7단계). 구성원 누구나 읽고(`canChange` 는 소유자만 참) 소유자만 바꾼다(403). 막으면 그 조직의 공개 링크가 모두 걷히고, 그동안 공개 링크 켜기는 409 · `reason: "public-links-off"` 다 |
| `POST /api/org/invitations` · `DELETE …/[id]` | 초대 만들기(링크는 이 답에만 실린다, 같은 이메일에 기다리는 초대가 있으면 409) · 취소 |
| `GET /api/invitations/[token]` · `POST …/accept` · `POST …/account` | 링크의 미리 보기(로그인 없이, 틀린 토큰 404) · 받기(세션만 본다, 다른 이메일 403 · 취소 · 만료 · 이미 씀 410) · 링크에서 계정을 만들고 참여하기(로컬 어댑터만, 계정이 있으면 409 · Supabase 면 501) |
| `GET` · `POST /api/sessions` | 세션 목록(`?project=` · `?archived=1`, 호출한 사람의 DM 세션에 `dm: true`)과 첫 메시지로 세션 열기. `instanceId` 를 주면 그 배포와의 DM 에 잇거나 연다(`sendToDm`, 프로젝트를 주면 그 프로젝트의 스레드). 배포 없이 열면 400 이다(2026-11-08). 첫 메시지 화면(`NewSession`)은 주소의 `?instance=` 가 없으면 하모니에게 보낸다 |
| `GET` · `PATCH` · `DELETE /api/sessions/[id]` | 세션의 요약, 이름 · 보관 · 고정 바꾸기, 삭제하기. DM 의 스레드(2026-11-08): `GET` · `POST …/threads`(그 DM 의 스레드 · 사람이 제 DM 의 답에서 열기 `{ text, turn? }`, 볼 수 없는 DM · 남의 DM 은 404) · `POST …/done`(스레드의 「완료하기」, DM 에 알림만 붙인다, 남의 스레드는 404). 화면은 `components/dm/DmThreads`(본문의 `thread.open` 스레드 카드 · 답 아래 「답글 n개」와 「스레드에서 답하기」(대화 상자는 화면에 하나) · 머리의 「스레드 n」이 여는 사이드 패널: 내 답변 대기 중 · 진행 중 · 해결됨 · 스레드 화면의 「DM으로 돌아가기」 · 「완료하기」), 규칙과 창구의 모양(Effect Schema)은 `lib/dmThreads.ts` |
| `POST /api/sessions/[id]/messages` | 이어 말한다. 실행되는 턴이 있으면 대기열에 서고 `202 · queued` 다 |
| `POST /api/sessions/[id]/interrupt` | 실행되는 턴을 멈춘다 |
| `POST` · `DELETE /api/sessions/[id]/queue/[queueId]` | 대기열의 말을 지금 보내거나 뺀다 |
| `POST /api/sessions/[id]/permissions` | 승인의 답(허용 · 항상 허용 · 거부)을 넘긴다. 그 턴을 시작한 사람이 아니면 403 · `reason: "not-starter"`. DM 에서 더 넓은 자리에 쓰는 질문은 DM 을 연 사람만 답한다 |
| `POST /api/sessions/[id]/tasks/[taskId]/stop` | 백그라운드 작업 하나를 멈춘다(사이드 패널의 ■). 멈출 작업이 없으면 404 |
| `GET /api/sessions/[id]/events` | 이벤트를 SSE 로 흘린다. 줄의 `id` 가 이벤트의 턴이라 끊겼다 붙으면 그다음부터 받는다. 턴이 끝나도 닫지 않는다 |
| `GET /api/sessions/[id]/files` · `files/content` · `files/raw` | 작업 폴더의 나무, 파일의 글, 그림의 바이트 |
| `GET /api/mentions` | 입력칸의 `@` 로 선택할 파일 · 채널 · 앱(멘션한 사람이 읽고 볼 수 있는 것만, 앱은 `?instance=` 의 배포와의 DM 에서 끄지 않은 것). 선택한 것은 말의 `mentions` 로 가고 커널이 DM 에서만 싣는다. 입력칸은 DM · DM 스레드 · 첫 메시지 화면에서만 `@` 를 찾고, 후보는 서버가 그 화면의 값으로 읽어 넘긴다(`sessions/_lib/loadSession.ts` · `loadNewSession.ts`, 규칙은 `lib/mentions.ts`) |
| `GET` · `PUT /api/me/toggles` | 입력칸 「+」 메뉴의 커넥터 · 스킬(2026-11-11, 세 층 가운데 켜기). `GET ?instance=` 는 그 배포와의 DM 의 후보(조직이 설치한 것 모두)와 호출한 사람의 켜짐(주지 않으면 하모니), `PUT { instanceId, kind, id, on }` 은 호출한 사람이 그 배포와의 DM 에서 하나를 켜고 끈다. DM 을 열 수 없는 배포 · 설치하지 않은 앱 · 없는 스킬은 404. 끈 것은 그 배포의 DM 과 그 DM 의 스레드에만 걸린다. 메뉴는 DM · DM 스레드 · 첫 메시지 화면에만 서고(`components/composer/ToggleMenus` · `useToggles`, 후보는 서버가 읽어 넘기고 켜고 끄기는 `saveToggleAction` 이 먼저 그린다), 줄의 규칙은 `lib/toggles.ts` 다 |
| `/api/projects` · `/api/projects/[id]` | 프로젝트 목록 · 만들기(연 팀 `originTeamId` 는 선택이고, 없으면 코디네이터 에이전트를 꼭 줘야 한다. 코디네이터로 사람을 선택하거나 선택하지 않았는데 연 팀에 팀 코디네이터가 없으면 400), 프로젝트와 그 스레드 |
| `GET` · `POST /api/channels/[kind]/[id]` | 채널(`team` · `project`)의 본문과 메시지마다의 스레드(코디네이터의 줄 `lines` · 끝난 스레드 `done`), 코디네이터의 채널 세션(`channelSession`), 들어온 사람의 처지(`visibility` · `member` · `canJoin`), 본문에 말 남기기. 받는 이(호출한 에이전트 · 코디네이터의 채널 세션)는 커널이 선택한다. 볼 수 없는 채널은 404, 구성원이 아니면 말을 남기지 못해 403 · `reason: "not-member"` |
| `GET /api/channels/[kind]/[id]/changes` | 채널이 바뀌었다는 신호(SSE). 화면이 그린 값의 지문(`?since=`)과 지금 지문(본문 · 그 채널 공간 파일 · 계획 창구의 답)이 다를 때만 새 지문을 한 줄 보내고, 화면은 `router.refresh()` 로 서버가 다시 그리게 한다. 값은 싣지 않는다. 시계로 묻지 않고 그 조직의 「바뀌었음」 알림(커널의 `changeBus`, 운영은 Supabase Broadcast `lib/changeBus.ts`)이 올 때만 1초에 한 번까지 다시 짓고, 놓친 알림을 받쳐 60초마다 한 번 견준다. 15초마다 `: ping`. 볼 수 없는 채널도 404 의 지문으로 알린다. 흐름의 규칙은 `api/_lib/changeStream.ts` 다 |
| `GET /api/instances/[id]/runs/changes` | 배포의 실행 기록이 바뀌었다는 신호(SSE, 2026-11-12). 실행 기록 창구의 답으로 지문을 짓고(`api/_lib/runsDigest.ts`) 채널의 신호와 같은 흐름(`changeStream`)으로 알린다. 일정 · 웹훅이 실행한 실행이 「실행 기록」 탭에 따라 선다 |
| `GET /api/changes` | 셸 둘레(「내 활동」 배지 · 사이드바 목록 · 받은편지함)가 바뀌었다는 신호(SSE, 2026-11-12). 화면이 그린 값의 지문(`?since=`)과 지금 지문(세션 · 프로젝트 · 팀 · 배포 · 받은편지함 · 읽지 않은 알림 창구의 답)이 다를 때만 새 지문을 한 줄 보내고, 셸(`ShellLive`)은 `router.refresh()` 로 서버가 다시 그리게 한다. 값은 싣지 않는다. 채널의 신호와 같이 그 조직의 「바뀌었음」 알림이 올 때만 1초에 한 번까지 다시 짓고, 60초마다 한 번 견주며 15초마다 `: ping`. 알림은 채널에 닿는 쓰기와 팀 · 프로젝트 · 배포 · 알림의 쓰기에서 난다(`CHANNEL_WRITES`) |
| `POST /api/channels/[kind]/[id]/join` | 공개 채널에 들어온다(팀은 팀원, 프로젝트는 초대). 비공개 채널은 403 |
| `GET` · `PUT /api/channels/[kind]/[id]/toggles` | 채널의 켜기 설정(2026-11-11, 세 층 가운데 켜기). 조직이 설치한 커넥터 · 스킬과 이 채널의 켜짐, 호출한 사람이 바꿀 수 있는지(`editable`: 채널의 목적을 고칠 수 있는 사람)와 `PUT { kind, id, on }`. 볼 수 없는 채널 · 설치하지 않은 것 404, 고칠 수 없으면 403 · `reason: "not-member"`. 화면은 `components/apps/ChannelTogglePanel` 이고 팀 설정의 「설정」 탭과 프로젝트 채널 ⋮ 메뉴의 「연결」 창에 선다. 바꿀 수 없는 사람에게는 스위치가 읽기 전용이다(`lib/toggles.ts` 의 `menuRows`) |
| `GET` · `PUT /api/channels/[kind]/[id]/purpose` | 채널의 목적(200자)과 호출한 사람이 고칠 수 있는지(`editable`), 고치기. 적은 적 없는 지난 채널은 처음 읽을 때 `캔버스.md` 의 첫 단락이 옮겨진다. 볼 수 없는 채널 404 · 구성원이 아니면 403 · `reason: "not-member"` · 200자를 넘으면 400. 팀 · 프로젝트를 만드는 창구도 `purpose` 를 받는다 |
| `POST /api/threads/[id]/messages` | 스레드(뿌리 메시지)에 답한다. 호출한 에이전트의 세션을 잇거나 열고, 아무도 호출하지 않으면 마지막으로 호출한 이가 받는다(코디네이터면 채널 세션). 끝난 스레드면 다시 연다. 받는 이가 없으면 409, 구성원이 아니면 403 |
| `POST /api/threads/[id]/done` | 사람의 「완료하기」. 스레드를 끝내고 팀 코디네이터 · 코디네이터에게 알린다. 구성원이 아니면 403 · `reason: "not-member"`, 없는 스레드는 404 |
| `GET` · `POST /api/templates` · `GET` · `PATCH /api/templates/[id]` | 템플릿 목록과 만들기(`teamId` 면 팀을 뽑아, `content` 면 그대로), 템플릿과 버전의 내력 · 새 버전(어긋나면 409, 고칠 곳은 422 의 `issues`) |
| `GET /api/templates/[id]/diff` · `POST …/plan` | 두 버전의 차이(`?from=&to=`), 넣기 전의 계획(아무것도 만들지 않는다) |
| `GET` · `POST /api/templates/[id]/inject` | 넣을 조직과 사람, 넣기. 넣은 직후 팀원의 소개를 팀 채널에 그 배포의 메시지로 올린다(`introduceMembers`) |
| `GET /api/teams/[id]/template` · `POST …/template/projects` | 팀이 실행되는 템플릿(없으면 `null`), 그 프로젝트 템플릿으로 프로젝트 열기(템플릿이 없거나 팀 코디네이터가 없는 팀이면 409, 첫 메시지는 프로젝트 채널 본문에 서서 코디네이터의 채널 세션이 받고 `threadId` 는 그 메시지의 번호다) |
| `/api/agents` · `/api/agents/[id]` · `/api/agents/[id]/instances` · `/api/agents/[id]/sessions` | 정의 목록 · 만들기, 정의와 버전 내력과 배포 · 고치기(새 버전, 어긋나면 409), 배포 만들기, 그 정의의 세션 |
| `POST /api/deployments/[id]/run` | 배포를 지금 실행한다. 초기 메시지로 세션을 열고 수동 실행으로 남긴다. 배포의 실행이라 누른 사람의 DM 이 아니고(조직의 청중), 누른 사람은 첫 메시지의 보낸 이로 남아 승인한다 |
| `POST /api/deployments/[id]/hooks` | 배포를 실행하는 들어오는 웹훅. Standard Webhooks 서명을 받은 바이트 그대로 확인한다. 202 · 200(이미 받은 번호) · 401 · 409 · 413 · 422 |
| `POST /api/deployments/[id]/pause` · `unpause` · `archive` | 배포의 상태를 바꾼다(Managed Agents 와 같은 이름). 보관한 배포는 409. 팀 코디네이터 · 프로젝트의 코디네이터인 배포를 보관하면 409 와 맡은 채널(`channels`), 「먼저 다른 에이전트로 코디네이터를 바꿔 주세요」(`archiveRefusal`)이고 배포 카드가 그 글을 보인다 |
| `PATCH /api/deployments/[id]` · `POST …/secret` · `GET …/runs` | 웹훅이 오면 새 세션 · 마지막 세션 잇기 또는 배포가 가리키는 환경(없는 환경 404 · 보관한 환경 409), 웹훅 비밀 보기(`rotate` 면 새로), 실행 기록 |
| `GET` · `POST /api/deployments/[id]/computer` | 배포의 컴퓨터: 지금 환경 · 뜬 설정 · 맞는지(`drift`)와 바뀐 자리, 옮겨 갔으면 뜬 환경의 이름(`bootedFrom`). `{ action: "restart" }` 는 지금 환경의 설정으로 다시 띄운다(보관한 배포는 409) |
| `GET` · `POST /api/environments` · `GET` · `PATCH` · `DELETE /api/environments/[id]` · `POST …/archive` | 환경의 목록(기본 환경이 없으면 이때 선다)과 만들기, 하나(가리키는 배포와 함께) · 고치기 · 삭제하기, 보관. 검사에 걸리면 400 과 `issues`, 비밀을 바꿀 수 없는 사람(조직 소유자 · 만든 사람이 아님)이 비밀을 바꾸면 403, 비밀을 봉인할 키가 없으면 503, 답은 비밀의 이름 · 호스트 · 헤더만 싣고 상세는 `secretsEditable` 을 함께 싣는다. 보관한 환경 고치기 · 쓰는 환경과 기본 환경 삭제하기 · 기본 환경 보관은 409 |
| `GET` · `DELETE /api/github` · `GET /api/github/install` · `GET …/callback` · `GET …/repositories` · `POST …/webhook` | 조직의 깃허브 앱. 켜졌는지 · 고칠 수 있는지 · 설치, 풀기(소유자가 아니면 403), 깃허브의 설치 화면으로 303, 설치 콜백(붙이고 `/customize/github?result=` 로 303), 설치가 닿는 저장소, 깃허브의 웹훅(서명이 틀리면 401 · 앱이 꺼졌으면 404). 돌아가는 주소는 경로만 적는다 |
| `GET /api/deployments/[id]/app-events` · `PUT` · `DELETE …/app-events/[appId]` | 설치한 앱마다 보내는 이벤트와 이 배포의 구독(비밀은 싣지 않는다), 선택한 이벤트로 구독하기 · 바꾸기, 끊기 |
| `/api/instances` · `/api/instances/[id]/memory` | 배포 목록(첫 메시지 화면의 받는 이 · 사이드바의 다이렉트 메시지, 하모니는 `harmony: true`), 배포의 메모리와 버전(그 배포의 에이전트 공간과 호출한 사람과의 DM 공간 `memory/`, 2026-11-06) |
| `GET` · `POST /api/apps` · `GET` · `PATCH` · `DELETE /api/apps/[id]` | 설치한 앱의 목록(지금 가진 권한 `granted` · 로고 `logo` · 설치의 출처 `kind` 와 함께, 서버가 선 앱만)과 설치(매니페스트, 동의를 지나면 `{ manifest, granted }`), 앱 하나 · 커넥터로 세운 연결의 이름 고치기(`{ label }`, 앱 번호는 그대로, 커넥터의 앱이 아니면 404) · 삭제하기(그 앱의 이벤트 구독을 먼저 끊고 동의도 삭제한다) |
| `GET` · `POST /api/org-apps` · `GET` · `DELETE /api/org-apps/[id]` · `POST …/[id]/connector` | 조직 앱(2026-11-16): 목록(커넥터 없는 앱도, 줄마다 스킬 수 · `canArchive` · `canAttach`) · 만들기(`{ name }`, 구성원 누구나, 이름이 틀리면 400) · 하나(든 스킬의 줄 `skillRows`, 조직 앱이 아니면 404) · 보관(만든 사람과 소유자, 아니면 403) · 커넥터 잇기(`{ connector, values?, granted? }`, 소유자만 403 · 이미 있거나 보관했으면 409). 스킬 만들기(`POST /api/skills`)는 `appId`(JSON 칸 · multipart 칸)로 그 조직 앱에 더한다 |
| `GET` · `PUT /api/apps/[id]/tool-permissions` · `GET /api/tool-permissions` | 커넥터의 도구 권한(2026-11-08, 조직의 위 한계). 앱 하나의 정책 `policies`(정하지 않은 도구는 없다)와 `canManage`, `PUT { changes: [{ tool, policy? }] }` 로 고치기(`policy` 가 없으면 정하지 않은 상태로, 소유자가 아니면 403 · 설치하지 않은 앱 404 · 도구 이름이나 500줄 초과 400). 조직 모든 앱의 정책은 에이전트 화면이 읽는다. 화면은 `components/apps/ToolPermissions`(묶음 · 줄의 선택) |
| `GET` · `PUT /api/apps/[id]/grants` · `GET /api/apps/[id]/calls` | 동의 화면의 줄과 동의 고치기(거둔 권한은 그 자리에서 막힌다), 앱이 한 일(최근 100줄, 내용 없이 자리만) |
| `/api/apps/[id]/sessions/[sessionId]/memory` · `drive` · `notify` · `schedule` | 앱 API(9단계). 읽기 API 와 같은 키로 호출하고, 동의하지 않은 권한은 403 과 해요체 글 · `permission` 이다. 판정은 커널의 `app-api.ts` |
| `GET /api/inbox` · `PATCH /api/inbox/[id]` | 받은편지함(`?unread=1`), 알림 하나를 읽음으로 적기 |
| `GET /api/cron/tick` | 배포한 서버의 시계. Vercel Cron 이 매분 호출하고(`vercel.json`), 커널의 `tickClock` 이 배포의 일정을 실행해 실행한 수를 준다. `Authorization: Bearer <CRON_SECRET>` 을 시간이 일정하게 견주고, 틀리거나 서버에 비밀이 없으면 401 |
| `GET /api/developer/apps/[id]/records` | 개발자 기록. 실행 중의 키를 받지 않고, 앱이 쓰인 세션을 지금의 동의 범위로 늘 가명으로 준다 |
| `POST /api/apps/[id]/events/[subscriptionId]` | 앱 이벤트의 콜백. 구독의 비밀로 Standard Webhooks 서명을 확인한다. 200(challenge · 이미 받은 번호) · 202 · 401 · 409 · 410 · 413 · 422 |
| `GET /api/apps/[id]/resource` · `POST /api/apps/[id]/tools` | 앱 서버의 화면 프레임과 서버가 서명한 샌드박스 프록시 주소(`?session=` 이면 그 세션을 읽는 키도 주고 그 세션이 실행되는 환경의 앱 자격 증명으로 읽는다), 화면이 호출한 도구를 그 앱 서버로 넘기기(`stream: true` 면 진행과 답을 NDJSON 으로 흘리고, 창이 끊으면 함께 끊는다. `timeZone` 은 `openai/userLocation` 이 된다). 지켜지는 앱이 막히면(도구의 `securitySchemes` · 결과의 `mcp/www_authenticate` 도) 401 · 403 과 `connect: true`. `?drive=1` · `drive: true` 면 드라이브의 링크로 연 화면이라 호출한 사람의 연결만 싣는다(`linkOpenerConfig`) |
| `GET /api/apps/[id]/lists` | 화면이 묻는 앱 서버의 목록(`?kind=tools` · `resources` · `templates`, `?session=` 이면 그 세션이 실행되는 환경의 앱 자격 증명으로 읽는다). 도구는 화면이 호출할 수 있는 것만. `?drive=1` 이면 호출한 사람의 연결만 싣는다 |
| `GET /sandbox` | 화면의 샌드박스 프록시. 화면의 출처(`<이름>.sandbox.localhost`)로만 열리고 서명한 토큰의 CSP 를 머리로 건다. 그 출처의 다른 주소는 모두 이 라우트로 돌려 404 다(`next.config.ts`) |
| `POST /api/sessions/[id]/widgets/[toolUseId]/files` | 화면이 올린 파일(`uploadFile`). 세션의 `.attachments/` 에 두고 서버가 지은 번호를 돌려준다 |
| `GET /api/sessions/[id]/attachments` · `POST …/attachments/[fileId]/url` | 세션의 파일(말에 붙인 것과 화면이 올린 것), 그 파일 하나의 서명한 5분짜리 다운로드하기 주소 |
| `GET /api/files/[fileId]` | 서명한 다운로드하기 주소. 403(서명) · 410(때가 지남) · 404 |
| `GET /api/store/connectors` · `GET` · `POST /api/store/connectors/[slug]` | 스토어의 커넥터 탭(운영 카탈로그와 내 커넥터, 처음 호출할 때 카탈로그가 선다), 커넥터 하나(이 조직의 연결들 `connections`)와 스킬 없는 앱으로 설치(`values` 는 주소 프레임의 변수, `label` 을 주면 같은 커넥터의 연결을 하나 더 세우고 앱 번호는 커널이 지어 `appId` 로 돌려준다, 같은 이름이면 409). 남의 개발자 커넥터는 404 |
| `GET /api/store/apps` · `GET` · `POST /api/store/apps/[slug]` · `GET …/logo` | 스토어의 앱 탭(설치 수 · 설치했는지 · 새 버전 · 로고의 자리), 앱 하나와 설치 · 업데이트(`granted`). 같은 번호의 다른 앱이 있으면 409. 로고는 지금 버전의 그림을 샌드박스 CSP · `nosniff` 로 낸다(`?v=` 는 버전 번호) |
| `PUT /api/apps/[id]/key` | 설치한 앱에 API 키 넣기. 금고에 `token` 으로 봉인하고 답에 싣지 않는다 |
| `GET /api/apps/[id]/open` | 딥링크 「앱 열기」가 갈 곳(설치함 · 스토어 · 없음). 세션은 열지 않는다 |
| `GET` · `POST` · `DELETE /api/apps/[id]/oauth` | 앱의 OAuth 연결 상태(토큰은 싣지 않는다) · 연결하기(인가 주소를 돌려준다) · 연결 끊기(철회). 주인은 `holder`(`me` · `org` · `team:` · `project:`, 비우면 `org`)이고 맺을 수 없는 줄은 403 이다. `GET ?session=` 은 그 세션이 싣는 연결과 맺는 자리 |
| `GET /api/connections` | 연결을 모아 본다(`?for=me` · `?for=team:<번호>` · `?for=project:<번호>`). 볼 수 없는 채널은 404. 내 연결의 앱 줄에는 소유자에게만 `agents` 가 실린다 |
| `GET` · `POST` · `DELETE /api/apps/[id]/agents` | 배포의 에이전트 계정(2026-11-06): 배포마다의 등록 상태(소유자가 아니거나 받지 않는 앱이면 404) · 등록하기(`{ deploymentId }`)와 권한 확인(`action: "check"`, 앱이 지금 준 범위) · 거두기(`?deployment=`). 토큰은 싣지 않는다 |
| `GET /oauth/jwks.json` | 에이전트의 증서를 확인할 공개 키들(등록할 때 `jwks_uri` 로 건넨다). 사람의 쿠키 없이 들어온다 |
| `GET /api/apps/[id]/oauth/callback` | 인가 서버가 돌려보내는 콜백. 코드를 토큰으로 바꿔 금고에 두고, 누른 자리로 `?app-connect=<앱>:<결과>` 를 붙여 돌려보낸다 |
| `GET /oauth/client-metadata.json` | 이 창의 OAuth Client ID Metadata Document. 설치한 앱마다의 콜백을 적는다 |
| `GET /api/apps/[id]/sessions/[sessionId]/messages` | 읽기 API. `Authorization: Bearer <토큰>` 이 그 앱 · 그 세션의 것이어야 하고, 범위는 앱의 권한이 정한다 |
| `GET` · `POST /api/sessions/[id]/comments` · `GET …/comments/version` · `GET …/comments/changes`(SSE) · `PATCH` · `DELETE /api/comments/[threadId]` · `POST …/replies` · `PATCH …/[commentId]` | 앱 화면의 댓글(2026-11-09, 2a): 그 세션(`?widget=` 이면 그 화면)의 스레드(`?resolved=1` 이면 해결한 것도) · 그 세션 댓글의 버전(`{ version }`, 2026-11-11, 서버의 첫 읽기가 스레드와 함께 읽는다) · 그 세션 댓글이 바뀌었다는 신호(SSE, 2026-11-12, `?since=` 의 버전과 다를 때만 새 버전을 한 줄, 그 조직의 알림이 올 때만 다시 본다. `{ version, threads }` 를 싣는다. 창은 그대로 둔다) · 화면의 한 자리에 스레드 열기(`{ toolUseId, anchor, body }`) · 해결과 다시 열기(`{ resolved }`) · 스레드 삭제하기(연 사람만, 남이면 403) · 답하기 · 제 댓글 고치기(남의 것은 403). 볼 수 없는 세션은 404. 세션의 배포를 `@이름` 으로 멘션한 댓글은 그 세션에 말로 가고 턴의 답이 스레드에 선다(2b, 커널의 `widget-comment-calls.ts`) |
| `POST /api/sessions/[id]/widgets/[toolUseId]` | 화면이 세션에 하는 일(말 보내기 · 문맥 붙이기 · 화면 상태). 권한을 묻지 않는다 |
| `GET` · `POST /api/sessions/[id]/widgets/[toolUseId]/share` · `GET` · `DELETE /api/shares/[id]` · `/shared/[id]` | 앱 화면의 공유(2026-11-10, 3a): 내가 그 화면을 공유했는지(`{ share }`, 없으면 `null`) · 조직에 공유하기(`{ confirm? }`, DM · 비공개 채널은 확인 없이 409 · `reason: "needs-confirm"`, 프레임을 읽지 못하면 502, 1MB 를 넘으면 413) · 공유 하나와 그 화면의 샌드박스 프록시 주소(같은 조직의 누구나, DB 만 읽는다) · 끝내기(만든 사람과 소유자만, 남이면 403). 볼 수 없는 세션 · 다른 조직의 공유 · 만든 사람이 조직에서 빠진 공유는 404. 쪽은 앱 이름 · 「{이름} 님이 …에 공유했어요」 · 보기만 하는 화면(`SharedWidgetFrame`, 다리는 `sharedActions.ts`)이고, 프레임의 도구에 「공유」(`ShareWidget`)가 선다 |
| `POST` · `DELETE /api/shares/[id]/public` · `GET /api/public/shares/[token]` · `/p/[token]` | 공유의 공개 링크(2026-11-10, 3b): 켜기(`{ confirm? }`, 키는 이 답에만 싣는다, 켜져 있으면 새 키로 바꾼다, DM · 비공개 채널은 확인 없이 409) · 끄기(만든 사람과 소유자만, 남이면 403) · 로그인 없이 여는 창구(감싸지 않는다, 키의 해시가 공유와 조직을 정한다, 틀린 키 · 끈 링크 · 끝낸 공유는 404, `no-store` · `noindex` · `Referrer-Policy: no-referrer`, 프록시 주소의 부모는 Referer 가 아니라 창의 출처로 서명한다). 쪽은 셸 밖이고 프록시를 지나지 않으며(`/p/`), 앱 이름 · 「…에 공유한 모습이에요」 · 보기만 하는 화면만 선다(조직 · 사람 이름 없음). 대화 상자에서는 조직에 공유한 뒤 「공개 링크」 칸(`PublicLink`)이 선다 |
| `GET /api/shares` · `/drive/shares` | 조직의 공유 목록(2026-11-10, 5단계): 구성원 누구나 고친 때가 늦은 것부터 100줄까지 보고(`SharedList`, 볼 수 없는 대화(남의 DM · 비공개 채널)의 공유는 빠진다), 줄은 앱 이름(공유한 화면으로) · 「{이름} 님 · 날짜」 · 「공개 링크 켜짐」이다. 「대화 보기」는 그 세션을 볼 수 있는 사람에게만(창구가 번호를 싣지 않는다), 「공유 끝내기」는 만든 사람과 소유자에게만 서고 확인 창을 거친다. 드라이브 겹의 「공유한 화면」이 여기로 온다 |

주소는 `src/lib/paths.ts` 한 곳에서 만듭니다. 사이드바 메뉴의 정본도 그 파일의 `navigation` 이고, 어느 겹을 보일지는 `src/lib/nav.ts` 의
`layerOf` 가 주소로 정합니다(`docs/decisions/2026-11-05-사이드바는-조직-먼저-루트-메뉴와-팀-채널-DM-으로-짠다.md`).

## 화면의 자리

| 자리 | 무엇 |
|---|---|
| `(app)/_components` | 셸. 관문(`Gate`, `<Suspense>` 안에서 세션 · 소속을 보고 `/login` · `/welcome` 으로 보낸다), 사이드바 머리의 조직 이름(`OrgMenu`: 누르면 속한 조직들이 펼쳐지고, 선택하면 조직을 바꾸고 문서를 다시 읽는다, 끝의 「조직 만들기」는 `CreateOrgDialog`)과 겹으로 바뀌는 사이드바(`SideNav`: 맨 위 겹 `HomeLayer` · 들어간 겹 `DrillLayer`), 계정 메뉴(조직 바꾸기 · 로그아웃). 사이드바의 첫 묶음은 「다이렉트 메시지」이고 그 맨 위 줄이 하모니와의 DM 이다(`harmony`, 하모니가 없으면 서지 않는다, 2026-11-11). 그 아래로 다른 배포마다 한 줄, 다음에 「팀」 · 「프로젝트」가 선다. 「다이렉트 메시지」의 「+」(DM 만들기), 팀의 「팀원 추가」, 프로젝트의 「초대하기」는 배포된 에이전트 외에 「에이전트 배포하기」 대화 상자(`components/agents/DeployAgentDialog`: 조직의 에이전트나 템플릿 · 이름 · 환경)를 열어 그 자리에서 배포해 잇는다(2026-11-11). 배포를 모아 보는 화면은 없다. 하모니의 얼굴은 두 물방울 `components/harmony/HarmonyFace` 이고 그 DM 의 상태로 표정을 바꾸며(`sidebarMood`, 규칙은 `lib/harmonyFace.ts`), 목록이 오기 전에도 같은 얼굴이 막대와 함께 선다. 줄은 그 배포와 나의 DM 세션(대화 하나)으로 간다. 「최근 세션」 묶음은 걷었다(`sidebarSections`, 2026-11-08) |
| `(app)/teams/templates/_components` | 템플릿 목록 · 상세(탭마다 한 파일, 탭이 함께 쓰는 줄 상자 · 파일 편집기 · 일정 줄은 `TemplateParts`) · 넣기 마법사와 계획 보기(`PlanReview`) |
| `src/components/config` | Console 모양 상세의 조각: 화면 프레임(이동 경로 · 제목 · 번호 · 마지막 업데이트 · 만든 사람 · 단추, `DetailFrame`) · 「버전」과 「렌더링됨 · 원본」 줄(`VersionBar`) · 왼쪽 제목과 오른쪽 칸의 단락(`ConfigSection` · `ConfigField`). 에이전트 상세와 템플릿 상세가 함께 쓴다 |
| `src/components/channel` | 채널 화면(`ChannelScreen`)과 그 조각. 본문 · 파일 · 머리는 페이지의 서버 컴포넌트가 창구를 그대로 호출해 읽어 넘기고(`(app)/_lib/loadChannel.ts`), 바꾸기(말 남기기 · 답하기 · 완료 · 참여 · 팀원 더하기 · 고정)는 Server Action(`(app)/_lib/channelActions.ts`, 창구의 처리기를 그대로 호출하고 `refresh()`)이며, 그 뒤의 변화는 `useChannelLive` 가 받는 신호로 따라온다(`.claude/rules/data-fetching.md`): 머리와 탭 · 메시지 줄과 스레드 줄 · 서식 줄이 있는 입력칸(`@` 를 치면 구성원 에이전트 · 사람 · 채널에 없는 에이전트가 묶음마다 서는 블록 `MentionPopover` 가 적는 `@` 의 자리 위에 뜬다, ↑↓ · ↵ · Tab · Esc, 채널에 없는 에이전트는 「…에 추가할까요?」를 물은 뒤 팀원으로 더한다. 순서의 규칙은 `lib/channel.ts` 의 `mentionSuggestions`) · 스레드 칸(팀원과 코디네이터의 자기 스레드(2026-11-11)는 그 세션의 대화를 `Transcript` 로, 팀 코디네이터 · 코디네이터가 채널 세션에서 받은 말과 답은 메시지 줄로 그리고 「완료하기」와 끝난 한 줄 「완료 · …」를 둔다) · 「메모리」 탭(그 채널 공간의 `memory/`: MEMORY.md 와 이름 · 설명으로 서는 메모리 파일, `MemoryTab`, 2026-11-06) · 채널의 목적(만들 때의 `PurposeInput`, 팀 정보 · 「프로젝트 설정」 창의 `PurposeField`). 채널의 창(팀 정보 `?details=` · 참여자 `?people=1` · 프로젝트 설정 `?settings=1` · 연결 `?connections=1`)은 주소에 두고 서버가 연 창의 값만 읽는다(`(app)/_lib/loadChannelDialogs.ts`) · 머리의 「팀 코디네이터」 · 「코디네이터」(`ChannelSessionLink`, 채널 세션 하나로 간다, 읽어 주는 이름은 「… 세션 열기」). 메모리(`memory/`)와 지난 요약의 층(`.channel/`)은 본문의 파일 카드로 세우지 않는다. 공개 범위 선택하기(`VisibilityChoice`)와 구성원이 아닌 사람의 입력칸 자리(`JoinBar`, 12b, 그 자리에는 「완료하기」도 서지 않는다) |
| `src/components/transcript` | 대화의 줄(말 · 답 · 도구 호출 · 승인 카드 · 바뀐 파일 · 백그라운드 칩 · 대기열 · 실행되는 중)과 답글(발췌). 남이 시작한 턴의 승인 카드는 단추 없이 기다리는 중으로 선다(`approvalSide`, 12b). DM 의 에이전트가 더 넓은 자리에 쓰려 해서 묻는 카드는 그 자리의 이름과 「다른 사람도 볼 수 있는 자리예요.」를 세우고 「항상 허용」을 두지 않는다(`data-widening`). 「항상 허용」은 질문에 받을 규칙이 실렸을 때만 서고, 단추 위에 적힐 규칙의 글을 보인다(`lib/permissionRules.ts` 의 `alwaysAllowNote`, 2026-11-11). 에이전트가 전한 말은 보낸 이의 이름(「카피가 전했어요」)을, 사람이 채널에서 남겨 채널 세션에 온 말은 남긴 사람의 이름을 단다. 접힌 도구 호출 묶음은 종류별 요약과 줄 수를 적는다(`CallsGroup`) |
| `src/components/composer` | 입력칸과 그 메뉴(모델 · 노력 · 권한 방식 · 「+」 · 문맥 고리). DM 의 「+」 메뉴는 「앱 ▸」 하나에 둘러보기 · 관리와 앱마다 스위치를, 켜진 앱 아래에 그 앱의 스킬 스위치를 두고, 스위치를 눌러도 닫히지 않는다(`ToggleMenus`) |
| `src/components/session` | 세션 머리(제목 메뉴 · 레일과 사이드 패널 단추)와 입력칸이 선택한 값의 저장 |
| `src/components/apps` | 대화 안의 앱 화면. 다른 출처의 샌드박스 프록시 안에 MCP Apps 다리와 `window.openai` 흉내를 함께 주고(`WidgetFrame` · `widgetActions`), 사이드 패널 · 크게 보기 · 작은 창은 세션의 콘텐츠 칸 전체를 감싼 무대의 층(`WidgetStage`)에 띄운다. 사이드 패널에는 빈 자리(`StagePanelSlot`)만 두고 화면은 층에서 그 사각형 위에 서며, 프레임의 도구(`FrameTools`)는 어느 자리에서나 같다(2026-11-09). 대화 안의 화면도 층에 서고 대화에는 높이를 잡은 빈 자리만 남아, 대화 · 사이드 패널 · 크게 보기 · 작은 창 사이를 오가도 iframe 이 다시 뜨지 않는다. 층의 화면은 매 프레임 빈 자리 위로 옮겨지고 대화의 스크롤러 밖은 잘려 나가며, 화면 위의 휠과 화면 안의 `scrollIntoView` 는 가두는 칸을 거쳐 대화를 굴린다(2026-11-11, `useInlineSlot`, 계산은 `lib/widgetSlot.ts`. e2e 는 화면을 층에서 찾는다: `e2e/helpers.ts` 의 `appWidgets`). 대화 안의 화면은 답이 온 뒤 화면 위 한 줄(`app-widget-tools`, 「{앱} 도구」)에 같은 도구를 세우고 댓글 층도 화면에 겹친다(2026-11-10, 4단계). 화면 댓글(2a): 프레임의 댓글 단추를 켜면 화면에 심은 `COMMENT_SHIM` 이 누름과 선택한 글을 고정점으로 보내고 핀을 화면 안에 세우며, 층(`WidgetComments` 의 `CommentLayer`)이 「댓글」 목록 · 새 댓글 칸 · 스레드 칸 · 「댓글 n개 더 보기」을 띄운다. 상태는 무대의 `useWidgetComments` 가 세션 하나로 든다. 스레드는 서버가 세션 화면과 함께 읽어 넘기고(`sessions/_lib/loadComments.ts`), 바꾸기는 Server Action 이다(`(app)/_lib/commentActions.ts`, 2026-11-12). 탭이 보이고 화면이 하나라도 서 있으면 그 세션의 댓글 신호(SSE, `GET /api/sessions/[id]/comments/changes`)를 받고(댓글 모드를 켠 동안만), 신호가 스레드 줄째 와서 다른 사람의 댓글과 답을 새로고침 없이 세운다(2026-11-12, 시계로 묻던 4초 폴링을 대신한다. 구독 판정과 답 기다리기는 `lib/commentLive.ts`). 무대가 세션의 배포 이름과 실행되는 중인지(`agent`)를 받으면 댓글 칸이 `@` 뒤에 그 이름을 채우고, 멘션한 스레드에 「…가 답하는 중이에요」를, 턴이 끝나고 기한(`ANSWER_WAIT_MS`) 안에 답이 달리지 않으면 「…가 답하지 못했어요」를 세우며(`useAnswerWait` · `answerState`), 답은 「{에이전트} · {이름} 님이 호출해서」로 선다(2b). 크게 보기는 대화 칸부터 오른쪽 사이드 패널까지 덮고 입력칸(`StageDock`)만 그 위에 뜨며, 작은 창은 대화 칸(`StagePane`)의 오른쪽 아래에 서고, 층에서 잰 높이가 화면의 `maxHeight` 다. 모달과 파일 선택하기는 대화 상자에 띄운다. 문서는 한 번만 짓고 바뀐 값은 메시지로 보낸다(`frameSync`). 앱의 권한 동의(`AppConsent`, 다른 화면이 끼워 쓴다)와 설치한 앱의 권한 대화 상자(`AppPermissionsDialog`), 앱의 OAuth 연결 상태와 단추(`AppConnection`, 앱 목록과 띄우지 못한 앱 화면에 끼운다, 범위가 모자란 도구가 있으면 연결됨 옆에 「권한 더 받기」)도 여기 있다. ChatGPT 의 칸: 화면 하나의 번호(`openai/widgetSessionId`), 도구가 연결을 청하면 화면 아래의 `WidgetConnection`, 바깥 링크의 확인(`LinkConfirm`, `redirect_domains` 밖일 때), 크게 볼 때의 「앱에서 열기」(`setOpenInAppUrl`)와 화면 안의 이동을 되돌리는 「뒤로」. 화면 안의 기록은 흉내가 들고 창이 제 기록에 비춘다(`frameHistory`). 세션 없는 무대(`WidgetStage` 에 세션을 주지 않음)는 드라이브의 링크를 연 화면이다. 세션에 하는 일은 하지 않고, 연결이 필요하면 「내 연결」로 보낸다(`drive/LinkView`) |
| `src/components/inbox` | 받은편지함의 목록(`InboxList`). `/inbox` 가 서버에서 읽어 값으로 넘기고, 읽음 표시는 Server Action 이다. 지금은 `/inbox` 가 홀로 끼우고, 메뉴의 자리가 정해지면 그 자리에 끼운다 |
| `src/components/ai-elements` | AI Elements(shadcn 레지스트리)에서 옮긴 조각. 원본의 이름과 짜임을 두고 `@os-playground/ui`(Base UI) 위로 옮긴 사본이라, 바꾼 것은 파일 머리에 적는다. 지금은 「브라우저」 사이드 패널이 쓰는 Web Preview 하나다 |
| `src/components/panels` | 오른쪽 칸. 연 사이드 패널이 없으면 세션 레일(「세션 정보」: 환경 · 컨텍스트 · 커넥터 · 결과물. 환경 줄은 세션이 실행된 환경의 이름과, 배포의 세션이면 컴퓨터를 띄운 때와 그 뒤 다른 설정으로 다시 띄웠는지. 설정의 지문은 세우지 않는다)이 서고, 사이드 패널(변경 사항 · 파일 · 계획 · 백그라운드 작업 · 이벤트 · 브라우저)을 열면 레일 대신 사이드 패널들이 위아래로 나뉘어 선다. 레일과 사이드 패널은 `ChatSplit` 의 같은 칸을 번갈아 써서 대화가 다시 서지 않는다. 백그라운드 작업 사이드 패널에서 하위 에이전트 줄을 누르면 사이드 패널 안에서 그 에이전트의 대화(`SubagentPage`)로 한 겹 들어간다 |
| `src/lib` | 화면에 서는 수의 모양(걸린 시간 · 컨텍스트의 막대와 범례 · 백그라운드 칩과 작업 아코디언의 글 · 줄 수) · 입력칸의 규칙 · 패치 읽기 · 세션 API 호출하기. 순수 함수는 테스트가 함께 있다 |

## 지키는 것

- ⚠ **사람이 호출하는 창구는 모두 `asPerson`(`src/app/api/_lib/kernel.ts`)으로 감쌉니다.** 관문이 세션 → 조직 소속을 판정하고(401 · 403), 받은 설정
  (`kernel`)을 커널 함수마다 넘깁니다. 아직 조직이 없을 수 있는 길(조직 만들기 · 초대 받기)만 세션만 보는 `asSignedIn` 으로 감쌉니다(12c). 사람의 쿠키 없이 들어오는 창구(웹훅 · 앱 이벤트 · 앱 API · 다운로드하기 · CIMD · 시계)는 감싸지 않고 줄 · 서명이
  조직을 정합니다. 새 창구를 더하면 둘 가운데 어느 쪽인지부터 정합니다
  (`docs/decisions/2026-11-05-행위자는-요청마다-경계에서-넘기고-조직은-쿠키에-둔다.md`).
- ⚠ **화면의 문은 셋입니다.** 프록시(`src/proxy.ts`)는 세션 쿠키가 있는지만 보고 `/login?next=` 로 보내며 창구 · 로그인 · 샌드박스 출처는 지나지
  않습니다. 셸의 `Gate` 가 서명 · 소속을, 창구마다의 관문이 다시 같은 것을 봅니다. 조직은 쿠키(`os-org`)에 두고 주소에 두지 않습니다.
- 인증 어댑터는 `AUTH_ADAPTER` 로 고릅니다(개발은 로컬, 프로덕션은 Supabase). 서버가 뜰 때 `instrumentation.ts` 가 로컬 어댑터면 시드(조직 둘 ·
  계정 셋)를 세우므로 `npm run dev` 는 로그인 화면의 「나로 들어가기」로 바로 들어갑니다. Supabase 어댑터면 로그인 창구가 공개 키
  (`SUPABASE_PUBLISHABLE_KEY`)로 Supabase Auth 에 들어가 `sb-<ref>-auth-token` 쿠키를 싣고, 프록시가 끝난 토큰을 새로 고칩니다(`src/lib/supabase.ts`).
- ⚠ **화면의 「배포」는 코드의 인스턴스(고용)입니다.** Managed Agents 의 배포처럼 버전 · 초기 메시지 · 예산 · 트리거를 갖고, 홈 폴더와 메모리를 더 갖습니다.
- 서버가 뜰 때 `src/instrumentation.ts` 가 커널에 DB 를 넣습니다. `DATABASE_URL` 이 있으면 Postgres, 없으면 `.sessions/ledger` 입니다.
  주소의 모양이 틀렸거나 Vercel 에서 주소가 없으면 이유를 적고 멈춥니다(`chooseLedger`). 배포한 창은 앱 롤 `shell_app` 으로 붙습니다.
  드라이브의 바이트 저장소도 그때 고릅니다(개발은 `.sessions/bytes`, 프로덕션은 Supabase Storage, e2e 는 `DRIVE_BYTES=local`).
- ⚠ **배포의 일정은 같은 파일이 서버 안에서 30초마다 깨웁니다(로컬 개발용).** 배포한 서버는 함수가 잠들므로 Vercel Cron 이 매분
  `/api/cron/tick` 을 부릅니다(`vercel.json`, 프로젝트의 환경 변수 `CRON_SECRET` 이 있어야 열린다). 둘이 함께 실행돼도 DB 가 실행을 먼저
  잡아 세션은 하나입니다. Hobby 플랜의 cron 은 하루 한 번 · 한 시간 안의 아무 때라 매분 일정은 Pro 이상에서 돕니다(`docs/findings.md`).
  `KERNEL_SCHEDULER=off` 면 서버 안의 시계는 실행하지 않습니다.
- ⚠ **`KERNEL_DURABLE=workflow` 이면 실물 턴을 Workflow 의 실행으로 넘깁니다**(`src/workflows/session-turn.ts`, 단계는 `steps.ts`).
  `instrumentation.ts` 가 커널에 `start()` · `resumeHook()` 포트를 넣고, `next.config.ts` 의 `withWorkflow` 가 `src/app/.well-known/workflow` 에 단계의 창구를
  짓습니다(커밋하지 않는다). 프록시는 그 창구를 지나지 않습니다. 워크플로의 몸에는 Node 모듈을 들이지 않고, 커널은 단계의 몸 안에서만 불러옵니다.
- ⚠ **화면의 글과 자리는 실물 앱의 화면 사진을 따릅니다.** 사진으로 확인하지 못한 글은 `docs/findings.md` 에 추측으로 적습니다.
- ⚠ **문장 안에서 사람(조직의 구성원)은 「{이름} 님」으로 호출하고 조사는 「님」에 붙입니다**(「주환 님이 스레드를 완료했어요」 · 「나 님의 승인을 기다리고 있어요.」 · 「완료 · 주환 님」).
  에이전트(배포)의 이름에는 님을 붙이지 않고 받침에 맞는 조사를 씁니다(「카피가 전했어요」). 이름만 서는 칸(구성원 목록 · 얼굴 옆 이름)과 들어온 사람
  자신을 가리키는 글(「나로 들어가기」)에는 붙이지 않습니다. 호출하는 법은 `@os-playground/session` 의 `personName` · `subjectOf` 입니다.
- 셸의 생김새는 `@os-playground/blocks/app-shell` 이 갖고 `layout="full"` 입니다. 화면마다 제 머리를 갖고 사이드바
  여닫기 단추도 그 머리에 둡니다. 대화와 사이드 패널은 `ChatSplit` 으로 나눕니다.
- 화면은 이벤트만 보고 그립니다. 세션의 규칙(무엇이 한 답인지, 언제 기다리는지)은 `packages/session` 의 `reduce` 가 갖고,
  여기서는 그 상태를 줄로 옮기기만 합니다.
- ⚠ **블록 `ToolCalls` 의 머리 글(`labels.count`)은 글자만 받습니다.** 접힌 묶음의 초록 · 빨강 줄 수를 넣으려고 묶음의 머리는
  `CallsGroup` 이 블록과 같은 모양으로 그리고, 펴면 서는 줄만 블록의 `ToolCallRow` 를 씁니다. 블록의 머리가 바뀌면 함께 맞춥니다.
- `cacheComponents` 를 켜 두었습니다. 요청 시점 값(`usePathname()` · 쿠키 · `params`)은 `<Suspense>` 안쪽에서만 읽습니다.
- ⚠ **넣은 팀원의 소개는 넣기 창구가 넣은 직후에 올립니다.** 화면이 따로 올리면 넣기와 올리기 사이에 창이 닫혀 소개 없는 팀이 남을 수 있고,
  아무 글이나 배포의 이름으로 올리는 창구를 열어야 하기 때문입니다. 글은 `src/lib/templates.ts` 의 `introductionText` 가 짓습니다.
- ⚠ **앱 화면은 창과 다른 출처에 섭니다.** 프레임은 `WIDGET_SANDBOX_ORIGIN`(기본 `http://{label}.sandbox.localhost:{port}`)이고 빌드할 때
  읽힙니다. 창은 화면의 출처에서 온 메시지만 듣고 그 출처로만 보냅니다(`docs/decisions/2026-11-05-화면은-앱마다-다른-하위-도메인의-샌드박스-프록시에-선다.md`).
- e2e 는 커널을 녹화 재생(`KERNEL_MODE=replay` · `KERNEL_REPLAY_SPEED=0`)으로 띄웁니다. 실물 모델을 호출하는 e2e 는 두지 않습니다. 첫 메시지에 맞는 테이프(`recordings/<이름>/`)가 모델만 대신 답하고 도구는 진짜로 실행되며, 그 시나리오의 모델 · 권한 방식으로 돕니다(2026-11-09). 테이프가 없는 말은 「이 말의 테이프가 없어요」로 멈추고, 옛 이벤트 녹화는 창에서 재생하지 않습니다(2026-11-11).
  본보기 앱(`examples/sample-app`)도 함께 띄우고, 그 포트는 `E2E_PORT` 에 19 를 더한 자리입니다(`e2e/ports.ts`). 금고의 키는 e2e 만 쓰는
  고정 키를 넘깁니다. OAuth e2e(`app-oauth.spec.ts`)는 앱 번호 `sample-todo` 를 지켜지는 자리로 다시 설치하므로, 다른 e2e 가 모두 끝난 뒤
  따로 선 프로젝트(`oauth`)로 돕니다. 시계 창구의 `CRON_SECRET` 도 e2e 만 쓰는 값을 넘깁니다(`e2e/secrets.ts`). 설치한 앱은 세션 · 배포처럼
  작업 트리의 DB(`.sessions/ledger`)에 쌓이므로 앱을 쓰는 e2e 는 그 앱을 먼저 다시 설치합니다.
  개발자가 앱을 내고 스토어에서 설치하는 길은 콘솔의 e2e 가 창을 함께 띄워 잽니다(`apps/console/e2e`). 두 e2e 는 창을 함께 빌드하므로 하나씩 실행합니다.
  ⚠ e2e 는 로그인한 상태로 돕니다. 맨 앞의 `setup` 프로젝트(`e2e/auth.setup.ts`)가 「나」(김지수)로 들어가 상태 파일을 두고 나머지가 그 상태로 실행되며,
  서버에는 `AUTH_ADAPTER=local` 과 e2e 만 쓰는 `AUTH_SECRET` 을 넘깁니다. 조직을 바꾸는 e2e 와 다른 사람(「동료」, 이서연)으로 보는 e2e 는 제 브라우저 문맥을 새로 엽니다(`orgs.spec.ts` · `channel-access.spec.ts`).
  세션 기록은 실행마다 쌓이므로 단언은 그 테스트가 연 세션의 주소로 좁힙니다.
