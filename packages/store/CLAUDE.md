# store

장부의 어댑터입니다. 포트와 계약은 `@os-playground/agents` 에 있습니다.

| 파일 | 맡는 것 |
|---|---|
| `file-store.ts` | 파일 장부. DB 없이 도는 개발용이다. 상태는 `ledger.json`, 사건은 `events/<세션>.jsonl` 에 둔다. 창과 콘솔이 같은 폴더를 쓰므로 부를 때마다 남이 바꿨는지(inode · 크기 · 시각) 보고 다시 읽으며, 상태는 옆 파일에 다 쓴 뒤 이름을 바꿔 쓴다 |
| `postgres-store.ts` | Postgres 장부(Supabase 의 `os` 스키마). RLS 는 모두 거절이라 이 서버만 읽고, 모든 질의가 `tenant_id` 로 좁힌다 |
| `postgres-db.ts` | 풀 도구(`rows` · `transaction` · `iso`)와 사람이나 배포를 가리키는 두 칸(`user_id` · `instance_id`)의 변환 |
| `postgres-projects.ts` · `postgres-teams.ts` · `postgres-drive.ts` | 표의 묶음. 프로젝트와 그 참여, 조직의 사람과 팀, 드라이브의 공간 · 파일 · 판 |
| `postgres-templates.ts` | 팀 템플릿과 그 버전(덧붙이기만 한다), 팀이 도는 템플릿. 승인자와 팀원의 배포는 jsonb 라 그 테넌트의 사람 · 배포인지는 적는 질의가 지킨다 |
| `postgres-channels.ts` | 채널 메시지(덧붙이기만 한다). 세션의 스레드 뿌리(`thread_id`)는 `postgres-store.ts` 가 읽고, (스레드, 배포)마다 세션 하나를 부분 유일 색인이 지킨다 |
| `postgres-instances.ts` | 배포의 질의: 고용 · 상태 · 실행 기록 · 웹훅 비밀. 같은 예약 시각과 같은 웹훅 사건 번호는 부분 유일 색인이 한 번만 받는다 |
| `postgres-app-subscriptions.ts` | 앱 이벤트 구독(8b). 앱 하나 · 배포 하나에 하나라서 다시 세우면 유일 제약에 걸려 번호를 두고 칸만 바꾼다 |
| `postgres-app-access.ts` | 앱의 동의(대화 공유 `share_conversations`, `20261106000500`) · 앱이 한 일(덧붙이기만 한다) · 받은편지함 · 앱의 다시 깨우기(9단계). 다시 깨우기는 `status = 'pending'` 인 행만 끝내 깨우는 쪽이 둘이어도 하나만 받는다 |
| `postgres-app-credentials.ts` | 앱의 자격 증명 금고(7b-2). (테넌트, 앱)이 기본 키이고, 봉인한 글은 받은 그대로 적고 돌려준다. 잠금은 트랜잭션 하나의 advisory lock(`hashtextextended`, `lock_timeout` 15초)이라 함수가 여럿이어도 하나씩 들인다 |
| `postgres-app-installations.ts` | 설치한 앱(`os.app_installation`, `20261105900300`). (테넌트, 앱)이 기본 키이고 매니페스트와 출처(`source`, 7c)는 jsonb 그대로다. 다시 설치하면 처음 설치한 때를 둔다 |
| `postgres-marketplace.ts` · `postgres-app-store.ts` | 앱 스토어의 전역 표(7c, `20261106000000` · `20261106000100` · `20261106000200` · `20261106000300` · `20261106000400`): 프로필 · 커넥터(정준 주소 `url_key` · 슬러그가 유일 · 로고 경로) · 스캔 · 묶음 · 판((묶음, 해시)가 유일 · 로고) · 제출 · 심사의 사건 · 목록(보일 도구). tenant_id 가 없고, 유일 제약에 걸리면 던지지 않고 메모리 장부와 같은 까닭으로 답한다 |
| `postgres-app-evals.ts` | 평가 케이스와 평가 실행(7d-4, `20261106000600`). 묶음의 것이고 전역 표다. 실행의 결과는 jsonb 그대로 둔다 |
| `postgres-identity.ts` | 조직을 가리지 않는 읽기(12단계): 조직 모두 · 사람의 소속 · 줄의 조직(배포 · 구독) · 로컬 어댑터의 계정(`os.local_account`). 이 파일의 질의만 `tenant_id` 로 좁히지 않고, uuid 꼴이 아닌 번호는 묻지 않는다 |
| `postgres-environments.ts` | 환경과 배포의 컴퓨터(13단계). 기본 환경은 부분 유일 색인이 조직마다 하나로 지키고, 지우기는 환경 행을 잡고 가리키는 배포 · 세션을 센다. 컴퓨터는 배포마다 한 줄이고 `environment_id` 는 외래 키가 아니라 뜬 환경의 기록이다 |

- ⚠ 창은 서버가 뜰 때 하나를 고른다. `DATABASE_URL` 이 있으면 Postgres, 없으면 저장소의 `.sessions/ledger`(`apps/shell/src/instrumentation.ts`).
- ⚠ Postgres 계약 · RLS(모두 거절) · 덧붙이기 전용 표의 테스트는 `DATABASE_URL` 이 있을 때만 돈다(turbo 에는 `turbo.json` 의 `env` 로 넘긴다). 로컬 클러스터는 `scripts/db-local.sh` 가
  띄우고 주소를 찍는다. 그 테스트는 테넌트를 통째로 비우므로 다른 일에 쓰는 DB 를 가리키지 않는다.
- ⚠ 표를 바꾸면 `supabase/migrations/` 에 새 파일을 더한다. 지난 마이그레이션은 고치지 않는다.
- ⚠ 기억의 기본 키는 (저장소, 범위, 경로)다(12b, `20261105900200_channel_access.sql`). 범위 없이 쌓인 지난 기억은 칸의 기본값(`org`)으로 조직 공개가 됐다.
