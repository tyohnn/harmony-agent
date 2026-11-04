-- 4단계 DB 설계. 표의 모양은 Anthropic Managed Agents API 를 따른다(docs/decisions/2026-11-04-DB-는-Managed-Agents-모양을-따른다.md).
--
-- agent · agent_version   ↔ Agent 와 그 불변 버전
-- environment             ↔ Environment (작업 폴더의 틀)
-- session · session_event ↔ Session 과 그 사건
-- memory_store · memory · memory_version ↔ Memory store · Memory · Memory version
-- tenant · member · instance · project 는 우리가 더한다.
--
-- ⚠ 모든 표가 tenant_id 를 갖고, 자식 표는 (부모 번호, tenant_id) 로 부모를 가리킨다. 다른 테넌트의 부모에 매달 수 없다.
-- ⚠ 덧붙이기만 하는 표(agent_version · session_event · memory_version · project_message)는 고치지 못한다(os.append_only).
-- ⚠ 커널은 service_role(또는 소유자)로 붙어 RLS 를 지나지 않는다. authenticated 는 자기 테넌트의 행을 읽기만 한다.

create schema if not exists os;

create table os.tenant
(
    id uuid primary key,
    name text not null,
    created_at timestamptz not null default now()
);

create table os.member
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    user_id uuid not null,
    role text not null default 'owner' check (role in ('owner', 'member')),
    primary key (tenant_id, user_id)
);

create table os.agent
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    version integer not null default 1 check (version >= 1),
    archived boolean not null default false,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    unique (id, tenant_id)
);

create table os.agent_version
(
    agent_id uuid not null,
    tenant_id uuid not null,
    version integer not null check (version >= 1),
    config jsonb not null,
    created_at timestamptz not null,
    primary key (agent_id, version),
    foreign key (agent_id, tenant_id) references os.agent (id, tenant_id) on delete cascade
);

create table os.environment
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    name text not null,
    config jsonb not null,
    created_at timestamptz not null,
    unique (id, tenant_id)
);

create table os.memory_store
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    name text not null,
    description text,
    created_at timestamptz not null,
    unique (id, tenant_id)
);

create table os.memory
(
    store_id uuid not null,
    tenant_id uuid not null,
    path text not null check (path <> '' and path !~ '(^/|(^|/)\.{1,2}(/|$)|//)'),
    content text not null check (octet_length(content) <= 102400),
    updated_at timestamptz not null,
    primary key (store_id, path),
    foreign key (store_id, tenant_id) references os.memory_store (id, tenant_id) on delete cascade
);

create table os.memory_version
(
    id uuid primary key,
    seq bigserial not null,
    store_id uuid not null,
    tenant_id uuid not null,
    path text not null,
    operation text not null check (operation in ('created', 'modified', 'deleted')),
    content text,
    actor jsonb not null,
    created_at timestamptz not null,
    foreign key (store_id, tenant_id) references os.memory_store (id, tenant_id) on delete cascade
);

create index memory_version_store on os.memory_version (store_id, path, seq);

create table os.instance
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    agent_id uuid not null,
    name text not null,
    home text not null,
    memory_store_id uuid not null,
    hired_at timestamptz not null,
    unique (id, tenant_id),
    foreign key (agent_id, tenant_id) references os.agent (id, tenant_id),
    foreign key (memory_store_id, tenant_id) references os.memory_store (id, tenant_id)
);

create table os.project
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    name text not null,
    pinned boolean not null default false,
    created_at timestamptz not null,
    unique (id, tenant_id)
);

create table os.project_message
(
    project_id uuid not null,
    tenant_id uuid not null,
    seq bigserial not null,
    text text not null,
    thread_id uuid not null,
    at timestamptz not null,
    primary key (project_id, seq),
    foreign key (project_id, tenant_id) references os.project (id, tenant_id) on delete cascade
);

create table os.session
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    header jsonb not null,
    title text,
    archived boolean not null default false,
    pinned boolean not null default false,
    project_id uuid,
    instance_id uuid,
    agent_id uuid,
    agent_version integer,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    unique (id, tenant_id),
    foreign key (project_id, tenant_id) references os.project (id, tenant_id),
    foreign key (instance_id, tenant_id) references os.instance (id, tenant_id),
    foreign key (agent_id, agent_version) references os.agent_version (agent_id, version)
);

create index session_list on os.session (tenant_id, archived, updated_at desc);

create table os.session_event
(
    session_id uuid not null,
    tenant_id uuid not null,
    seq bigserial not null,
    entry jsonb not null,
    primary key (session_id, seq),
    foreign key (session_id, tenant_id) references os.session (id, tenant_id) on delete cascade
);

-- 덧붙이기만 하는 표. 지우기(세션을 지울 때의 연쇄)는 되고 고치기는 안 된다
create function os.append_only() returns trigger
    language plpgsql
    set search_path = ''
as
$$
begin
    raise exception '% 는 덧붙이기만 하는 표예요', tg_table_name;
end;
$$;

create trigger agent_version_append_only before update on os.agent_version for each row execute function os.append_only();
create trigger session_event_append_only before update on os.session_event for each row execute function os.append_only();
create trigger memory_version_append_only before update on os.memory_version for each row execute function os.append_only();
create trigger project_message_append_only before update on os.project_message for each row execute function os.append_only();

-- RLS. 멤버만 자기 테넌트의 행을 읽는다
create function os.is_member(target uuid) returns boolean
    language sql
    stable
    security definer
    set search_path = ''
as
$$
    select exists (select 1 from os.member m where m.tenant_id = target and m.user_id = (select auth.uid()));
$$;

do
$$
declare
    t text;
begin
    foreach t in array array['tenant', 'member', 'agent', 'agent_version', 'environment', 'memory_store', 'memory', 'memory_version', 'instance', 'project', 'project_message', 'session', 'session_event']
    loop
        execute format('alter table os.%I enable row level security', t);
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select on os.%I to authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        if t = 'tenant' then
            execute 'create policy tenant_read on os.tenant for select to authenticated using (os.is_member(id))';
        else
            execute format('create policy %I on os.%I for select to authenticated using (os.is_member(tenant_id))', t || '_read', t);
        end if;
    end loop;
end;
$$;

grant usage on schema os to authenticated, service_role;
grant usage on all sequences in schema os to service_role;
revoke all on function os.is_member(uuid) from public;
grant execute on function os.is_member(uuid) to authenticated, service_role;
