# store

DB 의 어댑터입니다. 포트와 계약은 `@os-playground/agents` 에 있습니다.

| 파일 | 맡는 것 |
|---|---|
| `file-store.ts` | 파일 DB. DB 없이 실행되는 개발용이다. 2026-11-18 전의 `instances` 표는 `agentInstances` 로 읽고 걷은 칸(`schedule` · `hookTarget`)과 표(`hookSecrets` · `appSubscriptions`)는 버린다. 2026-11-19 전의 실행 기록(`runs`)은 읽을 때 버린다. 상태는 `ledger.json`, 이벤트는 `events/<세션>.jsonl`, SDK 대화 기록은 `transcripts/<세션>/<키의 해시>.jsonl` 에 두고, 조직의 이벤트 로그는 `tenant-log/<조직>.jsonl` 에 덧붙이기만 하고 상태 파일을 다시 쓰지 않는다(2026-11-19). 바이트 저장소 전의 드라이브(글을 든 파일 · 버전)는 옮기기 전의 몸으로 읽고 (공간, 경로)의 해시로 파일 번호를 짓는다. 창과 콘솔이 같은 폴더를 쓰므로 호출할 때마다 남이 바꿨는지(inode · 크기 · 시각) 보고 다시 읽으며, 상태는 옆 파일에 다 쓴 뒤 이름을 바꿔 쓴다. 코디네이터가 에이전트가 아닌 옛 프로젝트 줄은 채우지 않고 그 번호를 알리며 던진다. 슬러그 전의 팀 줄은 `withSlugs` 가 팀 번호로 채운다 |
| `postgres-store.ts` | Postgres DB(Supabase 의 `os` 스키마). RLS 는 모두 거절이라 이 서버만 읽고, 모든 질의가 `tenant_id` 로 좁힌다 |
| `postgres-db.ts` | 풀 도구(`rows` · `transaction` · `iso`)와 사람이나 고용한 에이전트를 가리키는 두 칸(`user_id` · `agent_instance_id`)의 변환 |
| `postgres-projects.ts` · `postgres-teams.ts` · `postgres-drive.ts` | 표의 묶음. 프로젝트와 그 참여(코디네이터는 늘 있는 고용한 에이전트 하나 `coordinator_agent_instance_id`, `20261106001000`. 사람이 맡았거나 빈 줄이 있으면 마이그레이션이 실패한다), 조직의 사람과 팀(팀 · 프로젝트의 목적 칸은 `20261106000700`, `null` 은 아직 적은 적이 없는 것. 팀의 슬러그는 `20261106004000` 이 채우고 `(tenant_id, slug)` 가 유일하며, 동시에 만들어 겹치면 `SLUG_ATTEMPTS` 번까지 다시 선택한다. 「전체」 팀은 `ensureEveryone` 이 조직 · 사람을 세울 때 세우고 넣으며, `20261106008000` 이 지난 조직을 채우고 트리거가 삭제하기 · 비공개 · 사람 제거하기를 막는다), 드라이브의 공간 · 파일 · 버전(바이트 대신 자리 · 파일 번호, `20261105970000`. 옮기기 전의 줄은 글을 들고, 버전의 줄은 「글 → 자리」만 고친다) · 에이전트 공간 · DM 공간(`agent_instance_id` · `user_id`, 고용한 에이전트마다 · (고용한 에이전트, 사람)마다 부분 유일 색인)과 메모리 파일의 frontmatter(`drive_file.meta`, null 은 아직 읽지 않은 것, `20261106002000`) |
| `postgres-drive-shares.ts` | 드라이브 파일의 공유(`os.drive_share`, `20261105990000`). 외래 키 (file_id, tenant_id, space_id)가 주인 공간의 지금 파일을 가리켜 파일을 삭제하면 공유도 빠지고, 공유받는 공간 · 팀 · 프로젝트를 삭제해도 함께 삭제된다. 다시 공유하면 유일 제약에 걸려 권한 · 공유한 사람 · 바꾼 때만 바꾼다. 읽는 질의는 지금 파일과 두 공간을 이어 경로와 범위를 싣는다 |
| `bytes-local.ts` · `bytes-supabase.ts` · `bytes-choose.ts` | 바이트 저장소의 어댑터 둘(파일 시스템 · Supabase Storage REST, 서버 키는 `sb_secret_` 면 `apikey` 머리에만)과 선택하기(`chooseByteStore`: `DRIVE_BYTES` · `SUPABASE_URL` · `SUPABASE_SECRET_KEY` · `DRIVE_BUCKET`, Vercel 에서는 로컬을 켜지 않고 프로덕션은 적어야 켠다, 선택하지 못하면 닫힌 저장소) |
| `postgres-templates.ts` | 팀 템플릿과 그 버전(덧붙이기만 한다), 팀이 실행되는 템플릿. 승인자와 팀원의 고용한 에이전트는 jsonb 라 그 테넌트의 사람 · 고용한 에이전트인지는 적는 질의가 지킨다 |
| `postgres-channels.ts` | 채널 메시지(덧붙이기만 한다). 세션의 스레드 뿌리(`thread_id`)는 `postgres-store.ts` 가 읽고, (스레드, 고용한 에이전트)마다 세션 하나를 부분 유일 색인이 지킨다 |
| `postgres-instances.ts` | 고용한 에이전트(`os.agent_instance`, 2026-11-18 에 `os.instance` 에서 이름을 바꿨다 `20261119002000`)의 질의: 고용 · 상태 · 도구 권한. 실행 기록 `deployment_run` 과 `app_wake.run_id` 는 `20261119008000` 이 지웠다. 옛 칸 `schedule` · `hook_target` 과 표 `deployment_secret` · `app_subscription` 은 `20261119004000` 이 지웠다 |
| `postgres-project-triggers.ts` | 프로젝트의 트리거(`os.project_trigger` · `os.project_trigger_run`, `20261119001000`). 줄의 에이전트는 외래 키가 `project_invitee` 를 가리켜 빼면 줄과 실행 기록이 함께 지워진다. 비밀은 줄을 읽는 질의에 싣지 않고, 같은 줄의 같은 실행 번호는 기본 키가 한 번만 받는다 |
| `postgres-app-access.ts` | 앱의 동의((조직, 사람, 앱)마다 `os.person_app_grant`, `20261118004000`, 옛 `os.app_grant` 는 읽지 않는다) · 앱이 한 일(덧붙이기만 한다) · 받은편지함 · 앱의 재실행(9단계). 재실행은 `status = 'pending'` 인 행만 끝내 실행하는 쪽이 둘이어도 하나만 받는다 · 동의의 대화 공유(`share_conversations`, `20261106000500`) |
| `postgres-app-credentials.ts` | 앱의 자격 증명 금고(7b-2). (테넌트, 앱, 주인)이 기본 키이고(`20261105990000`), 주인은 사람의 줄(`person:`) 하나다(`20261118003000` 이 조직 · 팀 · 프로젝트 · 에이전트 계정의 줄을 지우고 `app_credential_holder_check` 를 좁혔다), 봉인한 글은 받은 그대로 적고 돌려준다. 잠금은 트랜잭션 하나의 advisory lock(`hashtextextended`, `lock_timeout` 15초)이라 함수가 여럿이어도 하나씩 들인다 · 종류(`kind`, 7c-1, 에이전트 계정 `agent` 와 주인 `agent:` 는 `20261106000800`) · 모자란 범위와 막힌 도구(`missing_scope` · `blocked_tools` jsonb, `20261106000900`, 읽을 때 모양을 확인한다) |
| `postgres-app-installations.ts` | 사람이 추가한 앱(`os.person_app`, `20261118001000`). (테넌트, 사람, 앱)이 기본 키이고 (테넌트, 사람)이 `os.member` 의 외래 키다. 그 조직의 사람(뺀 사람 제외)에게만 적고, 매니페스트 · 출처는 jsonb 그대로이며 다시 추가하면 처음 추가한 때를 둔다. 옛 표 `os.app_installation`(`20261105900300`)은 조직 앱의 등록 줄만 읽고 쓴다(`postgres-org-skills.ts`), 남은 조직 설치 줄을 지우는 일은 다음 마이그레이션이다 |
| `postgres-widget-comments.ts` | 앱 화면의 댓글(`os.widget_comment_thread` · `os.widget_comment`, `20261109004000`). 스레드는 그 조직의 세션에만 열리고(세션 외래 키 · 조직 검사), 댓글 표는 스레드를 거쳐 조직으로 좁힌다. 세션 · 스레드를 삭제하면 cascade 로 함께 삭제되고, uuid 꼴이 아닌 번호는 묻지 않으며, 지금 규칙에 맞지 않는 고정점의 스레드는 돌려주지 않는다 |
| `postgres-link-preferences.ts` | 드라이브 링크의 「항상 이 앱으로 열기」(`os.link_preference`, `20261106001100`). (테넌트, 사람, 호스트)가 기본 키이고 (테넌트, 사람)이 `os.member` 의 외래 키다. 뺀 사람에게는 적지 않고, uuid 꼴이 아닌 사람 번호는 묻지 않는다 |
| `postgres-tool-permissions.ts` | 커넥터의 도구 권한(`os.app_tool_permission`, `20261108005000`). (테넌트, 앱, 도구)가 기본 키이고 정책은 검사 제약(`allow` · `ask` · `block`)이 지킨다. 정책 없이 바꾸면 줄을 삭제한다(정하지 않은 상태). 앱은 외래 키가 아니고, 앱을 삭제해도 줄은 남는다(같은 번호로 다시 설치하면 한계가 그대로 걸린다) |
| `postgres-permission-rules.ts` | 「항상 허용」의 규칙(`os.permission_rule`, `20261111001000`). (테넌트, 자리, 사람, 도구 이름, 규칙 글)마다 한 줄이고, 규칙 글이 길 수 있어 그 md5 를 넣은 유일 색인이 지킨다. 다시 적으면 `on conflict do nothing` 으로 처음 적은 때가 남는다. 자리와 사람은 외래 키가 아니고, uuid 꼴이 아닌 사람 번호는 묻지 않는다 |
| `postgres-toggles.ts` | 자리마다 끈 커넥터 · 스킬(`os.turned_off`, `20261111003000`). (테넌트, 자리, 종류, 번호)가 기본 키이고 끈 것만 적는다. 자리는 도메인의 `toggleSeatKey` 가 지은 글이고 검사 제약(`turned_off_seat_check`)이 꼴을 지킨다. 다시 끄면 `on conflict do nothing` 으로 처음 끈 때가 남고, 켜면 줄을 삭제한다. 종류는 검사 제약(`app` · `skill`)이 지킨다. 자리와 번호는 외래 키가 아니다 |
| `postgres-marketplace.ts` · `postgres-app-store.ts` | 앱 스토어의 전역 표(7c, `20261106000000` · `20261106000100` · `20261106000200` · `20261106000300` · `20261106000400`): 프로필 · 커넥터(정준 주소 `url_key` · 슬러그가 유일 · 로고 경로) · 스캔 · 묶음 · 버전((묶음, 해시)가 유일 · 로고) · 제출 · 심사의 이벤트 · 목록(보일 도구). tenant_id 가 없고, 유일 제약에 걸리면 던지지 않고 메모리 DB 와 같은 이유로 답한다 |
| `postgres-app-evals.ts` | 평가 케이스와 평가 실행(7d-4, `20261106000600`). 묶음의 것이고 전역 표다. 실행의 결과는 jsonb 그대로 둔다 |
| `postgres-identity.ts` | 조직을 가리지 않는 읽기(12단계): 조직 모두 · 사람의 소속 · 줄의 조직(고용한 에이전트 · 구독) · 로컬 어댑터의 계정(`os.local_account`). 이 파일의 질의만 `tenant_id` 로 좁히지 않고, uuid 꼴이 아닌 번호는 묻지 않는다 |
| `postgres-membership.ts` | 구성원 제거하기 · 역할과 초대(12c, `20261105960000`). 뺀 사람은 행을 삭제하지 않고 `removed_at` 을 적는다(남긴 메시지 · 끝낸 스레드가 그 행을 가리킨다). 팀원 · 프로젝트의 초대를 삭제하는 일까지 트랜잭션 하나다. 사람은 코디네이터를 맡지 못해 코디네이터는 건드리지 않는다. 초대의 받기 · 취소는 `accepted_at is null` 인 행만 고치고, 토큰의 해시로 찾기만 조직으로 좁히지 않는다 |
| `postgres-captures.ts` | 메모리의 날것(`os.memory_capture`, `20261106004100`). (테넌트, `origin_ref`)가 유일해 같은 것을 다시 넣지 않고, 정리기는 `for update skip locked` 로 한 번만 잡으며, 잡은 때(`claimed_at`)가 맞는 줄만 끝낸다. 오래 잡힌 줄은 다시 잡힌다 |
| `postgres-transcripts.ts` | SDK 의 대화 기록(`os.sdk_transcript`, `20261106008100`). 커널의 세션 · SDK 세션 · 하위 경로마다 `seq` 차례로 쌓고, 같은 `uuid` 는 유일 색인과 `on conflict do nothing` 으로 한 번만 쌓는다. ⚠ 모델이 본 도구 결과가 모두 실리므로 `session_event` 만큼 민감하다 |
| `postgres-system-turns.ts` | `os` 창구의 턴 DB(`os.system_turn` · `system_turn_call` · `system_turn_approval`, `20261106009000`). 호출과 허락은 `delete … returning` 한 문장으로 한 번만 꺼내고, 턴을 열 때 그 세션의 만료가 지난 턴을 삭제한다 |
| `postgres-proxy-turns.ts` | 대리 창구의 턴 DB(`os.proxy_turn`, `20261107001000`). 위 서버와 그 비밀은 커널이 금고로 봉인한 글(`sealed`)로만 적고, 턴을 열 때 그 조직의 만료가 지난 턴을 모두 삭제한다 |
| `postgres-tenant-log.ts` | 조직의 이벤트 로그와 소비자의 커서(`os.tenant_log_head` · `os.tenant_event` · `os.tenant_log_cursor`, `20261119009000`). 덧붙이기는 머리 줄을 upsert 로 올리고 같은 문장에서 그 번호로 넣어 같은 조직의 덧붙이기가 머리 줄의 잠금에서 줄을 선다(커밋 차례 = 번호 차례). `os.append_only` 로 고치지 못하고, 「다시 맞추기」는 커서 바로 다음 번호의 줄이 없는 것으로 안다. 커서는 저장된 값이 `from` 일 때만 고친다 |
| `postgres-environments.ts` | 환경과 고용한 에이전트의 컴퓨터(13단계). 환경은 만든 사람(`created_by`, 필수)의 것이고 목록 · 기본 환경은 그 사람으로 좁힌다. 기본 환경은 부분 유일 색인이 (조직, 사람)마다 하나로 지키고(`20261119010000`), 삭제하기는 환경 행을 잡고 가리키는 고용한 에이전트 · 세션을 센다. 컴퓨터는 고용한 에이전트마다 한 줄이고 `environment_id` 는 외래 키가 아니라 뜬 환경의 기록이다. 비밀은 `secrets` jsonb(`20261108004000`)에 봉인한 채로 두고 환경을 읽을 때는 이름만 낸다 |

- ⚠ 창은 서버가 뜰 때 하나를 선택한다. `DATABASE_URL` 이 있으면 Postgres, 없으면 저장소의 `.sessions/ledger`(`apps/shell/src/instrumentation.ts`).
  바이트 저장소도 그때 `chooseByteStore` 로 선택한다. Storage 어댑터는 원격에 붙지 않고 `fetch` 를 흉내 낸 테스트(`bytes.test.ts`)로만 잰다.
- ⚠ Postgres 계약 · RLS(모두 거절) · 덧붙이기 전용 표의 테스트는 `DATABASE_URL` 이 있을 때만 실행된다(turbo 에는 `turbo.json` 의 `env` 로 넘긴다). 로컬 클러스터는 `scripts/db-local.sh` 가
  띄우고 주소를 찍는다. 그 테스트는 테넌트를 통째로 비우므로 다른 일에 쓰는 DB 를 가리키지 않는다.
- ⚠ 표를 바꾸면 `supabase/migrations/` 에 새 파일을 더한다. 지난 마이그레이션은 고치지 않는다.
- ⚠ 「조직의 사람」을 묻는 질의는 뺀 사람(`os.member.removed_at`)을 세지 않는다(`IN_TENANT` · 명부 · 소속). `os.member` 를 새로 읽는 질의를 더하면 같은 조건을 건다(12c).
- ⚠ 옛 기억(`os.memory`)의 기본 키는 (저장소, 범위, 경로)다(12b, `20261105900200_channel_access.sql`). 2026-11-06 부터 메모리는 드라이브 공간의 `memory/` 이고 옛 표는
  옮기는 길(커널의 `memory-move.ts`)만 읽는다. 표를 삭제하는 일은 다음 마이그레이션의 몫이다.
