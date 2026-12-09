같은 말이 제품마다 다른 뜻일 수 있습니다(「세션」 · 「토큰」 · 「작업」). 제품을 함께 보고, 코드 이름으로 저장소를 검색합니다.

> [!NOTE]
> 용어의 정본은 저장소마다 `docs/용어.md`(harmony-agent), `.claude/rules/glossary/drive.md`(higgs), `.claude/rules/glossary/orbital.md`(orbital)입니다.

## Harmony OS

| 말 | 뜻 | 코드 |
|---|---|---|
| 조직 | 데이터의 가장 바깥 경계. 사람이 세운다 | `os.tenant` · `foundTenant` |
| 프로젝트 | 일이 일어나는 자리. 채널 · 보드 · 공간 · 트리거를 갖고 만든 사람만 다룬다 | `os.project` · `canControlProject` |
| 기본 프로젝트 | 사람마다 하나인 비공개 프로젝트. 하모니와 이야기하는 자리이고 지우지 못한다 | `is_default` · `ensureDefaultProject` |
| 채널 | 프로젝트의 대화 본문. 코디네이터가 받는다 | `channels.ts` · `routeOf` |
| 스레드 | 본문 메시지 아래의 대화. 멘션하면 그 아래에 세션이 선다 | `thread.open` · `thread.done` |
| 세션 | (스레드, 고용한 에이전트)마다 하나인 주고받기. 「대화」라 부르지 않는다 | `SessionEvent` |
| 턴 | 세션의 한 번 주고받기. 「차례」라 부르지 않는다 | `turnSpec` · `session.finished` |
| 이벤트 | 턴이 낸 일의 기록. 화면과 녹화가 같은 모양 | `SessionEvent` · `fold` |
| 코디네이터 | 채널의 말을 받고 일을 나누는 에이전트. 늘 하모니 | `coordinator` |
| 하모니 | 운영이 만든 에이전트 하나. 모든 프로젝트의 코디네이터 | `harmonyConfig` · `isHarmony` |
| 에이전트 정의 | 지침 · 모델 · 도구 켜기 · 앱 · 규칙 · 트리거와 그 버전. 만든 사람의 것 | `os.agent` · `os.agent_version` |
| 고용한 에이전트 | 정의 하나를 고정한 버전 · 예산 · 환경으로 고용한 것. 옛 이름 「배포된 에이전트」 | `os.agent_instance` · `AgentInstance` |
| 게시본 | 조직에 공유한 정의의 한 버전. 화면에서는 「공유된 에이전트」 | `os.agent_listing` |
| 마켓 게시본 | 모든 조직에 내놓은 버전. 심사를 지나야 선다 | `os.agent_market_listing` |
| 보드 | 프로젝트 하나의 작업 트리. 옛 「계획」을 갈음 | `task.list` · `projectBoard` |
| 작업 | 보드의 한 줄. 할 일 · 진행 중 · 막힘 · 완료 · 실패 · 취소 | `os.task` · `transition` |
| 담당 · 담당자 | 작업을 맡아 끝낼 때까지 하는 것(claim)과 그 이 | `Task.assignee` · `claimNextTask` |
| 앞선 작업 | 이 작업이 기다리는 작업(needs). 남았으면 「기다림」 | `os.task_need` · `readiness` |
| 담당 후보 | 그 작업을 담당할 에이전트를 하나로 좁힌 것 | `Task.candidateId` |
| 작업 스레드 | 작업 하나에 짝지은 스레드. 하모니의 이름으로 열린다 | `Task.threadId` · `task-threads.ts` |
| 보고 | 담당자가 부모의 담당자에게 알리는 끝남 · 막힘 · 중간 알림. 한 방향 | `reportTarget` |
| 작업 감시자 | 조직의 로그를 따라가며 준비된 할 일을 맡기는 커널의 소비자 | `task-watch.ts` |
| 프로젝트의 트리거 | 스케줄러 · 웹훅 · 앱 이벤트. 정의의 트리거를 프로젝트에 더할 때 복사 | `os.project_trigger` |
| 도구 권한 | 자동 · 늘 허용 · 늘 묻기 · 끄기. 조직 → 고용한 에이전트 → 세션의 세 겹 | `ToolChoice` · `PermissionRule` |
| 실행 주체 | 턴의 앱과 연결이 누구의 것인지. 프로젝트를 만든 사람 | `runnerOf` |
| 자리 | 대화가 일어나는 곳. 지금은 프로젝트 채널 | `seatOf` · `seats.ts` |
| 컴퓨터 | 고용한 에이전트 × 자리마다의 샌드박스 | `ComputerHost` · `runner/` |
| 환경 | 컴퓨터가 뜨는 설정. Managed Agents 의 Environment 모양 | `environments.ts` |
| 앱 | MCP 서버 + 웹훅 + 읽기 API. 설치 · 연결 · 켜기의 세 층 | `packages/apps` · `apps.ts` |
| 커넥터 | 원격 MCP 서버. 연결은 로그인 하나 | `connectors.ts` |
| 조직 앱 | 조직이 만든 스킬이 드는 앱. <앱 번호>:<이름> 으로 보인다 | `source org` |
| 시스템 도구 | 서버에서 실행되는 os MCP 도구(task · thread · drive · memory · workflow) | `system-tools/registry.ts` |
| 드라이브 · 공간 | 조직마다 하나인 파일의 자리와 그것을 권한으로 나눈 칸 | `drive_file` · `canRead` · `canWrite` |
| 메모리 | 공간의 memory/ 폴더. MEMORY.md 는 세션마다 들어간다 | `memoryPlaces` |
| 워크플로 | 노드 SDK 로 짠 코드를 격리해 돌리고 Workflow SDK 로 잇는 것 | `os.workflow` · `runWorkflow` |
| 녹화 · 테이프 | 실물 세션이 모델과 주고받은 호출. 재생은 도구를 진짜로 실행한다 | `recordings/` · `tape.jsonl` |

## Higgs

| 말 | 뜻 | 코드 |
|---|---|---|
| 드라이브 | 폴더 트리 하나와 그 이력. host 의 공간 하나가 드라이브 하나 | `DriveId` |
| 경로 | 드라이브 안의 위치. / 로 시작하고 .. 이 없다 | `DrivePath` |
| commit | 여러 파일의 변경 한 묶음과 메시지와 쓴 이. 고치지 않는다 | `CommitId` |
| base | turn 을 열 때 고정한 commit. 읽기가 보고 쓰기의 부모가 된다 | `Scope::base` |
| tree · chunk | commit 시점의 파일 목록과, 파일을 내용 기준으로 자른 조각(해시가 이름) | `Tree` · `Chunk` |
| 세션 | turn 하나 동안의 작업 상태. base 와 overlay 를 갖는다 | `Session` |
| 토큰 · 범위 | 세션이 할 수 있는 것을 담은 증표와 그 드라이브 · base · 경로 · 권한 | `Scope` · `judge` |
| host | Higgs 를 쓰는 서비스. Harmony OS 가 그 하나 | `host` |
| 서비스 키 | host 서버가 조직으로 부르는 열쇠. 해시만 저장 | `ServiceKey` |
| 보호 경로 | 에이전트가 main 에 바로 쓰지 못하는 경로 | `ProtectedPath` |
| 제안 · 변경 요청 | commit 을 main 에 합쳐 달라는 요청. 반영 · 반려 · 수정 요청 | `ChangeRequest` · `approve` |
| 드라이브 규칙 | 무엇이 제안이 되고 누가 몇 명이 반영하는지 | `Rules` |
| 충돌 | 양쪽이 같은 자리를 다르게 바꿔 합치지 못한 것. 칸 · 행 · 줄 · 문단 단위 | `Conflict` · `UnitConflict` |

## Orbital

| 말 | 뜻 | 코드 |
|---|---|---|
| 팩토리 | Orbital 의 고객. 스캐폴드와 플러그인을 만들어 파는 개발사. host 라고도 부른다 | `OrganizationId` |
| 인스턴스 | 팩토리의 고객 하나에게 선 것. 코드 저장소 + database + 도메인 | `InstanceId` · `Names` |
| 선언 파일 | 앱이 필요한 것의 이름을 적은 orbital.toml. 값은 적지 않는다 | `Manifest` |
| 권한 표 | 표마다 업무 역할마다 할 수 있는 것을 적은 db/access.toml | `Access` · `Grant` |
| 업무 역할 | 선언에 적은 역할(직원 · 팀장). 권한 표의 주어 | `Database::roles` |
| 작업(work) | 팩토리의 서버가 service key 로 열어 토큰을 감싼 것 | `Work` · `works.open` |
| 토큰 | 작업 한 번 동안의 권한. 인스턴스 하나, 프리뷰까지. 에이전트에게 가지 않는다 | `Token` · `Capability` |
| release | commit 하나와 거기서 읽은 선언 · 권한 표 · 마이그레이션 | `ReleaseId` |
| 프리뷰 · 승격 | 씨앗 데이터로 임시로 세운 것과, 사람이 승인한 release 를 운영에 올리는 일 | `Layer::preview` · `promote` |
| 리허설 | 운영 DB 의 사본에 마이그레이션을 미리 돌리는 일. 숫자만 돌아온다 | `orbital-pg` |
| router | 요청을 서비스로 가르고 세션을 확인해 서명된 신원을 싣는 것 | `orbital-router` |
| 서명된 신원 | router 가 서명한 사람 · 세션 · 업무 역할. 60초짜리 | `Claims` |
| 금고 · 단계 | 밖에서 넣는 비밀을 봉인해 둔 것과, 서로 넘어가지 않는 preview · production 칸 | `Vault` · `Stage` |
| rollout | 앱의 업데이트 하나를 인스턴스들에 물결로 밀기 · 당기기 | `orbital-source` |
| control database | 레이어의 기록을 두는 유일한 자리 | `orbital_control` |
