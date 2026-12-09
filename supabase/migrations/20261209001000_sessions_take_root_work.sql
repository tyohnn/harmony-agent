-- 뿌리 메시지(채널 스레드)에 있던 것을 그 아래 세션으로 옮긴다(2026-12-09, 뿌리 메시지 층 걷기 PR-B1).
-- 20261209000000 이 세션에 작업 · 끝남 칸을 더했고 커널이 그 뒤로 양쪽에 쓴다. 이 파일은 그 전에 선 줄을 채운다.
-- 파일 DB 는 같은 규칙을 `packages/agents` 의 `withSessionWork`(session-legacy.ts)가 열 때마다 한다.
--
-- ⚠ 이미 채운 칸은 건드리지 않는다. 그래서 두 번 실행해도 같고, 양쪽 쓰기 사이에 선 줄만 채운다.
-- ⚠ 뿌리가 프로젝트 채널이 아니면(걷은 팀 채널) 프로젝트 · 작업을 채우지 않는다.
-- ⚠ 작업은 그 뿌리를 스레드로 가진 작업이 하나뿐이고 세션과 같은 프로젝트일 때만 가리킨다. 한 작업에 같은 에이전트의 세션이 이미 있으면(INV-AGENT-02)
--    먼저 연 세션(연 때 → 번호 차례) 하나만 가리킨다.

-- 옮기기 시작

-- 프로젝트가 비어 있던 스레드 세션은 뿌리의 프로젝트를 받는다
update os.session s
set project_id = m.project_id
from os.channel_message m
where m.id = s.thread_id and m.tenant_id = s.tenant_id and s.project_id is null and m.project_id is not null;

-- 제목이 빈 스레드 세션은 맡긴 멘션(`@이름 `)을 뺀 뿌리 글의 첫 줄을 받는다. 멘션뿐이면 채우지 않는다
update os.session s
set title = t.title
from (
    select s2.id, s2.tenant_id,
           nullif(btrim(regexp_replace(
               (select btrim(line) from regexp_split_to_table(m.text, E'\n') with ordinality as x(line, n) where btrim(line) <> '' order by n limit 1),
               '^(@\S+(\s+|$))+', '')), '') as title
    from os.session s2
    join os.channel_message m on m.id = s2.thread_id and m.tenant_id = s2.tenant_id
    where s2.title is null or s2.title = ''
) t
where t.id = s.id and t.tenant_id = s.tenant_id and t.title is not null;

-- 끝난 스레드의 세션은 모두 그 끝남(때 · 끝낸 이 · 결과)을 받는다
update os.session s
set closed_at = c.at, closed_by_user_id = c.by_user_id, closed_by_agent_instance_id = c.by_agent_instance_id, closed_result = c.result
from os.thread_closure c
where c.message_id = s.thread_id and c.tenant_id = s.tenant_id and s.closed_at is null;

-- 작업 스레드의 세션은 그 작업을 가리킨다
with candidate as (
    select s.id, s.tenant_id, t.id as task_id, s.agent_instance_id,
           row_number() over (partition by t.id, s.agent_instance_id order by s.created_at, s.id) as turn
    from os.session s
    join os.task t on t.thread_id = s.thread_id and t.tenant_id = s.tenant_id and t.project_id = s.project_id
    where s.task_id is null
      and (select count(*) from os.task t2 where t2.thread_id = s.thread_id and t2.tenant_id = s.tenant_id) = 1
      and not exists (select 1 from os.session o where o.task_id = t.id and o.agent_instance_id = s.agent_instance_id)
)
update os.session s
set task_id = c.task_id
from candidate c
where c.id = s.id and c.tenant_id = s.tenant_id and (c.turn = 1 or c.agent_instance_id is null);

-- 옮기기 끝
