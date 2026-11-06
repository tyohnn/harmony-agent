# ledger

장부의 포트(`Store`)와 메모리 장부, 계약 테스트 한 벌입니다. 파일 장부와 Postgres 장부는 `@os-playground/store` 에 있습니다.
포트는 연산마다 메서드 하나이고, 세 구현을 이 패키지의 계약(`@os-playground/ledger/contract`)이 함께 잽니다. 세션 한 줄(`SessionRecord`)과
사건도 여기서 다룹니다(표는 `sessions` 스키마).
도메인 패키지끼리의 의존은 `ledger → collab → agents → org` 한 방향이고, 그 아래에 `apps` · `session` 이 있습니다. 표는 같은 이름의 스키마에 둡니다(`ledger` 의 세션 표만 `sessions` 스키마).

| 파일 | 맡는 것 |
|---|---|
| `store.ts` | 장부의 포트. 세션 · 사건 · 프로젝트 · 정의 · 인스턴스(상태 · 실행 기록 · 웹훅 비밀 · 앱 이벤트 구독) · 메모리 · 사람 · 팀 · 드라이브 · 팀 템플릿 · 채널 메시지 · 앱의 동의와 한 일 · 받은편지함 · 앱의 다시 깨우기 · 앱의 자격 증명 금고와 그 잠금 · 설치한 앱 · 환경과 배포의 컴퓨터 · 끝난 스레드 · 구성원 빼기와 역할 · 초대 · 드라이브 파일의 공유의 연산마다 메서드 하나. 조직을 가리지 않는 읽기는 조직 모두 · 사람의 소속 · 줄의 조직 · 로컬 계정(이메일 · 사람 번호) · 토큰의 해시로 찾는 초대뿐이다(관문 · 사람 없이 도는 길 · 초대 링크만 쓴다). 뺀 사람은 명부 · 소속에서 빠지고 팀원 · 프로젝트의 초대 · 진행 담당에서도 빠지며 남긴 것은 남는다(12c). 세션은 연 사람(`openedBy`)을 적는다. 팀 · 프로젝트는 공개 여부를 늘 채워 돌려주고 목적은 적은 그대로 돌려주며(칸이 없으면 아직 적은 적이 없고 빈 글은 비운 것, `setTeamPurpose` · `updateProject`), 기억은 범위(`scope`, 없으면 조직 공개)마다 따로 쌓인다(12b). 배포와 세션은 환경을 가리킨다(`environmentId`, 비면 기본 환경). 구독 · 자격 증명 · 설치한 앱의 모양은 `@os-playground/apps` 의 `AppSubscription` · `AppCredential` · `AppInstallation` 이다 |
| `ledger.ts` | 메모리 장부의 상태와 갈고리(`LedgerHooks`). 표가 늘면 칸을 더하고 옛 칸은 고치지 않는다 |
| `memory-store.ts` | 메모리 장부. 계약의 기준이고, 갈고리를 걸면 파일 장부가 된다. 표의 묶음은 `memory-projects.ts` · `memory-teams.ts` · `memory-drive.ts` · `memory-drive-shares.ts`(공유, 지운 파일의 공유는 `memory-drive.ts` 가 함께 지운다) · `memory-deployments.ts` · `memory-app-subscriptions.ts` · `memory-templates.ts` · `memory-channels.ts` · `memory-app-access.ts` · `memory-inbox.ts` · `memory-app-credentials.ts`(잠금은 장부 안의 사슬) · `memory-app-installations.ts` · `memory-environments.ts` · `memory-identity.ts` · `memory-membership.ts`(구성원 빼기 · 역할 · 초대) · `memory-app-evals.ts`(7d-4) |
| `contract.ts` | 장부의 계약 테스트 한 벌(`@os-playground/ledger/contract`). **테스트 이름이 장부의 규칙이다.** 묶음은 `contract-teams.ts` · `contract-drive.ts` · `contract-drive-shares.ts`(공유는 파일 하나 · 공간 하나에 한 줄, 파일을 지우면 공유도 지운다) · `contract-deployments.ts` · `contract-app-subscriptions.ts` · `contract-templates.ts` · `contract-channels.ts` · `contract-app-access.ts` · `contract-app-credentials.ts`(잠금은 갱신을 동시에 두 번 불러도 하나씩 들인다) · `contract-app-installations.ts` · `contract-environments.ts` · `contract-identity.ts`(두 조직이 섞이지 않는지를 표마다 한 번에 잰다) · `contract-membership.ts`(초대 받기 · 취소는 한 번만, 뺀 사람은 다시 적히지 않는다) · `contract-marketplace.ts` · `contract-app-store.ts`(7c 의 전역 표: 프로필 · 커넥터 · 스캔 · 묶음 · 판 · 제출 · 심사의 사건 · 목록) · `contract-app-evals.ts`(7d-4 의 평가 케이스 · 실행) |

- ⚠ 읽기는 모두 테넌트로 좁힌다. 다른 테넌트의 행은 없는 것으로 답한다.
- ⚠ 장부의 규칙을 바꾸면 `contract.ts` 의 테스트 이름부터 고치고, 메모리 · 파일 · Postgres 구현이 모두 지나게 한다.
- ⚠ 자격 증명의 봉인한 글(`sealed` · `pending`)은 장부가 풀지 않고 받은 그대로 돌려준다. 봉인과 풀기는 커널의 몫이다.
- ⚠ 장부의 드라이브는 바이트를 들지 않고 판마다 바이트의 자리만 든다. 바이트를 두고 받는 일은 커널이 바이트 저장소로 한다. 옮기기 전의 판(`inline`)을
- ⚠ 장부는 참조가 맞는지(그 테넌트의 팀 · 사람 · 배포인지)만 지킨다. 누가 무엇을 읽고 쓰고 맡는지는 `team.ts` · `drive.ts` 가 판정한다.
- ⚠ 공유는 파일의 번호를 가리키고 경로는 읽을 때 지금 파일에서 싣는다. 파일을 지우면 공유도 함께 지운다. 누가 공유하고 공유받은 파일을 읽는지는 `drive-share.ts` 가 판정한다.
- ⚠ 템플릿의 지난 버전은 고치지 않는다. 팀이 도는 템플릿은 출처를 번호로만 적고 채운 내용을 통째로 들어, 출처가 바뀌거나 사라져도 넣은 버전으로 돈다.
- ⚠ 장부는 기본 환경이 조직마다 하나인지와, 배포가 새로 가리키는 환경이 그 테넌트의 보관하지 않은 것인지만 지킨다. 기본 환경을 언제 세우고 세션이 어느 환경을 적는지는 커널이 정한다.
- ⚠ 자격 증명의 줄은 (테넌트, 앱, 주인)마다 하나이고 잠금도 주인마다다. 주인을 싣기 전의 줄은 조직 공개(`org`)로 읽는다.
- ⚠ 자격 증명의 잠금(`lockAppCredential`)은 서버가 여럿이어도 하나씩 들여야 한다. 메모리 · 파일 장부는 프로세스 안에서, Postgres 는 DB 의 advisory lock 으로 지킨다.
