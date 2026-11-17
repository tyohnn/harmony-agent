# DB 는 Managed Agents 모양을 따른다

- 날짜: 2026-11-04
- 근거: 계획 페이지의 댓글(「DB 구조 및 데이터 모델 짤때는 anthropic management api를 참고하고 활용하기. 그게 딱 우리가 원하는 에이전트 부분임」)
- 위치: `supabase/migrations/20261104000001_os_schema.sql` · `packages/agents` · `packages/store`

## 무엇을 정했나

4단계의 표와 5단계의 정의 · 인스턴스를 Anthropic Managed Agents API 의 객체 모양으로 짓는다. 이름과 칸을 그대로 빌리고,
실행이 Anthropic 의 컨테이너가 아니라 Agent SDK(클로드 코드)라서 생기는 차이만 우리가 더한다.

| 우리 표 | Managed Agents | 빌린 규칙 |
|---|---|---|
| `agent` · `agent_version` | Agent 와 그 버전 | 바꾸면 버전이 1 부터 차례로 오르고 지난 버전은 고치지 않는다. 바뀐 것이 없는 수정은 지금 버전을 돌려준다. 버전을 주고 고치면 어긋날 때 거절한다 |
| `environment` | Environment | 작업 폴더의 프레임이다. 표만 세우고 아직 커널이 읽지 않는다(본보기 저장소 하나) |
| `session` · `session_event` | Session 과 이벤트 | 세션은 정의의 버전을 고정한다. 이벤트는 덧붙이기만 한다 |
| `memory_store` · `memory` · `memory_version` | Memory store · Memory · Memory version | 바꿀 때마다 불변 버전이 쌓이고 누가 바꿨는지(세션 · 사람)를 적는다. 파일 하나는 100KB 까지다 |

우리가 더한 것은 넷이다.

- **tenant · member**: Managed Agents 의 워크스페이스에 해당한다. 모든 표가 `tenant_id` 를 갖고, 자식 표는 (부모 번호, `tenant_id`)
  복합 키로 부모를 가리켜 다른 테넌트의 부모에 매달리지 못한다. RLS 는 모두 거절하고, 테넌트로 좁히는 일은 서버가 한다
  (`2026-11-04-RLS-는-모두-거절하고-서버가-읽는다.md`).
- **instance**: 고용이다. 정의 하나에 자기 홈 폴더와 메모리 저장소를 붙인다. Managed Agents 에는 이 객체가 없고, 「에이전트
  설정 하나를 여럿이 쓰고 메모리 저장소를 사람마다 따로 붙이는」 방식이 같은 일을 한다. 설계 노트의 정의와 인스턴스가
  이 모양이라 표로 세웠다.
- **project · project_message**: 스레드 여럿과 코디네이터에게 한 말이다.
- **훅**: 정의의 칸에 Agent SDK 훅(이벤트 · 명령)을 더했다. 권한 방식(`auto` · `default` 등)도 같은 이유로 더했다.

## 메모리를 세션에 붙이는 법

Managed Agents 는 클라우드 샌드박스에 저장소를 `/mnt/memory/<이름>/` 으로 붙이고, 자체 호스팅 샌드박스에서는 저장소를
다운로드해 주기적으로 맞춘다. 우리 실행은 사람의 컴퓨터에서 실행되는 클로드 코드라 자체 호스팅 쪽을 따른다. 턴을 시작할 때
저장소를 인스턴스 홈의 `.memory/<이름>/` 에 펼치고(어긋나면 저장소가 이긴다), 턴이 끝나면 바뀐 파일을 그 세션의 버전으로
적는다. 시스템 프롬프트에는 Managed Agents 처럼 그 위치를 알리는 짧은 텍스트를 붙인다.

## 로컬에서 테스트하는 법

도커 없이 테스트한다. `scripts/db-local.sh` 가 Postgres 16 클러스터를 `.sessions/pg` 에 실행하고, Supabase 에 이미 있는 것(역할 셋과
`auth.uid()`)만 흉내 내는 레이어(`supabase/local/supabase-stub.sql`)을 깐 뒤 마이그레이션을 적용한다. 계약 테스트와 e2e 가
`DATABASE_URL` 로 그 클러스터를 쓴다.

## 아직 하지 않은 것

- **원격 Supabase 프로젝트**: 계획은 서울 리전에 프로젝트 하나를 새로 두는 것이다. 원격 DB 에 쓰는 일은 사람의 확인을 받는
  규약이라 만들지 않았다. 마이그레이션은 Supabase 에 그대로 적용할 수 있게 썼다(레이어 파일은 적용하지 않는다).
- **로그인**: 5단계 계획의 「Supabase Auth 의 로컬 계정 하나」는 Auth 서버가 있어야 한다. 그때까지 셸은 로컬 테넌트 하나로 실행된다.
- **vault · deployment**: 자격 증명은 7단계(App SDK), 예약 실행은 8단계(실행하기)에서 같은 모양으로 들인다.
- **스킬**: 정의의 칸과 표에는 있지만 SDK 에 넘기지 않는다. 실물 녹화로 확인한 뒤에 넘긴다.

## 보조 설명: 정의의 칸과 인스턴스의 이름(같은 날 밤)

- 정의의 칸은 Managed Agents 의 요청 본문 그대로(snake_case)로 바꿨다. 도구는 `agent_toolset_20260401` · `mcp_toolset` · `custom`,
  권한은 `default_config` · `configs` 의 `enabled` 와 `permission_policy`, 그리고 `skills` · `multiagent` 다. Console 의 「원본」과
  같은 모양을 보이고, 나중에 Managed Agents 로 옮길 때 고치지 않고 넘기려는 것이다.
- 인스턴스는 Console 의 「배포」와 같은 일을 한다고 보고 화면에서는 「배포」라고 부른다(사람의 요청). 칸도 배포의 것(고정 버전 ·
  초기 메시지 · 예산 · 일정)을 더했다. 코드와 표의 이름은 설계 노트의 인스턴스로 둔다.

## 보조 설명: 배포의 메모리를 클로드 코드의 자동 메모리 위치로 넘긴다(2026-11-05)

실물 녹화에서 클로드 코드에 제 자동 메모리가 따로 있는 것을 보았다. 폴더마다 `projects/<폴더>/memory/` 에 색인 `MEMORY.md` 와
frontmatter 를 단 파일을 두고, 세션을 열 때 `MEMORY.md` 를 스스로 읽는다. 우리 메모리(`.memory/<저장소>/`)와 위치가 달라서
다른 배포의 세션이 메모리를 두 곳에서 찾았다.

그래서 배포의 `.memory/<저장소>/` 를 SDK 설정 `autoMemoryDirectory` 로 넘긴다. 클로드 코드는 제 방식 그대로 그 폴더에 쓰고 읽으며,
우리는 지금처럼 턴 앞에 저장소를 그 폴더에 펼치고 턴 뒤에 바뀐 파일을 버전으로 적는다. 원본은 여전히 DB 의 버전이라 내력이 남는다.
시스템 프롬프트의 짧은 안내(`memoryNote`)는 Managed Agents 와 같게 남겨 둔다. 다시 녹화한 것에서 같은 배포의 다음 세션은
폴더를 뒤지지 않고 기억한 파일을 바로 열었다.

## 보조 설명: 예약 실행은 배포(instance)에 상태를 더하고 실행 한 줄을 따로 둔다(2026-11-05)

8단계에서 Managed Agents 의 `deployment` 표를 따로 세우지 않고, 배포인 `instance` 에 상태(`status` · `paused_reason` ·
`status_changed_at`)와 웹훅이 이을 곳을 더했다. 실행할 때마다 서는 실행은 `deployment_run`, 들어오는 웹훅의 비밀은 `deployment_secret`
에 둔다. 이유와 규칙은 `2026-11-05-실행하기는-실행-기록을-먼저-잡고-Standard-Webhooks-로-받는다.md` 에 있다.
