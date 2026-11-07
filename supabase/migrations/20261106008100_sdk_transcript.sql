-- SDK 의 대화 기록(2026-11-06, docs/decisions/2026-11-06-에이전트의-차례는-Workflow-SDK-의-단계로-나눠-돌리고-durable-harness-는-쓰지-않는다.md).
-- Agent SDK 의 sessionStore 가 실행기 디스크의 ~/.claude/projects/*.jsonl 을 이 표에 옮겨 적는다. 차례가 다른 인스턴스에서 이어져도 다음 실행기가
-- 이 기록을 받아 resume 한다.
--
-- sdk_transcript   기록의 한 줄. 커널의 세션 · SDK 의 세션 번호 · 하위 경로(하위 에이전트의 기록, 본 기록은 빈 글)마다 seq 차례로 쌓인다
--
-- ⚠ 기록은 커널의 세션 아래에 선다. 세션을 지우면 함께 지워지고(on delete cascade), 다른 조직의 세션에는 외래 키가 막는다.
-- ⚠ 같은 uuid 는 한 번만 쌓는다(sdk_transcript_uuid). uuid 가 없는 줄(제목 · 꼬리표 같은 표시)은 그대로 쌓는다.
-- ⚠ 덧붙이기만 하는 표다(os.append_only). 고치지 못한다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.sdk_transcript
(
    session_id uuid not null,
    tenant_id uuid not null,
    seq bigserial not null,
    sdk_session_id text not null check (length(sdk_session_id) between 1 and 200),
    subpath text not null default '' check (length(subpath) <= 400),
    uuid text,
    entry jsonb not null check (jsonb_typeof(entry) = 'object'),
    primary key (session_id, seq),
    foreign key (session_id, tenant_id) references os.session (id, tenant_id) on delete cascade
);

create unique index sdk_transcript_uuid on os.sdk_transcript (session_id, sdk_session_id, subpath, uuid) where uuid is not null;
create index sdk_transcript_load on os.sdk_transcript (session_id, sdk_session_id, subpath, seq);

create trigger sdk_transcript_append_only before update on os.sdk_transcript for each row execute function os.append_only();

alter table os.sdk_transcript enable row level security;
revoke all on os.sdk_transcript from anon, authenticated;
grant select, insert, update, delete on os.sdk_transcript to service_role;
grant usage on sequence os.sdk_transcript_seq_seq to service_role;
create policy sdk_transcript_deny_all on os.sdk_transcript as restrictive for all to public using (false) with check (false);
