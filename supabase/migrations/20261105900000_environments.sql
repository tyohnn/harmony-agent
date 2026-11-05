-- 13단계(배포마다의 컴퓨터) 가운데 샌드박스 없이 하는 몫. 환경을 Managed Agents 의 Environment 모양으로 세우고 배포 · 세션이 가리킨다
-- (docs/decisions/2026-11-05-환경은-Managed-Agents-모양을-따르고-배포가-가리킨다.md).
--
-- environment   이름 · 설명 · config(Managed Agents 의 칸 그대로) · computer(우리가 더한 칸: 자원 · 드라이브 · 금고 줄) · 기본인지 · 고친 때 · 보관한 때
-- instance      environment_id: 배포가 가리키는 환경. 컴퓨터의 규격이다
-- session       environment_id: 세션이 돈 환경. 배포가 연 세션은 그 배포의 환경, 배포 없는 세션은 조직의 기본 환경
-- computer      배포마다 한 줄. 어느 환경의 어느 설정(spec, 사본)으로 언제 떴는지와 지금 상태
--
-- ⚠ 번호는 합칠 때 main 의 맨 뒤로 옮길 수 있다. 이 파일은 앞의 마이그레이션이 만든 표에만 기대고, 뒤에 오는 마이그레이션과 겹치지 않는다.
-- ⚠ 환경에는 버전이 없다(Managed Agents 와 같다). 고치면 그 자리에서 바뀌므로 컴퓨터가 뜬 설정은 computer.spec 에 사본으로 둔다.
--   computer.environment_id 는 외래 키가 아니라 기록이다. 배포가 다른 환경을 가리키게 되어도 다시 뜨기 전까지는 뜬 환경을 적어 둔다.
-- ⚠ 지난 배포와 세션은 그 테넌트의 기본 환경으로 채운다. 기본 환경은 조직마다 하나이고(부분 유일 색인) 네트워크를 막지 않는다. 지금 컴퓨터
--   (로컬 어댑터)가 네트워크를 막지 않으므로 기록이 실제와 맞게 한다.
-- ⚠ environment_id 는 비워 둘 수 있다. 파일 장부와 같은 포트를 쓰고, 비면 커널이 조직의 기본 환경으로 읽는다. 새 배포와 세션은 커널이 늘 적는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

alter table os.environment
    add column description text check (description is null or char_length(description) <= 1024),
    add column computer jsonb not null default '{"resources": {"vcpus": 2}, "drives": [{"type": "home", "access": "read_write"}, {"type": "team_space", "access": "read_only"}, {"type": "project_space", "access": "read_only"}], "app_credentials": {"type": "all"}}'::jsonb,
    add column is_default boolean not null default false,
    add column updated_at timestamptz,
    add column archived_at timestamptz;

update os.environment set updated_at = created_at where updated_at is null;

alter table os.environment
    alter column updated_at set not null,
    alter column computer drop default,
    add constraint environment_name_length check (char_length(name) between 1 and 256);

create unique index environment_default on os.environment (tenant_id) where is_default;

create index environment_list on os.environment (tenant_id, created_at, id);

-- 테넌트마다 기본 환경을 세운다. 이미 있으면 그대로 둔다
insert into os.environment (id, tenant_id, name, config, computer, is_default, created_at, updated_at)
select gen_random_uuid(), t.id, '기본',
       '{"type": "cloud", "networking": {"type": "unrestricted"}}'::jsonb,
       '{"resources": {"vcpus": 2}, "drives": [{"type": "home", "access": "read_write"}, {"type": "team_space", "access": "read_only"}, {"type": "project_space", "access": "read_only"}], "app_credentials": {"type": "all"}}'::jsonb,
       true, now(), now()
from os.tenant t
where not exists (select 1 from os.environment e where e.tenant_id = t.id and e.is_default);

alter table os.instance add column environment_id uuid;
alter table os.session add column environment_id uuid;

update os.instance i set environment_id = e.id from os.environment e where e.tenant_id = i.tenant_id and e.is_default and i.environment_id is null;
update os.session s set environment_id = e.id from os.environment e where e.tenant_id = s.tenant_id and e.is_default and s.environment_id is null;

alter table os.instance add constraint instance_environment foreign key (environment_id, tenant_id) references os.environment (id, tenant_id);
alter table os.session add constraint session_environment foreign key (environment_id, tenant_id) references os.environment (id, tenant_id);

create index instance_environment_id on os.instance (environment_id);
create index session_environment_id on os.session (environment_id);

create table os.computer
(
    deployment_id uuid primary key,
    tenant_id uuid not null,
    environment_id uuid not null,
    host text not null check (host in ('local')),
    location text not null,
    status text not null check (status in ('running', 'stopped')),
    spec jsonb not null,
    booted_at timestamptz not null,
    updated_at timestamptz not null,
    foreign key (deployment_id, tenant_id) references os.instance (id, tenant_id) on delete cascade
);

alter table os.computer enable row level security;
revoke all on os.computer from anon, authenticated;
grant select, insert, update, delete on os.computer to service_role;
create policy computer_deny_all on os.computer as restrictive for all to public using (false) with check (false);
