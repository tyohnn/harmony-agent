-- 메모리의 날것과 백그라운드 정리(2026-11-06, docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md).
-- 채널 스레드 · DM · 실행의 차례가 끝날 때와 사람이 팀 · 프로젝트 공간에 글 파일을 올릴 때 날것을 쌓고, 커널의 시계가 부르는 정리기가 그것을
-- 사실로 뽑아 그 자리의 memory/ 파일로 정리한다.
--
-- memory_capture    조직 하나 · 열쇠(origin_ref: 차례 turn:<세션>:<차례> · 파일의 판 file:<파일>:<판>) 하나에 한 줄.
--                   갈래(kind) · 차례의 글(text, 파일이면 없다) · 출처(source) · 청중(audience) · 그 차례를 돈 배포(instance_id, 파일이면 없다) ·
--                   상태(pending → compiling → completed | failed) · 잡은 횟수 · 잡은 때를 든다
--
-- ⚠ 청중은 날것을 쌓을 때 적는다. 정리기는 그 청중이 덮는 자리에만 쓴다(packages/agents 의 compileTargets). 비공개 채널 · DM 의 날것은 조직 공개인
--    에이전트 공간에 오르지 않는다.
-- ⚠ 잡기는 for update skip locked 로 한 날것을 한 번만 내준다. 오래 compiling 인 줄은 다시 잡는다.
-- ⚠ 배포는 그 조직의 배포다(외래 키 (instance_id, tenant_id) → os.instance). 배포를 지우면 그 배포의 날것도 지운다.
-- ⚠ 받은편지함의 보낸 이에 정리기(memory_compiler)를 더한다. 충돌을 조직 공개인 자리에서만 알린다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.memory_capture
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    kind text not null check (kind in ('thread_turn', 'thread_closed', 'dm_turn', 'run_turn', 'file')),
    text text,
    source jsonb not null check (source ->> 'type' in ('turn', 'file')),
    audience jsonb not null check (audience ->> 'kind' in ('channel', 'person', 'org')),
    instance_id uuid,
    origin_ref text not null check (origin_ref <> ''),
    status text not null check (status in ('pending', 'compiling', 'completed', 'failed')),
    attempts integer not null default 0 check (attempts >= 0),
    error text,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    claimed_at timestamptz,
    unique (tenant_id, origin_ref),
    check ((kind = 'file') = (source ->> 'type' = 'file')),
    check (status <> 'compiling' or claimed_at is not null),
    foreign key (instance_id, tenant_id) references os.instance (id, tenant_id) on delete cascade
);

create index memory_capture_waiting on os.memory_capture (tenant_id, created_at) where status in ('pending', 'compiling');

alter table os.memory_capture enable row level security;
revoke all on os.memory_capture from anon, authenticated;
grant select, insert, update, delete on os.memory_capture to service_role;
create policy memory_capture_deny_all on os.memory_capture as restrictive for all to public using (false) with check (false);

alter table os.notification drop constraint notification_source_check;
alter table os.notification add constraint notification_source_check check (source ->> 'type' in ('app_actor', 'session_actor', 'memory_compiler'));
