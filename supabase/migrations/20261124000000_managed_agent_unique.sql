-- 조직마다 하모니는 하나다(2026-11-24). 운영이 관리하는 정의와 그 내부 줄이 조직마다 하나씩만 서게 DB 가 지킨다.
--
-- agent.managed             운영이 관리하는 정의의 표시(`agent_version.config` 의 metadata 「os.managed」, 지금은 'harmony' 하나). 다른 정의는 null
-- agent_instance.managed    그 줄이 가리키는 정의의 표시. 고용할 때 정의에서 옮겨 적는다. 다른 줄은 null
--
-- ⚠ 서버가 뜰 때의 맞추기를 기다리지 않게 되어(2026-11-24) 맞추기와 사람의 길(프로젝트 열기 · 조직 만들기 · 초대 받기)이 겹치면 하모니가 둘 고용될 수 있었다.
--   표시는 정의의 버전 설정(jsonb)에 있어 색인이 볼 수 없으므로 같은 줄에 칸으로 옮기고, 그 칸에 부분 유일 색인을 둔다. 커널은 insert … on conflict do nothing
--   뒤 다시 읽는다(packages/store 의 postgres-store.ts 의 createAgent · postgres-instances.ts 의 hire). 기본 프로젝트의 project_default_unique 와 같은 꼴이다.
-- ⚠ 보관한 정의 · 보관한 내부 줄은 세지 않는다. 보관하면 새로 고용할 수 있다.
-- ⚠ **이미 하모니가 둘인 조직을 먼저 하나로 정리한다**(운영에 실제로 있었다: 정의 1 · 고용 2 인 조직과 정의 2 · 고용 2 인 조직, 사람의 결정 「남는 쪽은 보관한 뒤 색인을 건다」).
--   DELETE 는 쓰지 않고 보관한다.
--   - 남길 정의: 보관하지 않은 하모니 정의 가운데 가장 먼저 만든 것(created_at, 같으면 id). 나머지는 archived = true.
--   - 남길 고용: 하모니 정의(보관한 정의도 센다)를 가리키는 보관하지 않은 고용 가운데 남길 정의의 것을 먼저, 그 안에서 가장 먼저 고용한 것(hired_at, 같으면 id).
--     고용 표에는 created_at 이 없어 hired_at 으로 가린다. 남길 정의의 고용이 없어 다른 정의의 고용을 남기면 그 고용을 남길 정의로 옮긴다(agent_version 은 비운다, 하모니는 버전을 고정하지 않는다).
--     나머지는 status = 'archived'. 남길 정의가 없는 조직(하모니 정의를 모두 보관한 조직)은 남길 고용도 없어 살아 있는 하모니 고용을 모두 보관하고, 커널이 다음에 새로 고용한다.
--   - 보관한 고용을 가리키던 줄을 남긴 고용으로 옮긴다: 프로젝트의 코디네이터 · 프로젝트 구성원(남긴 고용이 이미 그 프로젝트에 있으면 유일 제약
--     project_invitee_project_id_agent_instance_id_key 와 부딪혀 옮기지 않고 보관한 고용의 줄로 둔다) · 스레드를 끝낸 이 · 작업의 담당자 · 후보 · 만든 이 ·
--     옛 계획 줄의 맡은 이와 고친 이.
--   - 채널 메시지를 쓴 이(channel_message.author_agent_instance_id)는 옮기지 못한다. 덧붙이기만 하는 표(channel_message_append_only)라 보관한 하모니가 쓴 말로 남는다.
--   - 옮기지 않는 것: 세션과 그 예약(session · session_wake). 채널 세션은 채널마다 하나이고 (스레드, 고용)마다 세션 하나를 session_thread_agent_instance 가 지켜 옮기면 부딪힌다.
--     코디네이터를 하모니로 옮길 때와 같이(커널의 coordinateProjects) 옛 세션은 기록으로 남고 대화는 남긴 하모니의 새 채널 세션에서 다시 시작한다.
--     그 고용의 것인 컴퓨터 · 공간(하모니에게는 에이전트 공간이 없다) · 날것 · 붙이기 · 재실행 · 앱이 한 일 · 스킬 버전의 쓴 이 · 「항상 허용」 · 끈 것의 자리 글 · 시스템 턴도 그 고용의 기록으로 둔다.
--     게시본(agent_listing · agent_market_listing)은 하모니를 가리키지 않는다(커널이 하모니를 게시하지 못하게 막는다).
-- ⚠ 칸을 더하기만 한다. 직전 코드는 새 칸을 모른 채 null 로 쓰고, 그 줄은 색인에 들지 않아 배포 사이에도 실패하지 않는다(그동안은 커널이 잠그지 않은 예전 그대로다).
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다.

-- 하모니의 정리(위의 「먼저 하나로 정리한다」)
create temporary table harmony_agent as
select a.id, a.tenant_id, a.created_at, a.archived from os.agent a
join os.agent_version v on v.agent_id = a.id and v.version = a.version
where v.config -> 'metadata' ->> 'os.managed' = 'harmony';

create temporary table keep_agent as
select distinct on (tenant_id) tenant_id, id from harmony_agent where not archived order by tenant_id, created_at, id;

create temporary table keep_instance as
select distinct on (i.tenant_id) i.tenant_id, i.id, i.agent_id
from os.agent_instance i
join harmony_agent h on h.id = i.agent_id
join keep_agent k on k.tenant_id = i.tenant_id
where i.status <> 'archived'
order by i.tenant_id, (i.agent_id = k.id) desc, i.hired_at, i.id;

create temporary table moved_instance as
select i.id as old_id, i.tenant_id, k.id as new_id
from os.agent_instance i
join harmony_agent h on h.id = i.agent_id
join keep_instance k on k.tenant_id = i.tenant_id
where i.status <> 'archived' and i.id <> k.id;

update os.agent_instance i set agent_id = k.id, agent_version = null
from keep_agent k, keep_instance ki
where ki.id = i.id and k.tenant_id = i.tenant_id and i.agent_id <> k.id;

update os.agent a set archived = true, updated_at = now()
from harmony_agent h
where h.id = a.id and not a.archived and not exists (select 1 from keep_agent k where k.id = a.id);

update os.agent_instance i set status = 'archived', status_changed_at = now()
from harmony_agent h
where h.id = i.agent_id and i.status <> 'archived' and not exists (select 1 from keep_instance k where k.id = i.id);

update os.project p set coordinator_agent_instance_id = m.new_id
from moved_instance m where p.tenant_id = m.tenant_id and p.coordinator_agent_instance_id = m.old_id;

update os.project_invitee pi set agent_instance_id = m.new_id
from moved_instance m
where pi.tenant_id = m.tenant_id and pi.agent_instance_id = m.old_id
  and not exists (select 1 from os.project_invitee other where other.project_id = pi.project_id and other.agent_instance_id = m.new_id);

update os.thread_closure t set by_agent_instance_id = m.new_id
from moved_instance m where t.tenant_id = m.tenant_id and t.by_agent_instance_id = m.old_id;

update os.task t set assignee_agent_instance_id = m.new_id
from moved_instance m where t.tenant_id = m.tenant_id and t.assignee_agent_instance_id = m.old_id;

update os.task t set candidate_agent_instance_id = m.new_id
from moved_instance m where t.tenant_id = m.tenant_id and t.candidate_agent_instance_id = m.old_id;

update os.task t set created_by_agent_instance_id = m.new_id
from moved_instance m where t.tenant_id = m.tenant_id and t.created_by_agent_instance_id = m.old_id;

update os.plan_item p set owner_agent_instance_id = m.new_id
from moved_instance m where p.tenant_id = m.tenant_id and p.owner_agent_instance_id = m.old_id;

update os.plan_item p set updated_by_agent_instance_id = m.new_id
from moved_instance m where p.tenant_id = m.tenant_id and p.updated_by_agent_instance_id = m.old_id;

drop table harmony_agent, keep_agent, keep_instance, moved_instance;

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
