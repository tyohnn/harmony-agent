-- 에이전트 정의와 고용한 에이전트는 사람의 것이다(2026-11-20, docs/decisions/2026-11-20-에이전트와-고용한-에이전트는-사람의-것이다.md).
--
-- agent.created_by           만든 사람. 그 사람만 정의를 읽고 고치고 보관하고 그 정의로 고용한다(판정은 커널, RLS 는 그대로 모두 거절)
-- agent_instance.hired_by    고용한 사람. 그 사람만 고용한 에이전트를 보고 움직이며 그 에이전트 공간을 읽고 쓴다
--
-- ⚠ 두 칸은 비울 수 있다. 비운 줄은 운영이 관리하는 정의(하모니)와 그 내부 줄뿐이다. 관리 표시는 정의의 버전 설정(agent_version.config 의
--   metadata 「os.managed」)에 있어 같은 줄의 검사 제약이 볼 수 없으므로, 「하모니만 비운다」는 커널이 지킨다(사람 없이 정의 · 고용을 세우는 길은
--   harmony.ts 의 hireHarmony 하나다). 이 파일은 빈 글만 막는다. 사람의 번호는 환경의 created_by 처럼 글로 둔다(외래 키 없음).
-- ⚠ 주인 없는 줄(하모니가 아닌 정의와 그 정의의 고용한 에이전트, 주인 칸이 이 파일에서 생겨 지금의 그런 줄 모두)은 지운다. 원격에 지킬 데이터가 없다(사람의 결정).
--   그 줄을 가리키던 것도 함께 걷는다. 프로젝트를 만든 사람이 아닌 사람이 고용한 에이전트의 프로젝트 초대 줄(과 그 트리거)도 걷는다:
--   - cascade 로 함께 지워지는 것: agent_version · team_member · project_invitee(→ project_trigger · project_trigger_run) · channel_message(그 에이전트가 쓴 말) ·
--     thread_closure · app_wake · computer · attachment · drive_space(에이전트 공간과 DM 공간, → 파일 · 버전 · 공유) · memory_capture · session_wake.
--     plan_item 의 맡은 이는 비고(set null), team 의 팀장은 팀원 줄이 빠지며 빈다(set null).
--   - 외래 키가 막아 여기서 먼저 걷는 것: 그 정의 · 고용한 에이전트의 세션(session_event 등은 cascade). 그 고용한 에이전트가 코디네이터인 프로젝트는
--     그 조직의 하모니로 옮기고(2026-11-17 부터 코디네이터는 늘 하모니다), 하모니가 없으면 그 프로젝트와 세션을 지운다.
--   - 외래 키가 없는 기록(app_call.deployment_id · plan_item.updated_by_agent_instance_id · org_skill_version.author_agent_instance_id · system_turn ·
--     team_template 의 jsonb)은 남는다. 읽는 쪽이 없는 번호로 다룬다.
-- ⚠ 칸을 지우거나 이름을 바꾸지 않는다. 직전 코드는 새 칸을 모른 채 주인 없이 쓰지만, 원격에 쓰는 사람이 없어 배포 순서와 무관하다.
alter table os.agent
    add column created_by text,
    add constraint agent_created_by_check check (created_by <> '');

alter table os.agent_instance
    add column hired_by text,
    add constraint agent_instance_hired_by_check check (hired_by <> '');

-- 걷기 시작(packages/store 의 postgres-person-agent.test.ts 가 이 표시 사이를 다시 실행해 잰다)
create temporary table doomed_agent as
select a.id from os.agent a
where a.created_by is null
  and not exists (
      select 1 from os.agent_version v
      where v.agent_id = a.id and v.version = a.version and coalesce(v.config -> 'metadata', '{}'::jsonb) ? 'os.managed'
  );

create temporary table doomed_instance as
select i.id from os.agent_instance i where i.agent_id in (select id from doomed_agent);

-- 남는 고용한 에이전트는 하모니의 내부 줄뿐이다. 조직마다 보관하지 않은 하모니 하나
create temporary table harmony_of as
select distinct on (i.tenant_id) i.tenant_id, i.id from os.agent_instance i
where i.id not in (select id from doomed_instance) and i.status <> 'archived'
order by i.tenant_id, i.hired_at;

update os.project p set coordinator_agent_instance_id = h.id
from harmony_of h
where p.tenant_id = h.tenant_id and p.coordinator_agent_instance_id in (select id from doomed_instance);

create temporary table doomed_project as
select id from os.project where coordinator_agent_instance_id in (select id from doomed_instance);

delete from os.session
where agent_instance_id in (select id from doomed_instance)
   or agent_id in (select id from doomed_agent)
   or project_id in (select id from doomed_project);

delete from os.project where id in (select id from doomed_project);

delete from os.agent_instance where id in (select id from doomed_instance);

delete from os.agent where id in (select id from doomed_agent);

-- 프로젝트에는 만든 사람이 고용한 에이전트만 더한다. 이 규칙 전에 들어간 남의 고용한 에이전트의 초대 줄을 걷는다(하모니는 주인 칸이 비어 남는다).
-- 그 줄이 단 프로젝트 트리거와 실행 기록은 project_trigger 의 외래 키(project_invitee 를 가리킨다, on delete cascade)가 함께 걷는다.
delete from os.project_invitee pi
using os.project p, os.agent_instance i
where pi.project_id = p.id and pi.tenant_id = p.tenant_id
  and i.id = pi.agent_instance_id and i.tenant_id = pi.tenant_id
  and i.hired_by is not null and i.hired_by <> p.created_by::text;

drop table doomed_agent, doomed_instance, harmony_of, doomed_project;
-- 걷기 끝

create index agent_created_by on os.agent (tenant_id, created_by);

create index agent_instance_hired_by on os.agent_instance (tenant_id, hired_by);
