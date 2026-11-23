-- 에이전트는 게시본으로 조직에 공유하고 그대로 고용한다(2026-11-23, docs/decisions/2026-11-23-에이전트는-게시본으로-조직에-공유하고-그대로-고용한다.md).
--
-- agent_listing            게시본 하나에 한 줄. 조직 · 원본 정의 · 게시한 사람 · 범위 · 상태 · 마지막으로 게시한 버전과 그 이름 · 처음 게시한 때
-- agent_listing_version    게시본의 버전마다 한 줄. 게시할 때의 정의 설정(agent_version.config)을 복사해 고정한다. 고치지 않고 지우지 않는다
-- agent_instance.listing_id  게시본으로 고용한 에이전트가 가리키는 게시본. 그때 agent_version 은 게시본의 버전이다
--
-- ⚠ 버전 표를 따로 둔 까닭: 이미 고용한 에이전트는 주인이 새 버전을 게시해도 「업데이트」 전까지 옛 버전으로 돌고, 거둔 뒤에도 그 버전으로 돈다.
--   그래서 게시한 버전마다 설정이 남아야 하고 고용한 에이전트가 (게시본, 버전)을 외래 키로 가리켜 그 줄이 사라지지 않게 한다. 버전 번호는 원본 정의의
--   버전 번호 그대로다(새 버전이 있는지는 게시본의 version 이 고용한 에이전트의 agent_version 보다 큰지로 본다).
-- ⚠ 정의 · 범위마다 게시본은 한 줄이다(agent_listing_source). 거뒀다가 다시 걸면 같은 줄이 게시 중으로 돌아와 이미 고용한 에이전트와 이어진다.
-- ⚠ 원본 정의가 지워지면 게시본은 거둠으로 남는다. 받은 사람의 고용한 에이전트는 원본이 아니라 게시본의 버전을 가리키므로 그대로 돈다.
--   지우기 전에 트리거(agent_listing_withdraw_on_agent_delete)가 거둠으로 바꾸고, 외래 키가 agent_id 만 비운다. 원본 없이 게시 중인 줄은 검사 제약이 막는다.
-- ⚠ 고용한 에이전트는 정의(agent_id) 또는 게시본(listing_id)과 그 버전 가운데 하나만 가리킨다(agent_instance_source_check). 지금 있는 줄은 모두 정의를 가리켜
--   이 제약을 그대로 지난다. agent_id 의 not null 만 푼다(칸을 지우거나 이름을 바꾸지 않아 직전 코드도 그대로 돈다).
-- ⚠ 범위 · 상태 이름은 packages/agents 의 AGENT_LISTING_SCOPES · AGENT_LISTING_STATUSES 와 짝이다. market · in_review · rejected 는 마켓플레이스(다음 PR)의 자리다.
-- ⚠ RLS 는 모두 거절이다. 표는 서버(커널)만 읽고 쓰며 조직으로 좁히는 일은 packages/store 의 질의가 한다.

create table os.agent_listing
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    agent_id uuid,
    published_by text not null,
    scope text not null,
    status text not null,
    version integer not null,
    name text not null,
    description text,
    published_at timestamptz not null,
    status_changed_at timestamptz not null,
    unique (id, tenant_id),
    constraint agent_listing_published_by_check check (published_by <> ''),
    constraint agent_listing_scope_check check (scope in ('org', 'market')),
    constraint agent_listing_status_check check (status in ('published', 'withdrawn', 'in_review', 'rejected')),
    constraint agent_listing_version_check check (version >= 1),
    constraint agent_listing_orphan_check check (agent_id is not null or status in ('withdrawn', 'rejected')),
    constraint agent_listing_agent_fkey foreign key (agent_id, tenant_id) references os.agent (id, tenant_id) on delete set null (agent_id)
);

create unique index agent_listing_source on os.agent_listing (tenant_id, agent_id, scope) where agent_id is not null;

create index agent_listing_tenant_status on os.agent_listing (tenant_id, status, published_at);

create table os.agent_listing_version
(
    listing_id uuid not null,
    tenant_id uuid not null,
    version integer not null,
    config jsonb not null,
    published_at timestamptz not null,
    primary key (listing_id, version),
    constraint agent_listing_version_version_check check (version >= 1),
    constraint agent_listing_version_listing_fkey foreign key (listing_id, tenant_id) references os.agent_listing (id, tenant_id) on delete cascade
);

create function os.agent_listing_withdraw_on_agent_delete() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    update os.agent_listing
    set status = 'withdrawn', status_changed_at = now()
    where tenant_id = old.tenant_id and agent_id = old.id and status <> 'withdrawn';

    return old;
end;
$$;

revoke all on function os.agent_listing_withdraw_on_agent_delete() from public, anon, authenticated;

create trigger agent_listing_withdraw_on_agent_delete before delete on os.agent for each row execute function os.agent_listing_withdraw_on_agent_delete();

alter table os.agent_instance
    alter column agent_id drop not null,
    add column listing_id uuid,
    add constraint agent_instance_source_check check ((agent_id is null) <> (listing_id is null)),
    add constraint agent_instance_listing_version_check check (listing_id is null or agent_version is not null),
    add constraint agent_instance_listing_fkey foreign key (listing_id, tenant_id) references os.agent_listing (id, tenant_id),
    add constraint agent_instance_listing_version_fkey foreign key (listing_id, agent_version) references os.agent_listing_version (listing_id, version);

create index agent_instance_listing on os.agent_instance (tenant_id, listing_id) where listing_id is not null;

do $$
declare
    name text;
begin
    foreach name in array array['agent_listing', 'agent_listing_version']
    loop
        execute format('alter table os.%I enable row level security', name);
        execute format('revoke all on os.%I from anon, authenticated', name);
        execute format('grant select, insert, update, delete on os.%I to service_role', name);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', name || '_deny_all', name);
    end loop;
end
$$;
