-- 드라이브 파일의 공유. 파일은 공간 하나가 소유하고, 주인 공간에 쓸 수 있는 사람이 그 파일을 다른 공간에 「보기」(view)나 「고치기」(edit)로 공유한다
-- (docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md).
--
-- drive_share  공유 한 줄. 파일 하나(file_id) · 공유받는 공간 하나(target_space_id)에 한 줄이고, 다시 공유하면 권한과 바꾼 때만 바꾼다
--
-- ⚠ 공유는 경로가 아니라 파일의 변하지 않는 번호(file_id, 20261105970000)를 가리킨다. 외래 키가 (file_id, tenant_id, space_id)로 주인 공간의
--    지금 파일을 가리켜서, 파일을 지우면(drive_file 의 행이 빠지면) 공유도 함께 빠진다. 같은 경로에 다시 써서 번호가 같아도 공유는 되살아나지 않는다.
-- ⚠ 주인 공간이나 공유받는 공간이 지워지면(팀 · 프로젝트를 지우면 공간이 함께 지워진다) 공유도 함께 지워진다. 주인을 다른 공간으로 옮기지 않는다.
-- ⚠ 공유한 사람(shared_by)은 같은 테넌트의 사람이다. 에이전트의 칸은 두지 않는다. 공유를 넓히는 것은 사람만 한다.
-- ⚠ 누가 공유하고 누가 공유받은 파일을 읽는지는 서버(packages/agents 의 shareVerdict · canReadFile)가 판정한다. RLS 는 모두 거절이다.

create unique index drive_file_share_key on os.drive_file (file_id, tenant_id, space_id);

create table os.drive_share
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    file_id uuid not null,
    space_id uuid not null,
    target_space_id uuid not null,
    access text not null check (access in ('view', 'edit')),
    shared_by uuid not null,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    unique (file_id, target_space_id),
    check (space_id <> target_space_id),
    foreign key (file_id, tenant_id, space_id) references os.drive_file (file_id, tenant_id, space_id) on delete cascade,
    foreign key (target_space_id, tenant_id) references os.drive_space (id, tenant_id) on delete cascade,
    foreign key (tenant_id, shared_by) references os.member (tenant_id, user_id) on delete cascade
);

-- 공간이 공유받은 파일을 그 공간의 목록에 함께 세울 때 찾는다
create index drive_share_target on os.drive_share (target_space_id, tenant_id);

-- RLS 는 모두 거절한다. 서버(service_role, 로컬에서는 소유자)만 표를 읽고 쓴다
do
$$
declare
    t text;
begin
    foreach t in array array['drive_share']
    loop
        execute format('alter table os.%I enable row level security', t);
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;
