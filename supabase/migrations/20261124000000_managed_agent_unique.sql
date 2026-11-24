-- 조직마다 하모니는 하나다(2026-11-24). 운영이 관리하는 정의와 그 내부 줄이 조직마다 하나씩만 서게 DB 가 지킨다.
--
-- agent.managed             운영이 관리하는 정의의 표시(`agent_version.config` 의 metadata 「os.managed」, 지금은 'harmony' 하나). 다른 정의는 null
-- agent_instance.managed    그 줄이 가리키는 정의의 표시. 고용할 때 정의에서 옮겨 적는다. 다른 줄은 null
--
-- ⚠ 서버가 뜰 때의 맞추기를 기다리지 않게 되어(2026-11-24) 맞추기와 사람의 길(프로젝트 열기 · 조직 만들기 · 초대 받기)이 겹치면 하모니가 둘 고용될 수 있었다.
--   표시는 정의의 버전 설정(jsonb)에 있어 색인이 볼 수 없으므로 같은 줄에 칸으로 옮기고, 그 칸에 부분 유일 색인을 둔다. 커널은 insert … on conflict do nothing
--   뒤 다시 읽는다(packages/store 의 postgres-store.ts 의 createAgent · postgres-instances.ts 의 hire). 기본 프로젝트의 project_default_unique 와 같은 꼴이다.
-- ⚠ 보관한 정의 · 보관한 내부 줄은 세지 않는다. 보관하면 새로 고용할 수 있다.
-- ⚠ 데이터를 지우지 않는다. 이미 하모니(보관하지 않은 관리 정의 · 보관하지 않은 내부 줄)가 둘인 조직이 있으면 아래 색인을 만들지 못해 이 마이그레이션이 실패한다.
--   그때는 사람이 중복을 보고 하나를 보관한 뒤 다시 적용한다. 중복은 이 질의로 찾는다(정의 · 내부 줄 어느 쪽이든 2 이상인 조직):
--     select a.tenant_id, count(distinct a.id) as definitions, count(distinct i.id) as instances
--     from os.agent a join os.agent_version v on v.agent_id = a.id and v.version = a.version
--     left join os.agent_instance i on i.agent_id = a.id and i.status <> 'archived'
--     where not a.archived and v.config -> 'metadata' ->> 'os.managed' is not null
--     group by a.tenant_id having count(distinct a.id) > 1 or count(distinct i.id) > 1;
-- ⚠ 칸을 더하기만 한다. 직전 코드는 새 칸을 모른 채 null 로 쓰고, 그 줄은 색인에 들지 않아 배포 사이에도 실패하지 않는다(그동안은 커널이 잠그지 않은 예전 그대로다).
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다.

alter table os.agent
    add column managed text,
    add constraint agent_managed_check check (managed <> '');

alter table os.agent_instance
    add column managed text,
    add constraint agent_instance_managed_check check (managed <> '');

update os.agent a set managed = v.config -> 'metadata' ->> 'os.managed'
from os.agent_version v
where v.agent_id = a.id and v.version = a.version and v.config -> 'metadata' ->> 'os.managed' is not null;

update os.agent_instance i set managed = a.managed
from os.agent a
where a.id = i.agent_id and a.managed is not null;

create unique index agent_managed_unique on os.agent (tenant_id, managed) where managed is not null and not archived;

create unique index agent_instance_managed_unique on os.agent_instance (tenant_id, managed) where managed is not null and status <> 'archived';
