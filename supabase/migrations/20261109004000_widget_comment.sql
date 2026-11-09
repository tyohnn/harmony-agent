-- 앱 화면에 단 댓글(2026-11-09, docs/decisions/2026-11-09-앱-화면의-댓글은-세션을-보는-사람이-함께-보는-스레드다.md).
-- 사람이 세션 안의 앱 화면 한 자리(고정점)를 골라 스레드를 열고, 다른 사람이 답하고, 해결한다.
--
-- widget_comment_thread   스레드 하나. 세션 하나의 화면(도구 호출 번호) 하나에 붙고 고정점(글 · 요소 · 점)을 든다
-- widget_comment          스레드의 댓글. 단 차례대로다. author_kind 의 agent 와 via_person 은 2b(@에이전트의 답)에서 쓴다
--
-- ⚠ 세션을 지우면 스레드가, 스레드를 지우면 댓글이 함께 지워진다(cascade). 조직을 지우면 세션을 거쳐 지워진다.
-- ⚠ 누가 그 세션을 보는지, 누가 고치고 지우는지는 서버(커널의 widget-comments.ts)가 판정한다. 표는 그 조직의 세션인지만 지킨다.
-- ⚠ 글의 길이 제한(2,000자)은 packages/apps 의 COMMENT_MAX 와 짝이다(widget_comment_body_length).
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.widget_comment_thread
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    session_id uuid not null references os.session (id) on delete cascade,
    tool_use_id text not null check (tool_use_id <> ''),
    app_id text not null check (app_id <> ''),
    anchor jsonb not null,
    created_by uuid not null,
    created_at timestamptz not null,
    resolved_at timestamptz,
    resolved_by uuid,
    constraint widget_comment_thread_resolved check ((resolved_at is null) = (resolved_by is null))
);

create index widget_comment_thread_session on os.widget_comment_thread (tenant_id, session_id, created_at desc);

create table os.widget_comment
(
    id uuid primary key,
    thread_id uuid not null references os.widget_comment_thread (id) on delete cascade,
    author_kind text not null check (author_kind in ('person', 'agent')),
    author_id uuid not null,
    via_person uuid,
    body text not null,
    created_at timestamptz not null,
    edited_at timestamptz,
    constraint widget_comment_body_length check (char_length(body) between 1 and 2000)
);

create index widget_comment_thread_order on os.widget_comment (thread_id, created_at);

alter table os.widget_comment_thread enable row level security;
revoke all on os.widget_comment_thread from anon, authenticated;
grant select, insert, update, delete on os.widget_comment_thread to service_role;
create policy widget_comment_thread_deny_all on os.widget_comment_thread as restrictive for all to public using (false) with check (false);

alter table os.widget_comment enable row level security;
revoke all on os.widget_comment from anon, authenticated;
grant select, insert, update, delete on os.widget_comment to service_role;
create policy widget_comment_deny_all on os.widget_comment as restrictive for all to public using (false) with check (false);
