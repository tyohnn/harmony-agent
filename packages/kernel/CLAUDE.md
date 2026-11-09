# kernel

Agent SDK 어댑터입니다. 실물 세션과 녹취 재생이 같은 사건(`@os-playground/session` 의 `SessionEvent`)을 같은 차례로 냅니다.

| 파일 | 맡는 것 |
|---|---|
| `config.ts` | 프로세스의 설정(`kernelEnv`: 환경 변수 `KERNEL_MODE` · `KERNEL_MODEL` · `KERNEL_REPLAY_SPEED` · 열쇠, SDK 에 넘길 환경, 장부. 실행기 어댑터를 고르는 `KERNEL_RUNNER` 는 `runner/local.ts` 가 읽는다)과 한 번 부르는 설정(`kernelFor`: + 조직 · 부르는 쪽). 사람 없이 도는 길의 설정(`systemKernel` · 장부의 줄로 조직을 찾는 `kernelForRow` · 조직마다 도는 `eachTenant`), 부른 사람(`personOf`), 로컬 조직의 소유자(`localConfig`, 테스트). 장부는 `installStore`, 바이트 저장소는 `installByteStore` 로 넣고 안 넣으면 메모리 구현이다. 주인의 줄만 싣는 부름(`credentialHolderOnly`, 드라이브의 링크)은 조직 공개 줄로 내려가지 않는다 |
| `auth/cookies.ts` | 세션 · 조직 쿠키의 이름과 `Set-Cookie` 글, 쿠키를 읽는 창(`CookieJar`). 프록시가 읽는 가벼운 하위 경로(`@os-playground/kernel/auth/cookies`)다 |
| `auth/local.ts` · `password.ts` | 로컬 어댑터: 장부의 계정 · scrypt 해시 · HMAC 으로 서명한 httpOnly 세션 쿠키(7일). 비밀은 `AUTH_SECRET`, 개발에서만 `.sessions/auth.key` |
| `auth/supabase.ts` | Supabase 어댑터: `@supabase/ssr` 의 세션 쿠키(`sb-<ref>-auth-token`, 나뉜 쿠키 · `base64-`)의 접근 토큰을 JWKS 로 확인한다(ES256 · RS256 · `iss` · `aud` · `role` · `exp` · `sub`). 원격에는 붙지 않고 단위 테스트로 잰다 |
| `auth/gate.ts` | 인증 포트와 관문. 어댑터 고르기(`AUTH_ADAPTER`, Vercel 에서는 로컬 어댑터를 켜지 않는다) · 세션 → 조직 소속(`gate`, 도메인의 `admit`) · 조직 바꾸기(`chooseTenant`) · 조직 쿠키(`orgCookie`) · 세션의 사람과 이메일(`whoIs`, 아직 조직이 없는 길이 쓴다) · 들어가기와 나가기 · 서버가 뜰 때의 준비(`prepareAuth`) |
| `auth/seed.ts` · `demo/seed.ts` | 로컬 어댑터의 시드: Playground · 이웃 조직과 김지수(나) · 이서연(동료, Playground 의 구성원, 12b) · 박민준(이웃) 계정(비밀번호는 로컬 개발용). 조직은 소유자의 차례에 `foundTenant` 로 세운다. 다시 세우면 번호가 같은 계정과 구성원의 이름을 시드대로 고친다. 개발 서버의 데모 조직(`demo/seed.ts` 의 `seedDemo`, 재료는 `demo/campline.ts`)은 Playground 를 캠핑 브랜드 「캠프라인」으로 채운다: 사람 둘을 더하고 마케팅 팀을 템플릿 넣기로 세우며 프로젝트 둘 · 팀 둘 · 드라이브 문서와 메모리 · 채널의 사람 말을 화면과 같은 커널 함수로 만든다. 세션은 열지 않고 「마케팅」 팀이 있으면 건너뛰며, 부를지는 창이 정한다 |
| `auth/invite.ts` · `auth/login-origin.ts` | 초대 링크에서 계정을 만들고 참여하기(`signUpForInvitation`, 12c, 로컬 어댑터만). 초대받은 이메일 그대로 계정을 세우고 세션 · 조직 쿠키를 함께 돌려준다. 그 이메일의 계정이 있으면 만들지 않는다. `login-origin.ts` 는 세션 쿠키를 싣는 창구(로그인 · 초대 계정 만들기)가 다른 사이트에서 온 요청을 거절하는 판정(`crossSiteLogin`, 로그인 CSRF). JSON 본문 · 같은 호스트의 Origin · 같은 출처의 `Sec-Fetch-Site` 를 본다 |
| `organizations.ts` · `harmony.ts` · `managed.ts` · `dm.ts` | 조직 만들기 · 초대 · 구성원 빼기와 역할(12c). 조직이 처음 설 때 필요한 것(조직 · 소유자 · 기본 환경 · 하모니, `foundTenant`) · 조직 만들기 · 구성원 화면(`membersPage`) · 초대(토큰은 한 번만 돌려주고 SHA-256 해시만 적는다) · 링크의 미리 보기 · 받기 · 취소 · 빼기와 역할(`changeMember`). 판정은 도메인의 `organization.ts`. 하모니(2026-11-08): 조직마다 하나인 하모니의 배포 찾기(`harmonyOf`)와 고용(`ensureHarmony`, `foundTenant` 만 부르고 홈을 펼치지 않는다). 그 배포가 운영이 관리하는 것인지(`isManagedDeployment`, 커널의 다른 모듈을 부르지 않는다). 조직이 정의를 고치거나(`updateAgent`: `managed` · `forged`) 하모니의 정의로 고용하거나(`hire`) 하모니의 배포의 상태 · 웹훅 대상 · 환경을 바꾸거나 웹훅 비밀 · 앱 이벤트 구독을 열거나 팀 · 프로젝트에 넣으면(`managed`) 거절한다. 조직이 만드는 정의의 관리 표시는 떼고 적는다(`createAgent`). DM 은 (배포, 사람)마다 대화 하나다(`dm.ts`): 부른 사람이 연 보관하지 않은 DM 세션 찾기(`dmSessionOf`, 머리의 `dm: true`) · 있으면 잇고 없으면 열기(`sendToDm`). DM 세션의 재생은 채널 세션처럼 차례마다 녹취를 찾는다. DM 스레드(`dm-threads.ts`, 2026-11-08): DM 과 같은 배포 · 같은 사람 · 같은 자리의 세션(머리의 `dmThread`)이고, 사람은 제 DM 의 답에서(`openDmThread`), 에이전트는 시스템 도구 `dm.thread`(`system-tools/dm.ts`, DM 세션에만)로 연다. 끝남은 사건에서 읽고(`threadDone`), 에이전트가 `thread.done` 으로 끝낸 차례가 지나면 DM 에 `channel.noted` 를 붙여 쉬던 DM 을 `DM_WAKE_TEXT` 로 깨우며(`recordDmThreadTurn` · `wakeDmOnNotes`), 사람의 「완료하기」(`completeDmThread`)는 알림만 붙인다. DM 과 스레드의 브리핑은 `dmBriefingFor` 다. 멘션(`mention-context.ts`, 2026-11-08): 사람이 `@` 로 고른 파일 · 채널 · 앱을 DM · DM 스레드에서만 그 사람의 자격으로 읽어 그 차례의 모델 입력 앞에 붙이고(`mentionContext`, 읽은 글은 사건에 적지 않는다), 고른 앱만 곧바로 싣고 나머지 앱은 도구 검색 뒤로 미룬다(`app-turn.ts` 의 `alwaysLoadOf`). 입력칸의 `@` 후보는 부른 사람의 드라이브 API · 채널 판정으로 고른다(`mentionCandidates`) |
| `access.ts` | 보는 판정의 재료(12b): 조직의 명부(`rosterOf`) · 세션이 선 자리(`seatOf`: 스레드의 채널 · 채널 세션의 채널 · 옛 프로젝트의 채널) · 그 세션의 청중(`audienceOfSession`) · 시스템 도구와 드라이브 API 가 쓰는 세션의 범위(`rangeOfSession`) · 볼 수 있는 세션만 남기기(`visibleRecords`) |
| `channel-purpose.ts` | 채널의 목적(2026-11-06). 장부의 그 채널 줄에서 읽고, 적은 적 없는 지난 채널은 처음 읽을 때 그 채널 공간의 `캔버스.md` 첫 단락(없으면 빈 글)을 옮겨 적는다(`purposeOf`). 화면이 볼 목적과 고칠 수 있는지(`channelPurpose`) · 고치기(`setChannelPurpose`: 볼 수 없으면 `missing`, 도메인의 `canEditPurpose` 에 걸리면 `not-member`, 200자를 넘으면 `too-long`) |
| `channel-access.ts` | 채널 화면이 보일 처지(`channelStanding`: 공개 여부 · 구성원인지 · 들어올 수 있는지)와 공개 채널에 들어오기(`joinChannel`: 팀은 팀원, 프로젝트는 초대) |
| `people.ts` | 부른 사람의 소속(`membershipsOf`)과 그 조직의 사람(`listPeople`) |
| `real.ts` | 실물 차례의 서버 쪽(실행 구조 C-1). 차례 명세(`turnSpec`)를 조합해 실행기(`runner/`, 규약은 그 폴더의 `CLAUDE.md`)에 넘기고, 받은 차례대로 사건을 낸다. 훅의 답(DM 의 더 넓은 쓰기 `widening.ts` · 앱의 넣은 값 · 정의의 늘 묻기 · Stop 의 문맥 재기)과 승인(`canUseTool` 의 물음 → `ask`)은 서버가 판정한다. 이어 갈 때는 `resume`. 마감(`slice`)을 받으면 도구의 경계에서 끊고 `turn.sliced` 로 끝낸다(`slice.ts`). 훅 · 승인의 답은 `real-answers.ts` 에 있다. 정의가 스킬을 적었으면 SDK 의 `skills` 필터로 넘긴다(`skillOptions`, 빈 목록도). `AskUserQuestion` 은 승인 대신 질문 카드(`question.asked`)로 묻고 답을 `answers` 에 실어 허락한다. 모든 차례에 작업 목록 도구를 켜고 세션 밖에서 살 수 없는 내장 도구를 끈다(`builtin-tools.ts` 의 `TASK_TOOLS` · `OFF_BUILTINS`: 예약 · 알림 · 말 보내기 · 작업 트리 · Workflow). SDK 대화 기록의 쓰기 · 읽기는 `transcripts.ts` 가 답한다(그 차례의 세션 아래에서만, 모양 · 줄 수 · 바이트를 다시 확인하고 NUL 을 바꾸며, 장부에 기록이 없는 옛 세션에만 디스크로 돌아가라고 한다) |
| `normalize.ts` | SDK 메시지를 사건으로 옮긴다. 하위 에이전트의 메시지는 `parentToolUseId` 를 붙여 옮기고, 작업 목록의 작업에는 `task_started` 에서 기억한 도구 호출의 번호를 붙인다. 문맥 크기는 최상위 흐름의 `message_start` 에서 잰다 |
| `context-usage.ts` | 차례 끝에 SDK 에 물은 문맥의 항목별 크기(`getContextUsage()`)를 `context.usage` 로 옮긴다. 실행기(`runner/execute.ts`)가 서버의 `measure` 답을 받아 Stop 훅에서 잰다 |
| `replay.ts` | 녹취의 한 차례를 다시 낸다. 승인은 지금 사람에게 묻는다. 도구는 돌리지 않고, 갈고리(`onToolCalled`)를 주면 녹취의 결과를 내기 직전에 그 호출로 부른다(지금 거부한 호출 · 녹취에서 실패한 호출은 빼고) |
| `run.ts` | 실물과 재생이 함께 따르는 모양(`emit` · `ask`) |
| `recordings.ts` · `model-tape.ts` | 모델 테이프(2026-11-09, `docs/decisions/2026-11-09-녹취는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-돌린다.md`): 시나리오 폴더 `recordings/<이름>/`(`scenario.json` · `tape.jsonl`, `listScenarios`), 첫 말로 테이프 고르기(`tapeForPrompt`)와 세션에 묶기(`bindTape`, 이 서버의 메모리), 대리 창구의 모델 길에 끼우는 `tapedSend`(묶인 세션은 테이프가 답하고 위로 보내지 않는다, 답이 떨어지면 400, `KERNEL_MODEL_TAPE=record:<파일>` 이면 적는다). 재생 모드는 첫 말에 맞는 테이프가 있으면 진짜 차례를 돌린다(`turns.ts` 의 `tapedConfig`). `recordings.ts` 는 옛 사건 녹취를 찾고 새 녹취를 연다. 코디네이터의 채널 세션은 세션의 첫 말이 아니라 차례마다 같은 말의 녹취 차례를 찾는다(`findTurn` · `recordedTurn`, 같은 말이 여러 번이면 몇 번째인지로 고른다) |
| `workspace.ts` · `seats.ts` | 본보기 저장소를 폴더에 펼치고 git 저장소로 만든다. 샌드박스로 돌면 서버는 git 을 부르지 않고 펼치기만 하고, 운영(Vercel)은 본보기 없이 빈 폴더로 시작한다(`seedsSample`, 세션의 임시 폴더 · 인스턴스의 옛 홈 · 자리의 작업 폴더). 배포 × 자리의 디스크(실행 구조 C-3)는 자리마다 작업 폴더 `work/` · 드라이브 `drive/` · 맞춘 목록 `drive-sync.json` 이다(`seatPlaces` · `prepareSeat`, 옛 홈 옆의 `seats/`, `KERNEL_SEATS`). 자리 사이를 막지 않는 호스트(Vercel · production)에서는 드라이브를 맞추지 않는다(`seatDriveMirrors`, `KERNEL_SEAT_DRIVE` 가 `on` · `off` 로 바꾼다) |
| `seat-drive.ts` | 자리의 디스크에 공간을 맞추는 서버 쪽 일(실행 구조 C-3). 실행기가 알린 판에 받을 것을 답하고(`pull`: 그 세션의 자격으로 읽은 목록, 서명한 주소나 바이트), 차례 끝에 바뀐 파일을 드라이브 쓰기로 올린다(`save`). 공간 · 경로는 서버가 정하고, 그사이 원본이 바뀌면 「(에이전트 이름 고침)」 사본을 올린다. 넓은 공간 · 쓸 수 없는 공간 · 상한을 넘는 파일은 올리지 않고 `drive.synced` 로 알린다. 새 판으로 쓴 파일은 기준 판과 견준 diff 를 `files.changed` 로 낸다(`drive-changes.ts`, 「변경 사항」 곁칸). 차례마다 한 번씩만 답하고 올리기에는 상한이 있다. 시스템 프롬프트의 안내는 `driveGuide` 다. 실행기의 물음 하나에 답을 짓는 일(`driveAnswer`)도 여기 있다 |
| `attachments.ts` | 말에 붙인 파일을 작업 폴더의 `.attachments/` 에 두고, 그림은 모델에 그림으로 보낸다 |
| `files.ts` | 작업 폴더의 파일 나무와 내용. 작업 폴더 밖은 읽지 않는다 |
| `registry.ts` | 도는 세션 · 대기열 · 구독 · 승인의 답. 사건을 낸 차례대로 장부에 덧붙이고, 메모리에 없으면 장부에서 다시 세운다. 이 인스턴스가 차례를 돌리지 않는 동안은 메모리의 세션을 다시 찾을 때와 구독하는 동안 1초마다, 다른 인스턴스가 덧붙인 사건을 이어 읽는다(`session-tail.ts`). 메모리의 세션을 번호로 찾는 `liveIn` 은 조직과 보기 판정을 함께 견주고(명부를 읽느라 기다린다), 승인의 답(`answer`)은 그 차례를 시작한 사람(`starterOf`: 창에서 보낸 이, 채널 세션이면 채널에 그 말을 남긴 사람)만 넘긴다. DM 에서 더 넓은 자리에 쓰는 물음은 DM 을 연 사람만 넘긴다(`approverOf`) |
| `turns.ts` | 차례. 열기 · 이어 말하기 · 대기열. 차례 없이 열기(`openInstanceSession`, 채널 세션이 알림을 먼저 받을 때). 창의 사람이 보낸 말에 보낸 이(`by`)를 싣는다. 코디네이터의 채널 세션은 차례가 끝나고 대기열이 비었으면 쌓인 스레드 끝 알림으로 한 번 더 깨운다(`wakeOnNotes`). 실물 몸통은 `turn-real.ts` 다. 창이 Workflow 포트를 넣었으면(`durable-port.ts`) 실물 차례는 `user.said` 만 내고 실행으로 넘기며, 조각 · 정리 · 장부의 대기열 · 다른 인스턴스로 온 승인의 답은 `durable.ts` 가 맡는다 |
| `turn-options.ts` | 차례가 돌 모델 · 노력 · 권한 방식(`turnOptionsFor`). 깨운 차례는 그 세션의 지난 차례를 잇고, 없으면 실려 온 것, 그다음 배포의 정의(`definitionTurnOptions`, 모델은 목록의 열쇠로 옮긴다). 사람이 보낸 말은 사람이 고른 것이 먼저다 |
| `turn-controls.ts` | 도는 차례의 손잡이: 멈추기(`interruptSession`) · 백그라운드 작업 하나 멈추기(`stopTask`) · 대기열에서 빼기(`unqueue`) · 지금 보내기(`sendNow`) |
| `running-tasks.ts` | 도는 실물 차례가 아는 작업. 곁칸 줄의 번호(작업 번호 · 띄운 도구 호출의 번호)로 SDK 의 작업 번호를 찾는다 |
| `catalog.ts` | 세션의 목록과 꼬리표 바꾸기 · 지우기, 작업 폴더의 파일, 입력칸이 쓸 능력(슬래시 명령 · 커넥터) |
| `instances.ts` | 정의 만들기 · 고치기, 고용(홈 폴더 · 옛 메모리 저장소(표의 참조라 남는다) · 고른 환경, 고용하면 컴퓨터가 선다), 배포의 메모리 보기(그 배포의 에이전트 공간과 부른 사람과의 DM 공간 `memory/`, 드라이브의 판정으로), 시스템 프롬프트에 메모리를 붙이고 자동 메모리를 끄기(`autoMemory: false`), 정의를 SDK 선택으로 옮기기(스킬은 이 차례에 실린 설치한 앱의 스킬로 도메인의 `skillFilter` 를 불러 `skills` · `droppedSkills`, 정의에 스킬이 없으면 필터를 두지 않는다) |
| `memory-context.ts` · `memory-move.ts` · `memory-capture.ts` · `memory-compile.ts` · `memory-contest.ts` · `compiler-anthropic.ts` | 백그라운드 정리(2026-11-06, `docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`): 배포가 연 세션의 끝난 차례와 사람이 팀 · 프로젝트 공간에 올린 글 파일을 날것으로 쌓고(`captureTurn` · `captureUpload`), 시계가 실물 모드에서만 정리한다(`compileMemories`: 한 번만 잡고 세 번까지 다시, 쓴 이는 `compiler_actor`, 청중이 덮는 자리에만 드라이브 API 로 쓴다). 맞지 않는 주장은 고치지 않고 충돌로 남겨 받은편지함에 알리고 사람이 고른다(`markContested` · `resolveContest`). 모델은 포트 `Compiler` 뒤의 Haiku 5.5(`anthropicCompiler`, `MEMORY_COMPILER_MODEL`)다. 세션에 넣는 메모리: 그 세션의 자리(`sessionPlaces`, 도메인의 `memoryPlaces`)마다 `memory/MEMORY.md` 와 메모리 파일의 목록을 그 세션의 자격으로 읽고(`placedMemory`, 빈 `meta` 는 읽는 김에 채우고 프롬프트 인덱스의 차례로 40개까지 싣는다), 걷은 채널 요약은 처음 읽을 때 MEMORY.md 로 옮긴다. 시스템 프롬프트의 메모리(`memoryPrompt`: 안내, 채널 밖의 대화면 자리마다의 메모리도). 홈에 펼치지 않는다. 옛 기억(`os.memory`)은 `org` → 에이전트 공간, `person:` → 그 DM 공간, `team:` · `project:` → 그 공간의 `memory/<배포 번호>/` 로 옮긴다(`moveOldMemory` · `moveAllOldMemory`, `scripts/move-memory.mjs`, 옮길 자리에 판이 있으면 옮기지 않는다) |
| `widening.ts` | DM 에서 더 넓은 자리에 쓰기의 허락 장부(2026-11-06, `wideningGate`). 실물 차례마다 하나이고, PreToolUse 훅이 물을 쓰기인지 재고(`check`: 시스템 도구의 `widens`, 메모리 도구도 같다) `canUseTool` 이 승인 카드에 자리를 실어 허락을 적으며(`allow`), SDK 어댑터가 처리기를 부를 때 허락을 꺼낸다(`take`, 호출 하나에 한 번) |
| `environments.ts` | 환경(13단계): 만들기 · 고치기(검사에 걸리면 고칠 곳) · 보관 · 지우기, 조직의 기본 환경(`defaultEnvironmentOf`, 처음 부를 때 선다), 배포의 환경 · 세션이 적을 환경 · 새 배포가 고를 수 있는지(`chooseEnvironment`) · 배포의 환경 바꾸기. 환경 변수 · 네트워크 시크릿은 받은 자리에서 `KERNEL_VAULT_KEY` 로 봉인하고(문맥은 조직 · 환경 · 줄), 푸는 `openEnvironmentSecrets` 는 실행 쪽만 부른다(창구 ❌). 차례마다 자리의 환경(뜬 컴퓨터 → 배포 → 기본) 비밀을 `seatSecrets` 로 풀어 자리를 나누는 실행기 어댑터(샌드박스)에만 넘긴다(`turn-real.ts`, 실을 때 이름 · 호스트 규칙을 다시 건다) |
| `computers.ts` · `browser.ts` | 배포의 컴퓨터. 어댑터의 포트(`ComputerHost`: `start` · `stop`)와 로컬 어댑터(홈 폴더 그대로, 설정은 기록만 하고 지키지 않는다), 세우기 · 이어 쓰기 · 새 설정으로 다시 띄우기(`startComputer`) · 멈추기 · 배포 화면이 보는 뜬 설정과 옛 설정(`computerView`). 자리의 브라우저 열기(`openSessionBrowser`, 13b): 세션을 볼 수 있는 사람에게만 그 세션의 자리(세션 머리의 자리가 먼저)의 스트림 주소와 보기 열쇠(사람마다 · 열 때마다 새로, 15분)를 내고, 샌드박스에는 열쇠의 해시와 만료만 보낸다. 볼 수 없으면 `missing`, 브라우저가 없는 어댑터면 `unavailable`, 열 주소는 드라이브의 링크와 같은 `checkLink` 로 받는다. 고정 주소(`KERNEL_BROWSER_STREAM_URL`)는 샌드박스 어댑터와 Vercel 밖에서만 읽는다(`runner/select.ts`) |
| `projects.ts` | 프로젝트와 코디네이터에게 한 말(`tellCoordinator`: 부른 사람의 이름으로 프로젝트 채널 본문에 남기고 멘션과 상관없이 코디네이터 에이전트의 채널 세션에 보낸다, 남긴 메시지의 번호를 돌려준다. 배포 없는 세션은 열지 않는다, 2026-11-06). 볼 수 있는 프로젝트의 목록 · 상세, 팀과 함께 열기(`openProject`, 공개 여부와 목적을 고르고 연 사람이 구성원이 아니면 초대한다, 목적이 200자를 넘으면 `long_purpose`, 코디네이터로 사람을 고르면 `human_coordinator`, 고르지 않았는데 연 팀에 팀 코디네이터가 없으면 `no_coordinator`) · 초대 · 코디네이터 바꾸기(에이전트만, 사람은 `human`, 비우지 못한다). 팀 없이 여는 길은 없다 |
| `teams.ts` | 볼 수 있는 팀의 목록 · 상세, 팀 만들기(공개 여부와 목적을 고르고 팀 공간이 함께 서며 만든 사람이 첫 팀원이다, 목적은 비우면 빈 글) · 팀원 더하고 빼기(`removeTeamMember` 는 `removed` · `everyone` · `missing` 으로 답한다. 「전체」 팀의 사람은 빼지 못한다) · 팀 코디네이터 |
| `channels.ts` | 채널(팀 · 프로젝트)의 본문과 스레드. 남긴 말의 받는 이를 도메인의 `routeOf` · `threadReplyOf` 로 골라, 부른 팀원이면 그 메시지 아래 스레드 세션((스레드, 배포)마다 하나)을 열고 코디네이터면 채널 세션으로 보낸다(`sendToChannel`, 그 스레드와 남긴 사람을 싣는다). 스레드의 답하는 이에 코디네이터의 줄과 끝난 스레드의 표시(`done`)를 싣고, 끝난 스레드에 사람이 답하면 다시 연다. 본문에 남기고 멘션과 상관없이 코디네이터에게 보내기(`postToCoordinator`, `tellCoordinator` 가 쓴다) · 멘션 없이 스레드에 부르기(`callIntoThread`, `thread.open` · `thread.send` 가 쓴다) · 본문 읽기(`channelMessages`) · 배포가 코디네이터인 채널(`coordinatedBy`) |
| `channel-context.ts` | 채널의 문맥. 배포가 구성원인 채널(`memberChannels` · `memberChannel`, 판정은 도메인의 `channelAgents`) · 스레드의 말(`threadLines`: 스레드 세션들의 사람의 말과 차례 끝의 답, 본문에서 연 세션의 첫 말은 뿌리와 겹치지 않게, 코디네이터가 전한 말은 그 이의 말로, 채널 세션에서 그 스레드로 온 사람의 말과 코디네이터의 답도) · 코디네이터가 스레드마다 받은 말과 답(`coordinatorThreadsOf`) · 채널 공간의 파일을 커널의 자격으로 읽고 쓰기 · 시각을 적는 시간대(`channelRhythm`, `.channel/설정.json`) · 코디네이터가 팀원에게 스레드 열기(`openThreadFor`, 위임장에 사슬의 꼬리표) |
| `channel-briefing.ts` | 채널 세션들의 차례에 붙일 브리핑(`briefingFor`). 스레드 세션은 재료(채널 · 스레드의 말 · 위임 · 전한 말의 꼬리표, 첫 차례면 채널의 목적(`purposeOf`) · 메모리(`memory-context.ts`) · 이 채널 공간에 공유받은 파일)를 모아 도메인의 `composeBriefing` 에, 코디네이터의 채널 세션은 첫 차례와 압축 뒤 첫 차례(`compactedSince`)에 채널(목적 포함) · 메모리 · 공유받은 파일을, 차례마다 받은 말(남긴 사람 · `coordinator.send` 의 꼬리표) · 답이 설 스레드(`replyThreadOf`) · 아직 실리지 않은 스레드 끝 알림을 `composeChannelBriefing` 에 넘긴다. 공유받은 파일은 드라이브 API 의 `listSpace` 를 그 세션의 자격으로 불러 받아 청중이 읽지 못하는 공유는 싣지 않는다 |
| `channel-wake.ts` | 스레드가 끝났을 때. 에이전트가 `thread.done` 으로 끝낸 차례가 끝나면(`recordThreadTurn`) · 사람이 「완료하기」를 누르면(`completeThread`) 코디네이터의 채널 세션에 그 한 줄(때 · 링크를 단 제목 · 끝낸 이 · 그 스레드에 쓴 파일) · 결과 · 마지막 답을 알린다. 날짜별 일지는 2026-11-06 에 걷었다. 끝난 스레드에 사람이 답하면 다시 연다(`reopenThread`). 중간 차례와 코디네이터가 끝낸 스레드는 알리지 않는다. 하루 끝 정리는 없다 |
| `channel-session.ts` | 코디네이터의 채널 세션(채널마다 하나, 머리의 `channel` 에 날짜 없이 채널). 찾기(`channelSession`, 하루치 채널 세션은 찾지 않는다 · `channelMarkOf`) · 보내기(`sendToChannel`: 있으면 잇고 없으면 「채널 이름 · 팀 코디네이터」로 연다) · 스레드 끝 알림(`noteToChannel`: 없으면 차례 없이 열고 `channel.noted` 를 덧붙여 쉬고 있으면 늘 같은 말 `WAKE_TEXT` 로 곧바로 깨운다, 돌고 있으면 그 차례 뒤 `wakeOnNotes`). 같은 채널의 일은 한 줄로 세우고, 사람이 보내도 그 조직의 시스템(`channel`)으로 열고 잇는다(연 사람 없음) |
| `templates.ts` | 팀 템플릿. 팀을 뽑아 초안 만들기(`exportTeam`, 팀의 목적은 담고 기억 · 프로젝트 파일 · 대화는 담지 않는다) · 버전으로 저장하기(`saveTemplate`) · 두 버전 견주기 |
| `template-inject.ts` | 템플릿을 다른 조직에 넣기(`injectTemplate`: 도메인의 계획대로 팀(칸을 채운 목적) · 정의 · 배포 · 팀 코디네이터 · 틀 · 승인자를 만들고 소개와 빠진 앱을 돌려준다), 넣기 전에 같은 계획만 세우기(`previewInjection`), 팀의 프로젝트 템플릿으로 프로젝트 열기(`openProjectFromTemplate`, 넣을 때 채운 프로젝트의 목적으로, 팀 코디네이터가 없는 팀은 `no_lead`) |
| `introductions.ts` | 넣은 팀원의 소개를 팀 채널 본문에 그 배포가 쓴 메시지로 올린다(`introduceMembers`). 받는 이를 고르지 않아 세션이 열리지 않고, 그 팀의 배포 팀원만 올린다 |
| `drive.ts` | 서버의 드라이브 API. 읽을 수 있는 공간(`listSpaces`) · 공간의 파일과 그 공간이 공유받은 파일(`listSpace`, 공유받은 줄은 `shared`: 주인 공간 · 이름 · 권한) · 파일 읽기(고칠 수 있는지 `writable`) · 새 판 쓰기 · 내력. 공간의 목록은 `canRead` · `canWrite`, 파일 하나는 공유를 더한 `canReadFile` · `canEditFile` 로 판정하고(`fileAccess`, 파일의 주소는 늘 (주인 공간, 경로), 새 파일과 지우기는 주인 공간에 쓸 수 있는 이만, 세션이 고칠 때는 그 파일을 보는 공간 모두가 청중보다 넓지 않아야 한다), 판정은 `canRead` · `canWrite` 에서 시작하고, 세션과 그 세션에서 불린 앱(`app_actor`)은 그 배포의 자격으로 부르되 그 세션의 청중이 볼 수 있는 공간만 읽고(12b), 청중보다 넓은 공간에는 쓰지 않는다(`denied` · `wider`). DM 의 세션은 DM 을 연 사람이 쓸 수 있는 공간이면 허락받은 쓰기(`approved`)만 쓰고, 목록은 그 공간을 쓸 수 있다고 싣고 `asks` 를 붙이며, 물을지는 `spaceToWiden` 이 경로를 받아 그 파일을 보는 공간 모두로 잰다(`fileWriteVerdict`, 공유한 파일도 DM 을 연 사람이 고칠 수 있으면 묻는다). 앱이 쓴 판의 쓴 이는 앱이다. 글 파일은 글로, 글이 아닌 파일(4MB 까지)은 형식 · 크기로 읽고(`readDriveFile`), 바이트(`readDriveBytes`)와 받는 길(`driveDownload`: 서명한 주소나 바이트)도 판정을 먼저 지난다. 링크 파일(`.link`)은 http · https 의 `{ url, title? }` 일 때만 쓰고(사람 · 세션 · 앱이 같다) 형식은 늘 링크의 형식이다(`invalid` 의 `reason`) |
| `drive-access.ts` | 드라이브 API 의 문. 부른 이를 판정받는 쪽과 쓴 이로 옮기고(`resolve`), 명부를 읽어 공간 하나(`access`) · 파일 하나(`fileAccess`: 주인 공간과 그 파일의 공유, 고칠 수 있는지 · 주인 공간에 쓸 수 있는지)를 판정한다 |
| `drive-shares.ts` | 드라이브 파일의 공유 창구. 공유하기와 권한 바꾸기(`shareDriveFile`) · 거두기(`unshareDriveFile`) · 공유 화면(`driveShares`: 공유할 수 있는지 · 공유 목록(파일을 관리하는 사람에게는 모두, 볼 수 없는 대상 공간은 이름 없이, 도메인의 `sharesFor`) · 고를 수 있는 공간). 거두기는 공유받은 공간이나 공유의 번호(`{ share }`)로 가리킨다. 판정은 도메인의 `shareVerdict` 이고, 세션과 앱의 이름으로 부르면 판정 전에 거절한다(사람만 공유한다) |
| `drive-bytes.ts` | 드라이브 파일의 바이트(판정 없이 장부와 바이트 저장소를 잇는다): 바이트를 먼저 두고 장부에 자리를 적기(`writeSpaceFile`, 장부가 받지 않으면 둔 바이트를 지운다) · 판의 바이트 읽기(`readSpaceFile`) · 글로 넘기기(`textOf`, 1MB) · 옮기기 전의 판을 처음 읽을 때 옮기기(`moveInline`) · 조직의 지난 판을 옮기는 길(`moveDriveBytes`, `scripts/move-drive-bytes.mjs`) |
| `drive-links.ts` · `drive-link-openers.ts` | 드라이브의 링크 열기(2026-11-06, `openDriveLink`): 링크 파일을 사람의 자격으로 읽고(`readDriveLink`), 지금 `drive.open` 을 가진 앱의 `opens` 로 열 앱을 셈하며(`linkOpeners`), 사람 × 호스트의 기억(고르기 · 「항상 이 앱으로 열기」 · 「다른 앱으로 열기」)을 거쳐 그 앱의 도구를 `{ url }` 로 불러 화면(틀 · 넣은 값 · 답)을 돌려준다. 여는 사람의 줄만 싣고(`linkOpenerConfig`) 연결하지 않았으면 `connect`, 앱이 없으면 `none` 이다. `drive.read` 가 쓰는 모델의 도구 이름(`linkToolsFor`)은 시스템 도구가 고리 없이 읽게 `drive-link-openers.ts` 에 둔다 |
| `system-tools/registry.ts` | 시스템 도구의 장부. 도구 하나의 모양(이름 · 한국어 설명 · Effect Schema 입력 · 줄 대상(배포 모두 · 코디네이터 · 채널 스레드의 세션) · 읽기만 하는지 · 재생에서도 처리기를 다시 부르는지(`replays`) · DM 을 연 사람에게 물을지(`widens`) · 처리기)과 같은 호출의 열쇠(`keyOf`) · 고르기(`toolsFor`) · 묻지 않을 도구(`autoAllowed`) · 모델이 보는 이름(`mcp__os__<묶음>_<동작>`). SDK 와 zod 를 모른다 |
| `channel-thread.ts` | 스레드에 서는 코디네이터의 줄(`coordinatorReplies`). 채널 세션이 그 스레드에서 받은 말과 답을 스레드의 답하는 이 하나로 세우고, 세션 번호는 채널 세션이다 |
| `system-tools/drive.ts` | 드라이브의 시스템 도구 넷(`drive.list` · `drive.read` · `drive.write` · `drive.history`). `drive.list` 는 공유받은 파일에 `shared`(주인 공간의 번호 · 이름 · 권한)를 싣고, 그 파일은 주인 공간의 번호로 읽고 고친다. 공유하는 도구는 두지 않는다. 세션의 자격으로 드라이브 API 를 부르고 없음 · 거절 · 청중보다 넓음(`WIDER_SPACE`) · 어긋남 · 쓸 수 없음을 한국어로 알린다. `drive.write` 는 DM 을 연 사람에게 물을 공간이면 `widens` 로 물을 것을 준다. `drive.read` 는 링크 파일이면 주소(`link`)와 열 수 있는 앱의 도구 이름(`openers`)을 함께 준다 |
| `system-tools/channel.ts` | 채널의 시스템 도구 셋(`summary.update` 는 2026-11-06 에 메모리 도구로 갈음해 걷었다). 구성원이고 그 세션의 청중이 볼 수 있는 채널만 읽고 찾는 `channel.read`(채널 없이 부르면 그 채널의 목록) · `channel.search`(`reach` · `reachable`, 12b, 그 채널 공간의 파일 경로도 찾고 공유받은 파일은 주인 공간의 번호 · `shared` 와 함께, 드라이브 API 를 세션의 자격으로 불러), 코디네이터만 받는 `thread.open`(본문에 `@팀원 제목` 을 남기고 위임장으로 스레드를 연다, 사슬을 센다). 쓰는 도구는 지금 대화의 청중보다 넓은 채널을 거절하고(`widerThanAudience`), DM 을 연 사람이 구성원인 채널이면 먼저 묻는다(`widensChannel`, 허락받은 호출만 쓴다). 거절 글은 역할 이름(`roleOf`: 팀 코디네이터 · 코디네이터, 조사는 `roleWith`)으로 부른다 |
| `system-tools/agents.ts` | 코디네이터가 일을 넘길 수 있는 에이전트를 나열하는 `agent.list`(읽기). 클로드 코드의 `ListAgents` 를 끈 자리다 |
| `system-tools/relay.ts` | 말 전하기의 시스템 도구 둘. 코디네이터만 받는 `thread.send`(이미 있는 스레드의 그 에이전트 세션을 그 말로 잇는다, 받는 이를 비우면 마지막으로 연 다른 에이전트) · 채널 스레드의 에이전트가 쓰는 `coordinator.send`(코디네이터의 채널 세션에 보내고 답은 보낸 스레드에 선다, 재생에서도 처리기를 다시 부른다) |
| `system-tools/relay-chain.ts` | 말 전하기의 사슬. 지금 차례를 연 말의 꼬리표로 사슬을 읽고(`turnChain`), 한 번 더 전해도 되는지 잰다(`relayOrStop`: 사람의 말 하나 뒤 세 번, 넘으면 해요체로 거절만 한다). 전한 말은 보낸 차례의 고른 것을 싣는다 |
| `system-tools/thread.ts` | 스레드의 시스템 도구 `thread.done`. 채널 스레드의 세션에만 주고, 결과 한두 줄로 장부에 그 스레드를 끝남으로 적는다(알림은 그 차례가 끝날 때 커널이 보낸다). 재생에서도 처리기를 다시 부른다(`replays`) |
| `system-tools/memory.ts` | 메모리 도구 묶음(2026-11-06): Anthropic 의 memory tool 명령을 하나씩 연 `memory.view`(묻지 않는다, 파일을 읽으면 `lastReferencedAt` 을 적는다) · `memory.search`(키워드, 읽을 수 있는 자리 모두) · `memory.create` · `memory.str_replace` · `memory.insert` · `memory.delete` · `memory.rename`. 경로는 자리(`/memories/project` · `team/<팀 슬러그>` · `agent` · `dm`)로 받아 그 공간의 `memory/` 로 옮기고, 드라이브 API 를 세션의 자격으로 부른다(청중 판정 · DM 에서 묻기 `widens` · 비공개 채널에서 에이전트 메모리 거절). 도구가 더 지키는 것: frontmatter · 팀 · 프로젝트의 MEMORY.md 는 코디네이터만 · 크기 |
| `system-tools/plan.ts` | 채널의 계획 둘(2026-11-06): 구성원이 읽는 `plan.view`(묻지 않는다, 채널을 비우면 읽을 수 있는 채널 모두) · 코디네이터만 받는 `plan.update`(지우기 → 고치기 → 더하기, 맡은 이는 그 채널의 에이전트 구성원, 짝지을 스레드는 그 채널의 뿌리 메시지). 쓰기는 채널 도구와 같은 청중 규칙(`widerThanAudience` · `widensChannel`) |
| `system-tools/wake.ts` | 이 세션의 다시 깨우기 셋(`wake.schedule` · `wake.list`(묻지 않는다) · `wake.cancel`, 2026-11-06). 클로드 코드의 `ScheduleWakeup` · `Cron*` 을 끈 자리다. 한 번(1분 ~ 7일)이나 되풀이(cron, 7일 뒤 끝)로 장부에 적고, 시계가 `session-wakes.ts` 로 그 세션에 말을 보낸다 |
| `system-tools/index.ts` | 시스템 도구 모두(`SYSTEM_TOOLS`): 드라이브 넷 · 채널 셋 · 에이전트 나열 하나 · 말 전하기 둘 · 스레드 끝내기 하나 · DM 의 스레드 열기 하나 · 메모리 일곱 · 다시 깨우기 셋. 새 묶음은 여기에 한 줄을 더한다 |
| `system-tools/remote.ts` · `mcp.ts` · `link.ts` | 시스템 도구의 `os` 서버를 실행기의 연결로 잇는다(C-2, 2026-11-08 에 HTTP 창구와 열쇠를 걷었다). 클로드 코드의 MCP 말은 실행기가 연결의 `mcp` 말로 옮겨 오고(`runner/link-mcp.ts`) 서버의 MCP 처리기가 답한다. 실행기의 환경 · 명세에 열쇠가 없어 모델이 셸로 읽을 것이 없다. 차례마다 그 차례를 장부의 표(`SystemTurnStore`)에 적고, 훅 · 승인의 답은 장부에 쓰기가 끝난 뒤에 보낸다. 차례가 끝나면(`release`) 지운다. 창구는 서버가 `PreToolUse` 훅으로 적어 둔 호출(`expect`, 클로드 코드가 `_meta` 에 싣는 도구 호출 번호로 찾는다)만 한 번 처리하고, 사람에게 묻는 동안은 붙들며(`hold` · `clear`), 끝났거나 거절된 호출은 지운다(`settle`). 처리기는 MCP 2.x 의 `Server` 이고, 도구의 모양은 Effect Schema 의 JSON Schema 그대로다. 사람의 허락(`approve`)도 장부에 적고 부를 때마다 꺼내 `approved` 로 싣는다 |
| `system-tools/turn.ts` | 실물 차례 하나에 붙일 시스템 도구. 배포가 연 세션에만 `os` 서버를 붙이고(명세의 `linkedMcp` 와 연결에 잇는 `link`, 열쇠는 없다), 코디네이터만 쓰는 도구는 팀 코디네이터 · 프로젝트의 코디네이터에게만, 스레드의 도구(`thread.done`)는 채널 스레드의 세션에만 준다. 재생 차례에는 `replays` 를 켠 도구만 녹취의 입력으로 지금의 세션의 자격으로 처리기를 다시 부른다(`replayedTools`) |
| `wake.ts` | 깨우기. 일정(`tick`) · 사건(`wakeByEvent`, 첨부의 이름과 차례의 고를 것을 받는다) · 들어오는 웹훅(`receiveHook`) · 지금 실행이 실행 한 줄을 잡고 세션을 열거나 잇는다. 배포의 세션은 모두 배포의 실행으로 열어 연 사람을 적지 않는다(청중은 조직, 「지금 실행」을 누른 사람은 첫 말의 보낸 이로만 남는다). `tick` 은 때가 온 앱의 다시 깨우기(9단계)도 웹훅의 길로 깨운다. 상태 바꾸기(보관하면 앱 이벤트 구독을 끊는다. 팀 코디네이터 · 프로젝트의 코디네이터인 배포는 보관하지 않고 맡은 채널을 이름과 함께 돌려준다(`coordinating`, 도메인의 `archiveVerdict`, 2026-11-06)) · 웹훅 비밀 · 할 일을 차례로 부르는 30초 시계 |
| `scheduler.ts` | 시계. 서버 안의 30초 시계(`startScheduler`, 로컬)와 배포한 서버의 창구가 부르는 시계 한 번(`tickClock`: 배포의 일정, 이번에 잡은 실행의 수를 돌려준다. 세션의 다시 깨우기도 함께 보낸다). 채널은 시계로 깨우지 않는다. `session-wakes.ts` 는 때가 온 세션의 예약마다 장부에서 먼저 넘기고(`advanceSessionWake`, 한 번만) 그 세션에 말을 보낸다(`wakeSessions`). 되풀이는 다음 때로 옮기고, 멈춘 배포의 예약은 보내지 않고 끝낸다. `wake-clock.ts` 는 예약을 거는 포트다: 기본 `tick` 은 아무것도 걸지 않고 30초 시계가 잡고, `KERNEL_WAKE_CLOCK=vercel` 이면 Vercel Schedules 에 걸어 큐 `session-wake` 로 `fireScheduledWake` 가 부른다(10분 안전망). 메모리의 정리(`compileAll`)와 스킬 판의 점검(`reviewAll`, `skill-reviews.ts`)도 이 시계가 돈다(실물 모드에서만). 배포한 서버(`KERNEL_DISPATCH=queue`)에서는 `tickClock` 이 조직마다 큐에 내기만 하고, 소비 함수가 `tenant-clock.ts` 의 `runTenantClock` 으로 처리하며 띄운 차례가 끝날 때까지 기다린다(`idle.ts` 의 `whenIdle`: `sendMessage` 는 차례를 띄워 두고 돌아오므로 함수가 도중에 멈추지 않게) |
| `plans.ts` | 창의 「계획」 탭이 부르는 채널의 계획(`channelPlan`: 볼 수 있는 사람만, 고칠 수 있는지는 목적과 같다 · `changePlan`: 더하기 · 고치기 · 지우기)과 끝난 스레드의 작업을 끝남으로 바꾸기(`completeThreadPlan`, `thread.done` 과 사람의 「완료」가 부른다) |
| `hooks.ts` | 들어오는 웹훅의 Standard Webhooks 서명(`whsec_` 비밀 · `v1,` HMAC-SHA256 · 5분 · 시간이 일정한 견주기) |
| `outbound.ts` | 밖으로 알리는 배포 사건의 갈고리(`onDeploymentEvent`). 보내는 일은 듣는 쪽이 한다 |
| `apps.ts` | 조직마다 설치한 앱(장부의 설치한 앱 표, 지난 파일 `.sessions/apps*.json` 은 파일 · Postgres 장부에서 처음 읽을 때 옮기고 `.imported` 를 붙인다)과 그 앱의 MCP 서버. 도구 목록 · 화면 틀 읽기(목록의 `_meta` 와 합친다) · 화면이 부른 도구 넘기기. 인증에서 막히면 `auth-required` · `needs-reconnect` · `insufficient-scope` 로 답한다. 화면이 부른 도구는 범위가 모자라거나 막혔으면 앱에 보내지 않는다 |
| `mcp-client.ts` | 앱 서버의 MCP 클라이언트(SDK 2.x). 2026-07-28 을 먼저 묻고 옛 서버에는 `initialize` 로 돌아가며, 금고의 토큰을 싣고 401 이면 한 번 갱신하고 403 이면 모자란 범위를 적는다(도구 호출의 403 은 `scopeChallengeOf` 로 그 도구의 이름과 함께). SDK 가 버리는 능력을 원래 모양으로 읽는다 |
| `vault.ts` | 자격 증명 금고의 봉인(AES-256-GCM, `KERNEL_VAULT_KEY`, 문맥에 묶임). 풀 때는 글의 열쇠 표지로 지금 열쇠와 앞선 열쇠들(`KERNEL_VAULT_KEY_PREVIOUS`, 쉼표로 여럿)에서 고르고, 봉인은 늘 지금 열쇠다. 열쇠가 없으면 개발에서만 `.sessions/vault.key` 를 만들고 프로덕션에서는 금고를 닫는다 |
| `vault-rotation.ts` | 열쇠 돌리기의 마지막 걸음(`resealVault`): 모든 조직의 자격 증명 줄을 줄마다 잠그고 지금 열쇠로 다시 봉인한다. 지금 열쇠는 `KERNEL_VAULT_KEY` 로만 받고, 줄의 수와 열쇠 표지만 돌려준다. `scripts/reseal-vault.mjs` 가 부른다 |
| `app-auth/discovery.ts` · `http.ts` | OAuth 발견(401 도전 → 보호 자원 → 인가 서버 메타데이터)과 인가 서버를 부르는 자리 |
| `app-auth/connect.ts` | 연결하기(`startAppConnect`: 주인을 받아 맺을 수 있는 사람인지 보고, 발견 · 등록 · PKCE · 사람의 줄이면 `openid` · 흐름을 금고에 봉인) · 콜백(`finishAppConnect`: state 가 맞는 주인의 흐름을 찾아 다시 판정하고 `sub` 를 적는다) · 연결 끊기(주인 하나 · 앱을 지울 때 모두) · 화면의 연결 상태 · CIMD 문서. 두드림이 401 이 아니어도 도구가 `oauth2` 를 적었으면 잘 알려진 주소로 발견하고, 연결한 계정은 `openai/profile` 도구로 읽는다(`connectedAccount`) |
| `app-auth/credentials.ts` | 금고의 토큰 쓰기(`bearerFor`): 부름의 금고 줄에 없는 앱은 연결하지 않은 것으로 답하기 · 이 부름의 주인(`callHolder`)과 쓸 줄(`activeCredential`: 배포의 부름이면 에이전트 계정 → 주인 → 조직 공개, DM 은 에이전트 계정을 보지 않는다) · 에이전트 계정의 줄은 `agents.ts` 로 · 풀기 · 끝나 가면 장부의 잠금 안에서 다시 읽고 갱신하기 · 거절되면 「다시 연결」 · 주소가 바뀌면 보내지 않기 · 모자란 범위와 막힌 도구 적기(`noteScopeShortfall`, 연결은 그대로, 에이전트 계정의 줄에는 적지 않는다) · 다시 인가하면 모자람 지우기(`storeTokens`, 갱신은 막힌 도구를 풀지 않는다) |
| `app-auth/challenge.ts` | Bearer 도전의 처리기 하나(`settleChallenge`): 전송의 401 · 403 과 도구 결과의 `mcp/www_authenticate` 가 함께 지나 이 부름이 실은 줄에 적는다. `insufficient_scope` 는 연결을 그대로 두고 모자란 범위와 그 도구를, 그 밖은 줄 전체를 「다시 연결」로. 도구를 고를 때 보는 지금 연결(`toolConnection`: 받은 범위 · 막힌 도구) |
| `app-auth/connections.ts` | 연결을 모아 보는 자리(`connectionsFor`: 내 연결 · 채널의 연결, 내 연결의 앱 줄에는 조직 소유자에게만 배포마다의 에이전트 계정)와 대화 안의 앱 화면이 보일 연결(`sessionConnection`: 그 세션이 싣는 줄의 상태와 맺는 자리). 전송이 열려도 도구가 `oauth2` 를 적었으면 지켜지는 앱이다 |
| `app-auth/agents.ts` | 배포의 에이전트 계정(2026-11-06): 등록(`registerAgent`: 조직 소유자가 내 연결의 토큰을 처음 접근 토큰으로 실어 이름과 `jwks_uri` 만 보낸다, RFC 7591) · 토큰(`agentBearer`: 우리 열쇠로 서명한 증서로 `client_credentials`, 갱신 없이 잠금 안에서 다시 서명, 거절되면 「다시 등록」) · 권한 확인(`checkAgentAccount`) · 거두기(`unregisterAgent` · 보관과 앱 지우기의 `forgetAgentAccounts`, RFC 7592) · 내 연결에 보일 상태(`agentAccounts`) · 소유자가 연결할 때 함께 청할 등록 범위(`agentScopeFor`) |
| `assertion-keys.ts` | 에이전트 증서의 서명 열쇠(ES256, `KERNEL_ASSERTION_KEY` · `_PREVIOUS`, 개발에서는 `.sessions/assertion.key`, 프로덕션은 꼭 넣는다)와 JWKS(`publicJwks`) · 서명(`signJwt`) |
| `app-catalog.ts` | 앱 서버의 목록을 여러 쪽까지 읽기(도구 · 리소스 · 리소스 틀)와, 화면이 부른 도구의 기다림(진행 없이 60초 · 모두 10분)과 진행 · 멈춤 |
| `app-calls.ts` | 실물 차례에서 앱 도구 호출의 시작(`app.call`)과 흐르는 넣은 값(`app.input`)을 낸다. 흐름이 없으면 `tool.called` 뒤에 낸다 |
| `app-files.ts` | 세션의 파일(말에 붙인 것 · 화면이 올린 것). 화면이 올린 파일 두기(`app.file`), 서명한 5분짜리 내려받기 주소, 파일 칸을 세션의 파일로 채우기 |
| `widget-calls.ts` | 화면이 앱 서버에 묻는 일. 도구 부르기(세션의 열쇠 · `openai/locale` · `openai/userAgent` · 앱마다 다른 가명의 `openai/subject` · `openai/organization` · `openai/session` · 좌표 없는 `openai/userLocation` · 파일 칸)와 목록 읽기. 힌트는 판정에 쓰지 않는다 |
| `widget-sandbox.ts` | 화면의 샌드박스 프록시 주소. 서버가 CSP · 부모 · allow 를 서명하고, 프록시 라우트가 토큰과 Host 를 확인한다(`WIDGET_SANDBOX_ORIGIN`) |
| `app-events.ts` | 앱의 MCP Events 구독(8b). `events/list` · `events/subscribe` · `events/unsubscribe` 를 JSON-RPC 그대로 보낸다. 배포 화면의 고르기(`appEventChoices`) · 구독(`subscribeAppEvents`) · 끊기 · 앱을 지울 때 끊기(`removeApp`) |
| `app-event-inbox.ts` | 앱 이벤트의 콜백(`receiveAppEvent`). 구독의 비밀로 서명을 확인하고, 확인 요청에는 challenge 를 돌려주며, 사건은 `wakeByEvent` 로 배포를 깨운다 |
| `app-turn.ts` | 실물 차례의 앱. 앱 서버를 SDK 에 넘기고(커넥터에서 온 서버는 도구 검색 뒤로 미루고 같은 커넥터의 연결이 여럿이면 차례 앞에 연결 목록 `note` 를 붙인다, 2026-11-06, 묻지 않는 도구는 조직이 정하지 않았으면 `readOnlyHint` 인 것만이고 조직이 「늘 허용」으로 정한 도구는 쓰기여도 포함하며 「승인 필요」는 `alwaysAsk` 로 훅이 묻고, 지켜지는 앱은 금고의 토큰을 `Authorization` 머리로, 연결하지 않은 앱은 넘기지 않는다), 도구 결과 메시지의 `tool_use_result` 로 `app.widget` 을 내며, 화면이 붙인 문맥과 화면 상태의 `modelContent` 를 모델 입력 앞에 붙이고 `imageIds` 는 이 세션의 그림 파일로 찾아 그림으로 보낸다(`widgetImages`). 화면만 부르는 도구(`ui.visibility` · `openai/visibility: "private"`)와 `securitySchemes` 로 보아 지금 부를 수 없는 도구 · 403 을 받아 막힌 도구는 `disallowedTools` 로 모델에게서 빼고(앱은 그대로 넘긴다), 오류 결과의 `mcp/www_authenticate` 는 그 도구의 이름과 함께 `settleChallenge` 로 넘긴다. 훅에서 파일 칸을 고치고(PreToolUse) 화면의 설명을 덧붙인다(PostToolUse) · 스토어의 목록이 보류한 도구도 `disallowedTools` 로 막는다(7c-4) |
| `grants.ts` | 앱 하나 · 세션 하나에 쓰이는 열쇠(토큰 · 읽기 API 주소 · 앱 API 의 뿌리 `apiUrl`)와 읽기 API(`appMessages`). 범위는 앱이 지금 가진 권한이 정하고, 읽을 때마다 앱이 한 일로 남긴다 |
| `app-consent.ts` | 설치할 때의 동의(9단계): 동의와 함께 설치(`installWithConsent`) · 동의 고치기(`setAppGrant`) · 동의 화면(`appConsent`) · 앱이 지금 가진 권한(`grantedPermissions` · `withGrants`) · 개발자에게 대화 공유(`shareConversations`, 7d-3) · 앱이 한 일 남기기(`auditAppCall` · 화면의 도구 `auditWidgetTool`)와 읽기(`appCalls`) |
| `app-api.ts` | 앱이 열쇠로 부르는 API(9단계): 메모리(`appMemory` · `appMemoryWrite`, 그 배포의 에이전트 공간 `memory/` 를 드라이브 API 로, 앱의 폴더는 `memory/apps/<앱>/`) · 드라이브(`appDriveSpaces` · `appDriveList` · `appDriveRead` · `appDriveWrite`) · 알림(`appNotify`) · 다시 깨우기(`appSchedule`). 앱 → 열쇠 → 세션 → 동의 → 배포 차례로 판정하고 부름마다 앱이 한 일로 남긴다 |
| `inbox.ts` | 조직의 받은편지함(9단계). 올리기(`postToInbox`: 앱의 `notify` 와 지금은 앱의 `notify` 만 쓴다) · 읽기 · 읽음으로 적기. 알림은 그 알림이 나온 대화를 볼 수 있는 사람에게만 선다(12b) |
| `developer.ts` | 개발자 기록(`developerRecords`): 앱이 쓰인 세션을 지금의 동의 범위로, 사람과 에이전트를 앱마다 다른 가명으로, 도구 · API 의 쓰임새와 함께 |
| `webhooks.ts` | 장부에 덧붙은 사건을 번호와 종류만 실은 웹훅으로 구독한 앱에 보낸다. 훅은 보내지 않는다 |
| `widgets.ts` · `widget-comments.ts` | 화면이 세션에 하는 일(말 보내기 · 문맥 붙이기 · 화면 상태). 어느 앱의 화면인지는 장부의 `app.widget` 이 정한다. `widget-comments.ts` 는 앱 화면의 댓글(2026-11-09, 2a): 스레드 목록(`widgetThreads`) · 열기(`openThread`, 그 세션의 `app.widget` 에 있는 화면에만) · 답하기 · 고치기(쓴 사람만) · 해결과 다시 열기(보는 누구나) · 지우기(연 사람만). 모두 `loadSession` 의 보기 판정을 지나 볼 수 없으면 `missing` 이고, 댓글은 세션의 사건으로 적지 않아 모델과 앱의 웹훅에 가지 않는다 |
| `session-spec.ts` | 세션이 도는 설정(배포의 세션은 컴퓨터가 뜬 설정, 배포 없는 세션은 적은 환경이나 기본 환경). 세션 기록의 환경도 컴퓨터가 뜬 환경이다(지워졌으면 배포의 환경). 세션 · 배포에 묶인 부름의 금고 줄과 그 대화의 청중이 정한 자격 증명의 주인 · 부른 배포(`withSessionCredentials` · `withDeploymentCredentials`), 세션을 열 때 머리에 남길 컴퓨터의 지문(`sessionSetting` · `specHash`), 곁칸의 환경 줄(`sessionEnvironment`) |
| `connectors.ts` · `connector-installs.ts` | 커넥터 등록부와 기본 카탈로그(7c-1): 카탈로그를 장부마다 한 번 넣기(`ensureCatalog`, 바깥 서버는 두드리지 않는다) · 개발자 프로필(`myPublisher` · `savePublisherProfile`) · 등록하고 바로 스캔(`registerConnector`, 남이 확인하지 않은 주소면 `claimable`) · 두드려 스캔(`scanConnector` · `rescanConnector`) · 도메인 소유 확인(`verifyConnector`, 토큰은 (프로필, 정준 주소)로 늘 같고, 도전 주소는 MCP 호스트나 그 상위 호스트의 https origin 이다. 포트가 같아야 하고 공용 접미사로는 올라가지 않는다. 확인한 커넥터는 다시 스캔할 때마다 다시 확인해 토큰이 없으면 확인을 풀되(지금 읽지 못하면 둔다) 그 프로필의 것으로 남긴다). 설치 쪽은 `connector-installs.ts` 다: 스토어의 커넥터 탭(이 조직의 연결들 `connections`) · 커넥터를 스킬 없는 앱으로 설치(`installConnector`, 연결 이름 `label` 을 주면 같은 커넥터의 연결을 하나 더 세우고 앱 번호는 `<슬러그>-<무작위 4자>`, 같은 이름은 409, 2026-11-06) · 연결 이름 고치기(`renameConnection`) · API 키를 금고에 `token` 으로 봉인(`saveAppKey`) · 운영 커넥터만 쓰는 클라이언트 비밀(`platformClientSecret`) |
| `app-logos.ts` | 로고의 자리(`AppLogo`, 주소는 창이 짓는다). 스토어 목록은 판에 담긴 묶음의 로고, 없으면 이은 커넥터의 로고(`listingLogo`), 설치한 앱마다는 커넥터 · 스토어 목록의 출처로(`appLogos`), 창구가 낼 지금 판의 바이트(`listingLogoFile`) |
| `app-bundles.ts` · `plugin-folder.ts` | 앱 묶음과 판(7c-2): ZIP 풀기(`unzipBundle`, fflate, 5MB · 500개 · 묶음 밖 경로 거절) · 올리기(`uploadBundle`, 같은 ZIP 은 같은 판, 서버 주소로 커넥터를 잇는다, `interface.logo` 의 그림을 판에 담는다) · 개발자가 제 판을 써 보기(`installOwnVersion`) · 판의 스킬을 `.sessions/plugins/` 에 쓰고 SDK 의 `plugins`(`skipMcpDiscovery`)로 싣기(`skillPlugins`, 실은 스킬의 SDK 이름 `<앱 번호>:<스킬 이름>` 도 돌려준다). `plugin-folder.ts` 는 차례에 싣는 플러그인 폴더(앱 판의 스킬 · 독립 스킬)를 싣기 전마다 승인한 글과 바이트로 견주고, 다르거나 빠졌거나 더 있거나 링크면 임시 폴더에 새로 지어 갈아 끼운다(`ensurePlugin`). 독립 스킬(`attach-seat.ts`)도 이것으로 싣는다 |
| `app-submissions.ts` · `app-drafts.ts` | 제출과 심사(7c-3): 심사자 판정(`isReviewer`, `OS_REVIEWERS`) · 검사(`versionChecks`, 커넥터를 한 번 스캔한다) · 내기(`submitVersion`: 판의 케이스와 초안으로 짓는 리뷰 정보 · 검사 · 사람이 볼 판인지 · 1차 검토 사건 · 리뷰 계정 봉인) · 거두기 · 심사 시작 · 승인 · 거절 · 심사 대기열 · 제출 하나(리뷰 계정은 심사자에게만). `app-drafts.ts` 는 제출 전 판의 리뷰 초안과 초안 지우기(ChatGPT 의 제출과 같게): 초안 보기(`reviewDraftView`: 저장한 초안과 묶음이 정한 나라 · 번역 · 릴리스 노트 · 데모 영상, 리뷰 계정은 비밀번호 없이) · 저장(`saveReviewDraft`: 남의 판 404, 낸 판 409, 리뷰 계정은 판 번호의 문맥으로 봉인하고 비운 비밀번호는 잇는다) · 낼 때는 초안의 리뷰 계정이 있어야 하고 제출 번호로 다시 봉인한다 · 지우기(`deleteDraftVersion`: 그 앱의 최신 판이고 아직 내지 않은 것만, 판을 먼저 지우고 그 판의 써 보기 설치를 조직마다 시스템(`app-store`)의 `removeApp` 으로 걷는다). 제출은 판의 케이스와 초안으로 리뷰 정보를 짓는다(`reviewInfoOf`, ZIP 의 값이 이긴다) |
| `app-listings.ts` | 게시와 스토어(7c-4): 게시(`publishSubmission`: 목록과 보일 도구) · 판 따라가기(`followListing`: 권한이 같으면 조용히, 늘면 받은편지함에 알리고 옛 판) · 스토어의 앱 탭 · 설치와 업데이트(`installListing`) · 하루 한 번의 다시 스캔(`rescanListings`, 시계가 부른다) · 딥링크 「앱 열기」가 갈 곳(`openTarget`) |
| `app-analytics.ts` | 콘솔의 애널리틱스(`consoleAnalytics`, 7d-2): 제 묶음인지 보고, 스토어의 목록으로 설치한 조직마다 세션의 사건과 앱이 한 일에서 도구 호출을 모아 도메인의 `appAnalytics` 에 넘긴다 |
| `app-conversations.ts` | 콘솔의 공유된 대화(`sharedConversations`, 7d-3): 대화 공유를 켠 조직만 개발자 기록(`developerRecords`)으로 읽고 조직의 가명(`orgPseudonym`)을 붙여 거른다 |
| `own-bundle.ts` | 콘솔이 앱 하나를 볼 때의 첫 판정(`ownBundle`): 부른 사람의 프로필이 그 앱 번호의 묶음을 가졌는가. 애널리틱스 · 공유된 대화 · 평가가 지난다 |
| `app-evals.ts` | 콘솔의 평가(7d-4): 평가 세트(`evalSet`, 최근 실행 10개와 견준 바뀜) · 케이스 담기(`addEvalCase`, 같은 말은 409) · 제출의 테스트 케이스 가져오기(`importReviewCases`) · 빼기 · 판에 돌리기(`runEval`, 30개까지) |
| `eval-runners.ts` | 평가의 실행기(`CaseRunner`): 실물(`realRunner`, Agent SDK 로 그 판의 서버 하나만 붙인다) · 시험(`scriptedRunner`, 모델 없이 기대한 도구를 부른다) · 고르기(`evalRunnerFor`: `KERNEL_EVAL_RUNNER=scripted` → 실물 모드 → 없음) |
| `app-tool-filter.ts` | 스토어의 목록으로 설치한 앱의 보일 도구와 조직이 「막기」로 정한 도구(`toolFilterOf`). 도구 목록 · 화면의 도구 부르기 · 화면의 목록 · 모델의 맥락이 함께 거른다. 커넥터의 도구 권한은 `tool-permissions.ts`(2026-11-08): 앱의 정책 읽기(`toolPermissionsOf` · `toolPermissionsOfTenant`, 조직의 누구나)와 고치기(`changeToolPermissions`: 소유자만, 설치한 앱만, 도구 이름 200자 · 한 번에 500줄). 조직의 한계라서 정하지 않은 도구는 지금 동작 그대로다. 앱을 지워도 정책 줄은 남아(`removeApp` 은 지우지 않는다) 같은 번호로 다시 설치하면 한계가 그대로 걸리고, 지우는 길은 소유자의 정하지 않음뿐이다. 막은 도구는 도구 목록 읽기가 실패해도 `disallowedTools` 에 늘 든다 세션에 싣는 일은 `app-turn.ts` 가 한다 |
| `sessions.ts` | `registry` · `turns` · `catalog` · `instances` · `wake` 를 모아 내보낸다 |

## 지키는 것

- ⚠ **커널 함수는 부르는 조직과 부르는 쪽을 담은 설정(`config`)을 늘 인자로 받는다. 기본값을 두지 않는다**(12단계). 창은 요청마다 관문이 세운
  설정을 넘기고, 사람 없이 도는 길은 장부의 줄(`kernelForRow`) · 서명한 열쇠(`grantTenant`) · 조직 모두(`eachTenant`)로 시스템의 설정을 세운다.
  모듈 스코프에 조직을 두지 않는다. 메모리의 세션을 번호로 찾을 때는 `liveIn` 으로 조직과 보기 판정을 함께 견준다
  (`docs/decisions/2026-11-05-행위자는-요청마다-경계에서-넘기고-조직은-쿠키에-둔다.md`).
- ⚠ **채널 · 스레드 · 세션을 볼 수 있는지는 도메인의 `canSeeChannel` · `canSeeSession` 이 판정한다.** 목록 · 상세 · 바꾸기 · 메모리의 세션 찾기가 모두
  지난다. 판정의 재료(명부 · 세션이 선 자리)는 `access.ts` 가 장부에서 읽어 넘긴다. 에이전트를 부르려면 그 채널의 구성원이어야 하고(`not-member`),
  승인은 그 차례를 시작한 사람만 한다(`not-starter`)(`docs/decisions/2026-11-05-조직-안의-채널은-공개와-비공개로-나누고-DM-은-그-사람-것이며-에이전트는-보는-사람의-범위-안에서만-꺼낸다.md`).
- ⚠ **조직이 처음 설 때 필요한 것은 `foundTenant` 하나가 세운다(12c).** 조직을 세우는 새 길을 더하면 이 함수를 지나게 한다. 뺀 사람은 관문이
  요청마다 소속을 다시 읽어 다음 요청부터 막히고, 초대는 초대받은 이메일로 들어온 사람만 받는다
  (`docs/decisions/2026-11-05-조직은-사람이-세우고-초대는-이메일에-묶인-링크로-하며-뺀-사람은-다음-요청부터-막는다.md`).
- ⚠ **에이전트는 그 대화를 보는 사람이 볼 수 없는 것을 꺼내지 않는다(12b).** 시스템 도구의 채널(`reach`) · 드라이브 API · 펼치는 기억이 그 세션의 청중
  (`audienceOf`)의 범위로 좁혀진다. 새로 무언가를 꺼내는 도구를 더하면 같은 범위(`rangeOfSession`)를 지나게 한다.
- ⚠ **에이전트는 지금 대화의 청중보다 넓은 자리에 쓰지 않는다(12b 의 쓰기 쪽).** 비공개 채널의 차례는 그 채널에만 쓴다. DM 은 DM 을 연 사람이 쓸 수 있는 자리면
  권한 방식과 상관없이 그 사람에게 묻고, 허락한 호출만 쓴다(2026-11-06, `widening.ts`). 채널에 쓰는 도구는 `widerThanAudience` 를, 드라이브 쓰기는 드라이브 API 를
  지난다(도메인의 `*WriteVerdict`). 새로 쓰는 도구를 더하면 같은 판정을 지나게 하고, 물을 자리면 `widens` 를 둔다. 허락이 없으면 처리기가 거절하는 쪽으로 닫혀야 한다.
- ⚠ **드라이브 파일의 공유를 넓히는 것은 사람만 한다**(`drive-shares.ts`). 시스템 도구와 앱 API 에는 공유하는 길을 열지 않는다. 파일 하나를 읽고 쓰는 새 길은
  `drive.ts` 의 `fileAccess` 를 지나게 해야 공유받은 공간 · 청중의 범위 · 쓰기 쪽 판정이 함께 걸린다
  (`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`).
- ⚠ **깨운 차례는 그 세션이 쓰던 모델 · 노력 · 권한 방식을 잇는다**(`turn-options.ts`). 정한 것은 그 차례의 `user.said` 에 적는다.
- ⚠ **세션 · 사건 · 프로젝트 · 정의 · 인스턴스 · 팀 · 드라이브는 장부(`config.store`)에 둔다.** 커널은 장부의 포트만 알고 어댑터를 부르지
  않는다(어댑터끼리는 부르지 못한다). 창이 서버를 띄울 때 `installStore` 로 파일이나 Postgres 장부를 넣는다.
- ⚠ **드라이브 파일의 바이트는 바이트 저장소(`config.bytes`)에 있고 장부는 판마다 그 자리만 든다.** 드라이브의 파일을 읽고 쓰는 새 길은
  `drive-bytes.ts` 를 지나게 하고 장부의 드라이브 메서드를 바로 부르지 않는다. 바이트를 먼저 두고 장부에 적는 차례를 지켜야 장부의 판이 없는
  바이트를 가리키지 않는다(`docs/decisions/2026-11-05-드라이브의-바이트는-바이트-저장소에-두고-장부는-자리만-든다.md`).
- ⚠ **배포의 세션은 머리의 `seat` 이 가리키는 자리의 작업 폴더에서 일하고(`seats.ts`, 공간은 `seat-drive.ts` 가 맞춘다) 정의의 버전을 고정한다.** `seat` 이 없으면 그 세션의
  자리를 다시 정한다. 옛 홈(`~/.os-playground/homes`, 테스트는 `KERNEL_HOMES`)은 컴퓨터와 배포 카드만 가리키고 세션은 그곳에서 일하지 않는다(실행 구조 노트의 C-3). 메모리는 홈에 펼치지 않고 서버가 조합해 넣으며(`memory-context.ts`) 자동 메모리는 끈다(`docs/decisions/2026-11-06-메모리는-공간의-memory-폴더이고-세션은-프로젝트-팀-에이전트의-MEMORY-md-를-받는다.md`).
- ⚠ **작업 폴더는 저장소 밖이다.** 저장소 안에 두면 에이전트가 이 저장소의 CLAUDE.md 를 읽고 git 뿌리가 이 저장소가 된다.
- ⚠ **SDK 에 넘기는 환경을 새로 짠다.** 바깥 클로드 코드 세션의 `CLAUDE*` · `ANTHROPIC_*` 를 걷고, `CLAUDE_CONFIG_DIR` 을
  `.sessions/.claude` 로 돌린다. 사람의 `~/.claude` 설정은 읽지 않고 작업 폴더의 설정과 로컬 설정만 읽는다(`SETTING_SOURCES`).
  「항상 허용」의 규칙이 로컬 설정에 적히므로 로컬 설정을 빼면 다음 차례가 다시 묻는다.
- ⚠ **권한 방식의 기본은 실물 앱처럼 「자동」(`auto`)이다.** 자동이면 SDK 가 사람에게 묻지 않는다. 승인 카드를 보려면 입력칸에서
  「승인 요청」(`default`)을 고른다. 녹취마다 고른 방식은 그 녹취의 `user.said` 에 남아 있다.
- ⚠ **한 세션에 차례는 하나씩만 돈다.** 도는 동안 온 말은 대기열에 서고, 「지금 보내기」는 도는 차례를 멈춘 뒤 그 말을 보낸다.
  차례마다 `query()` 를 새로 열기 때문에 도는 차례에 말을 끼워 넣지 못한다.
- 듣지 않는 훅은 훅이 기본 동작을 대신하는 `WorktreeCreate` · `WorktreeRemove` 둘뿐이다. `real.test.ts` 가 SDK 의 목록과 대조한다.
- 재생으로 이어 말하면 녹취의 다음 차례(`splitTurns`)를 낸다. 녹취의 말과 다르면 그 차례만 `session.failed` 로 멈춘다.
- 실물 녹취를 다시 뜨면 `recorded.test.ts` 와 창의 e2e 가 단언한 수치(도구 수 · 턴 · 비용)를 새 녹취에 맞춰 고친다.
- ⚠ **깨울 때마다 실행 한 줄을 먼저 잡고 세션을 연다.** 장부가 같은 예약 시각 · 같은 사건 번호를 한 번만 받아 깨우는 쪽이 둘이어도
  세션은 하나다. 로컬의 30초 시계와 배포한 서버의 시계 창구(`tickClock`)가 함께 불러도 같다(`scheduler.test.ts`). 일시 중지는 일정과
  웹훅만 막고 지금 실행은 둔다. 시계는 넣어 받는다(`now`)
  (`docs/decisions/2026-11-05-깨우기는-실행을-먼저-잡고-Standard-Webhooks-로-받는다.md`).
- ⚠ **앱 이벤트는 구독(`pending`)을 장부에 먼저 적고 `events/subscribe` 를 보낸다.** 앱이 구독을 받기 전에 콜백으로 확인 요청을 보내기
  때문이다. 깨운 실행은 웹훅 실행이고 `source` 에 앱과 사건이 남는다. 사건의 data 는 말이 아니라 `app-event.json` 으로 붙인다
  (`docs/decisions/2026-11-05-앱이-배포를-깨우는-길은-MCP-Events-의-웹훅-하나다.md`).
- ⚠ **시스템 도구는 배포가 연 세션에만 붙고, 서버 이름 `os` 는 커널이 쓴다.** 정의나 앱이 같은 이름을 적으면 명세에서 빼고 `linkedMcp` 로
  잇는다(`real.ts` 의 `turnSpec`). 묻지 않는 것은 읽기만 하는 도구뿐이고, 들어온 값은 처리기가 Effect Schema 로 다시 확인한다
  (`docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md`).
- ⚠ **재생은 도구를 돌리지 않는 것이 기본이다.** 녹취의 결과를 그대로 낸다. 입력에 녹취를 뜬 날의 장부 번호가 없는 시스템 도구만 `replays` 를
  켜고, 재생에서도 녹취의 입력으로 지금의 세션의 자격으로 처리기를 다시 부른다(`coordinator.send` · `thread.done`). 사건은 여전히 녹취의 것을 낸다.
- ⚠ **에이전트는 받은편지함에 올리지 않는다(2026-11-06, 사람의 결정).** 받은편지함은 앱의 `notify` 가 쓰는 자리이고, 시스템 도구 `inbox.report` 는 걷었다.
- ⚠ **채널 스레드의 세션은 차례마다 브리핑을 받는다**(`turns.ts`). 브리핑은 모델 입력 맨 앞에 붙고 `user.said` 는 그대로라 재생도 같은 말로 녹취를
  찾는다. **코디네이터의 채널 세션은 채널마다 하나이고 끊지 않는다.** 코디네이터에게 가는 말(멘션 없는 말 · 코디네이터를 부른 말 · `coordinator.send`)이
  모두 그 세션에 오고 답은 그 말이 온 스레드에 선다. 스레드가 끝나면(`thread.done` · 사람의 「완료하기」) 커널이 그 세션을 곧바로
  깨운다(날짜별 일지는 2026-11-06 에 걷었다). 중간 차례와 채널 세션 자신의 차례는 아무것도 깨우지 않아 고리가 서지 않는다. 하루 끝 정리는 없다
  (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것 2」 · 「만들며 더 정한 것(10c-5)」).
- ⚠ **에이전트끼리 전하는 말은 사람의 말 하나 뒤에 세 번까지다**(`system-tools/relay-chain.ts`). 사슬은 전한 말의 꼬리표(`relay`)에 실려 다니고
  깊이로 센다. 넘으면 거절만 하고 받은편지함에는 알리지 않는다. 스레드 끝으로 깨운 차례는 새 사슬이다. 전한 말의 글에는 이름 · 번호를 넣지 않고
  꼬리표와 받는 차례의 브리핑에만 싣는다. 그래야 재생이 같은 말로 녹취를 찾는다.
- ⚠ **원격 앱의 토큰은 금고에 봉인해 두고 커널 밖으로 내지 않는다.** 밖에 주는 것은 커널의 MCP 클라이언트와 실물 차례의 `mcpServers` 머리에
  싣는 `Authorization` 값뿐이다. 흐름(state · code_verifier · issuer)도 봉인해 금고에 둔다. 배포한 창은 `KERNEL_VAULT_KEY` 를 꼭 넣는다
  (`docs/decisions/2026-11-05-원격-앱의-OAuth-와-자격-증명-금고와-MCP-2026-07-28.md`). 갱신은 장부의 잠금 안에서만 하고, 열쇠를 돌릴 때는
  앞선 열쇠를 `KERNEL_VAULT_KEY_PREVIOUS` 로 함께 넣는다(`docs/decisions/2026-11-05-배포한-창에서-앱이-깨지는-자리를-장부와-DB-잠금과-열쇠-꾸러미로-막는다.md`).
- ⚠ **템플릿은 부른 설정의 조직에서 읽고, 넣는 것은 모두 넣는 조직의 설정으로 만든다.** 넣는 동안 세션은 열지 않는다. 팀원의 소개는
  결과에 싣기만 하고, 창의 넣기 창구가 넣은 직후 `introduceMembers` 로 올린다(`docs/decisions/2026-11-05-팀-템플릿-v0-의-모양.md`).
- ⚠ **앱이 가진 권한은 부를 때마다 장부의 동의로 다시 셈한다**(`withGrants`). 열쇠에는 권한을 싣지 않아 동의를 거두면 다음 부름부터 막힌다. 앱 API 의
  판정은 `app-api.ts` 의 `call` 한 곳을 지나고, 새 API 도 그 함수로 감싼다
  (`docs/decisions/2026-11-05-앱에게-더-주는-것은-설치할-때-동의받고-부를-때마다-판정한다.md`).
- ⚠ **배포는 환경을 가리키고, 배포마다 컴퓨터 하나가 그 설정으로 뜬다.** 고용하면 세우고, 배포의 세션을 열 때 이어 쓰며(멈춰 있으면 뜬 설정 그대로),
  보관하면 멈춘다. 세션은 실제로 돈 환경을 적고(배포의 세션은 컴퓨터가 뜬 환경, 배포 없는 세션은 기본 환경), 배포의 세션은 머리에 컴퓨터가 뜬 환경 · 설정의 지문 · 뜬 때를 남긴다.
  로컬 어댑터는 네트워크 · 패키지 · 자원 · 드라이브를 지키지 않는다(`docs/decisions/2026-11-05-환경은-Managed-Agents-모양을-따르고-배포가-가리킨다.md`).
- ⚠ **커넥터 · 프로필 · 묶음 · 판 · 제출 · 목록은 전역 표다.** 설치 · 동의 · 금고는 부른 조직의 표에 둔다. 누가 무엇을 고치는지는 커널이 판정하고
  (`ownsConnector` · `isReviewer` · 제출의 `move`), 스토어는 묶음을 사람 손으로 게시하기 전에는 다른 조직에 보이지 않는다
  (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`).
- ⚠ **범위가 모자라면 그 도구만 막는다**(2026-11-06). 403 `insufficient_scope` 는 줄을 「다시 연결」로 적지 않고 모자란 범위 · 막힌 도구를 적는다. 줄 전체를
  「다시 연결」로 두는 것은 토큰이 무효(`invalid_token`)이거나 갱신이 거절(`invalid_grant`)됐을 때뿐이다. 범위는 사람이 「권한 더 받기」로 늘리고, 커널은 인가 흐름을 열지 않는다
  (`docs/decisions/2026-11-05-원격-앱의-OAuth-와-자격-증명-금고와-MCP-2026-07-28.md` 「다시 정한 것」).
- ⚠ **앱의 토큰은 그 대화의 청중이 정한 주인의 줄에서 꺼낸다.** DM 은 그 사람, 비공개 채널은 그 채널, 나머지는 조직 공개 줄이고, 주인의 줄이 없으면 조직
  공개 줄로 간다. 사람의 토큰은 채널의 차례에 싣지 않는다. 앱 화면 안에서는 연결하지 않는다
  (`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
- ⚠ **배포가 채널 · 조직의 자리에서 부르면 소유자가 앱에 등록한 그 배포의 에이전트 계정이 먼저다**(`callChain`, `app-auth/agents.ts`). DM 에서는 보지 않고,
  그 줄이 「다시 등록」이어도 아래 줄로 내려가지 않는다. 등록은 조직 소유자만 하고 비밀이 오가지 않으며, 보관 · 앱 지우기 · 거두기에 앱의 등록을 지운다
  (`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`).
- ⚠ **환경의 금고 줄(「앱 자격 증명」)은 커널이 지킨다.** 세션 · 배포에 묶인 앱 서버 부름은 `withSessionCredentials` · `withDeploymentCredentials` 를
  지난 설정으로 부르고, 새 길을 더하면 같은 함수를 지나게 한다. 빠진 앱은 연결하지 않은 앱과 같은 길로 간다
  (`docs/decisions/2026-11-05-배포한-창에서-앱이-깨지는-자리를-장부와-DB-잠금과-열쇠-꾸러미로-막는다.md`).
