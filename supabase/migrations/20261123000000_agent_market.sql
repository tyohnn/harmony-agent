-- 에이전트 마켓플레이스는 심사를 거치고 스토어 앱만 쓴다(2026-11-23, docs/decisions/2026-11-23-에이전트-마켓플레이스는-심사를-거치고-스토어-앱만-쓴다.md).
--
-- agent_market_listing             마켓 게시본 하나에 한 줄. 전역 표다(조직으로 좁히지 않는다). 사람이 올렸으면 그 조직 · 사람 · 원본 정의, 운영이 올렸으면 열쇠
-- agent_market_version             게시본의 버전마다 한 줄. 올릴 때의 정의 설정을 복사해 고정하고 버전마다 심사한다(심사 중 · 통과 · 거절과 그 이유)
-- agent_instance.market_listing_id 마켓 게시본으로 고용한 에이전트가 가리키는 게시본. 그때 agent_version 은 심사를 통과한 그 게시본의 버전이다
--
-- ⚠ 조직 공유의 agent_listing 에 범위 market 을 쓰지 않고 표를 따로 둔 까닭: agent_listing 과 agent_instance 의 외래 키는 (게시본, 조직)으로 묶여 있어 다른 조직의
--   고용한 에이전트가 가리키지 못한다. 그 묶음을 풀면 조직 공유의 게시본도 DB 가 조직을 지켜 주지 못한다. 운영이 올린 게시본에는 조직도 원본 정의도 없다.
--   그래서 스킬의 skill_listing 처럼 전역 표를 따로 두고, 고용한 에이전트는 칸(market_listing_id)을 따로 둔다. agent_listing 의 market · in_review · rejected 는 쓰지 않는다.
-- ⚠ 줄의 version 은 심사를 통과해 서 있는 버전(없으면 아직 서지 않았다), latest_version 은 마지막으로 올린 버전이다. 새 버전이 심사 중이어도 앞서 통과한 버전이 선다.
--   이름 · 설명은 줄에 두지 않고 버전의 설정에서 읽는다(packages/store 의 질의).
-- ⚠ 정의마다 게시본은 한 줄이고(agent_market_listing_source) 운영의 열쇠도 하나다. 다시 올리면 같은 줄에 버전을 더하고 거둠을 푼다.
-- ⚠ 버전과 줄은 지우지 않는다. 고용한 에이전트가 (게시본, 버전)을 외래 키로 가리켜 다른 조직에서 고용한 버전의 설정이 사라지지 않는다.
--   원본 정의가 지워지면 트리거(agent_market_withdraw_on_agent_delete)가 거둠으로 바꾸고 외래 키가 agent_id 만 비운다. 올린 조직이 지워지면 tenant_id 만 빈다.
-- ⚠ 고용한 에이전트는 정의 · 조직 공유 게시본 · 마켓 게시본 가운데 하나만 가리킨다. agent_instance_source_check 를 셋으로 바꾼다. 지금 줄은 둘 가운데 하나만 가리켜
--   새 제약을 그대로 지나고, 칸을 지우거나 이름을 바꾸지 않아 직전 코드도 그대로 돈다.
-- ⚠ 심사 상태 · 갈래 이름은 packages/agents 의 MARKET_REVIEWS · MARKET_CATEGORIES 와 짝이다.
-- ⚠ RLS 는 모두 거절이다. 전역 표의 질의도 서버(커널)만 하고, 누가 읽고 심사하는지는 커널이 판정한다.

create table os.agent_market_listing
(
    id uuid primary key,
    tenant_id uuid references os.tenant (id) on delete set null,
    agent_id uuid references os.agent (id) on delete set null,
    published_by text,
    operator_key text unique,
    categories text[] not null default '{}',
    version integer,
    latest_version integer not null,
    withdrawn_at timestamptz,
    published_at timestamptz not null,
    updated_at timestamptz not null,
    constraint agent_market_listing_publisher_check check ((operator_key is null) <> (published_by is null)),
    constraint agent_market_listing_published_by_check check (published_by is null or published_by <> ''),
    constraint agent_market_listing_operator_check check (operator_key is null or (tenant_id is null and agent_id is null)),
    constraint agent_market_listing_categories_check check (categories <@ array['engineering', 'docs', 'operations', 'research']::text[]),
    constraint agent_market_listing_version_check check (latest_version >= 1 and (version is null or (version >= 1 and version <= latest_version))),
    constraint agent_market_listing_orphan_check check (operator_key is not null or agent_id is not null or withdrawn_at is not null)
);

create unique index agent_market_listing_source on os.agent_market_listing (agent_id) where agent_id is not null;

create index agent_market_listing_tenant on os.agent_market_listing (tenant_id, published_at) where tenant_id is not null;

create table os.agent_market_version
(
    listing_id uuid not null references os.agent_market_listing (id),
    version integer not null,
    config jsonb not null,
    review text not null,
    reject_reason text,
    submitted_at timestamptz not null,
    reviewed_at timestamptz,
    reviewed_by text,
    primary key (listing_id, version),
    constraint agent_market_version_version_check check (version >= 1),
    constraint agent_market_version_review_check check (review in ('in_review', 'approved', 'rejected')),
    constraint agent_market_version_reason_check check (review <> 'rejected' or (reject_reason is not null and reject_reason <> ''))
);

create function os.agent_market_withdraw_on_agent_delete() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    update os.agent_market_listing
    set withdrawn_at = coalesce(withdrawn_at, now()), updated_at = now()
    where agent_id = old.id;

    return old;
end;
$$;

revoke all on function os.agent_market_withdraw_on_agent_delete() from public, anon, authenticated;

create trigger agent_market_withdraw_on_agent_delete before delete on os.agent for each row execute function os.agent_market_withdraw_on_agent_delete();

alter table os.agent_instance
    add column market_listing_id uuid,
    drop constraint agent_instance_source_check,
    add constraint agent_instance_source_check check (num_nonnulls(agent_id, listing_id, market_listing_id) = 1),
    add constraint agent_instance_market_version_check check (market_listing_id is null or agent_version is not null),
    add constraint agent_instance_market_fkey foreign key (market_listing_id, agent_version) references os.agent_market_version (listing_id, version);

create index agent_instance_market on os.agent_instance (market_listing_id) where market_listing_id is not null;

do $$
declare
    name text;
begin
    foreach name in array array['agent_market_listing', 'agent_market_version']
    loop
        execute format('alter table os.%I enable row level security', name);
        execute format('revoke all on os.%I from anon, authenticated', name);
        execute format('grant select, insert, update, delete on os.%I to service_role', name);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', name || '_deny_all', name);
    end loop;
end
$$;
