-- 독립 스킬의 스토어 게시(2026-11-10). 조직의 독립 스킬을 스토어에 올리면 심사를 지나 모든 조직의 탐색에 서고, 다른 조직이 추가하면 그 판이 복사된다.
--
-- skill_listing       게시 줄 하나. 올릴 때의 판의 글 파일을 files 에 그대로 담는다(원본이 바뀌어도 게시된 판은 그대로)
-- skill_listing_add   조직이 게시된 줄을 추가한 기록. 조직마다 한 번이고 추가한 조직의 수가 설치 수다
--
-- ⚠ 전역 표다. 게시된 줄은 모든 조직이 읽는다. 올리고 거두는 일은 올린 조직으로 좁히고 심사는 서버가 심사자를 판정한 뒤에만 부른다.
-- ⚠ 한 스킬에 심사 중이거나 게시된 줄은 하나뿐이다(skill_listing_one_active). 거절 · 거둔 줄은 이력으로 남는다.
-- ⚠ 상태 이름은 packages/agents 의 SKILL_LISTING_STATUSES 와 짝이다(skill_listing_status_check).
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.skill_listing
(
    id uuid primary key,
    publisher_tenant_id uuid not null references os.tenant (id) on delete cascade,
    source_skill_id uuid not null,
    name text not null check (name <> ''),
    description text not null,
    version integer not null check (version >= 1),
    files jsonb not null,
    categories text[] not null default '{}',
    status text not null,
    submitted_by uuid not null,
    submitted_at timestamptz not null,
    decided_by uuid,
    decided_at timestamptz,
    reason text,
    constraint skill_listing_status_check check (status in ('submitted', 'published', 'rejected', 'withdrawn'))
);

create unique index skill_listing_one_active on os.skill_listing (publisher_tenant_id, source_skill_id) where status in ('submitted', 'published');
create index skill_listing_by_status on os.skill_listing (status, submitted_at);

create table os.skill_listing_add
(
    listing_id uuid not null references os.skill_listing (id) on delete cascade,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    added_at timestamptz not null,
    primary key (listing_id, tenant_id)
);

alter table os.skill_listing enable row level security;
revoke all on os.skill_listing from anon, authenticated;
grant select, insert, update, delete on os.skill_listing to service_role;
create policy skill_listing_deny_all on os.skill_listing as restrictive for all to public using (false) with check (false);

alter table os.skill_listing_add enable row level security;
revoke all on os.skill_listing_add from anon, authenticated;
grant select, insert, update, delete on os.skill_listing_add to service_role;
create policy skill_listing_add_deny_all on os.skill_listing_add as restrictive for all to public using (false) with check (false);
