-- 10b(채널): 팀 채널과 프로젝트 채널의 본문 메시지, 그리고 스레드 세션
-- (docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md)
--
-- channel_message  채널 본문의 메시지 하나. 팀(team_id)이나 프로젝트(project_id) 가운데 하나의 채널에 선다. 스레드의 뿌리다
-- session.thread_id 채널 스레드의 세션이면 그 스레드의 뿌리 메시지. 세션은 (스레드, 배포)마다 하나다
--
-- ⚠ 메시지는 덧붙이기만 한다(os.append_only). 팀이나 프로젝트가 지워지면 함께 지워지고, 그 스레드의 세션은 뿌리 칸만 빈다.
-- ⚠ 쓴 이는 사람(author_user_id)이나 배포(author_instance_id) 가운데 하나이고 같은 테넌트의 행을 가리킨다. 지금은 창의 사람만 쓴다.
-- ⚠ 9단계의 코디네이터에게 한 말(project_message)은 그대로 둔다. 화면이 옛 말을 스레드 하나짜리 메시지로 읽는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.channel_message
(
    id uuid primary key,
    seq bigserial not null,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    team_id uuid,
    project_id uuid,
    author_user_id uuid,
    author_instance_id uuid,
    text text not null check (text <> '' and length(text) <= 20000),
    at timestamptz not null,
    unique (id, tenant_id),
    check (num_nonnulls(team_id, project_id) = 1),
    check (num_nonnulls(author_user_id, author_instance_id) = 1),
    foreign key (team_id, tenant_id) references os.team (id, tenant_id) on delete cascade,
    foreign key (project_id, tenant_id) references os.project (id, tenant_id) on delete cascade,
    foreign key (tenant_id, author_user_id) references os.member (tenant_id, user_id) on delete cascade,
    foreign key (author_instance_id, tenant_id) references os.instance (id, tenant_id) on delete cascade
);

create index channel_message_team on os.channel_message (tenant_id, team_id, seq) where team_id is not null;
create index channel_message_project on os.channel_message (tenant_id, project_id, seq) where project_id is not null;

create trigger channel_message_append_only before update on os.channel_message for each row execute function os.append_only();

alter table os.session
    add column thread_id uuid,
    add foreign key (thread_id, tenant_id) references os.channel_message (id, tenant_id) on delete set null (thread_id);

create unique index session_thread_instance on os.session (thread_id, instance_id) where thread_id is not null and instance_id is not null;

-- RLS 는 모두 거절한다. 서버(service_role, 로컬에서는 소유자)만 표를 읽고 쓴다
do
$$
declare
    t text;
begin
    foreach t in array array['channel_message']
    loop
        execute format('alter table os.%I enable row level security', t);
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;

grant usage on sequence os.channel_message_seq_seq to service_role;
