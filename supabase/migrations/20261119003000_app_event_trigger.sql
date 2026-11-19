-- 앱 이벤트를 프로젝트의 트리거로 옮긴다(2026-11-18, 사람이 승인). 스케줄러 · 웹훅과 같이 에이전트 정의의 트리거가 프로젝트의 트리거 줄로 복사되고,
-- 앱의 MCP Events 구독은 배포된 에이전트가 아니라 그 줄이 갖는다.
--
-- project_trigger.kind        app_event 를 더한다. 코드의 짝은 packages/agents 의 project-trigger.ts 의 PROJECT_TRIGGER_KINDS 다
-- project_trigger.app_id      앱 이벤트 줄의 설치한 앱. 설치한 앱의 표를 가리키지 않는다(앱을 삭제해도 줄은 남고, 이벤트가 오면 410 이다)
-- project_trigger.event_name  그 앱이 내는 이벤트의 이름
-- project_trigger.subscription 앱 이벤트 줄의 구독. pending 은 앱에 신청하는 중(확인 요청에만 답한다), active 여야 이벤트가 실행한다. 코드의 짝은 TRIGGER_SUBSCRIPTIONS 다
-- project_trigger.secret      웹훅에 더해 앱 이벤트 줄도 갖는다. 구독을 신청할 때 만들어 앱에 넘긴다
--
-- ⚠ 옛 구독(os.app_subscription, 배포된 에이전트마다)은 그 에이전트를 더한 프로젝트마다 이벤트 이름 하나에 한 줄씩 옮긴다. 콜백 주소가 줄 기준으로
--   바뀌어 앱에 걸린 옛 구독을 이어 쓸 수 없으므로 꺼 둔 채(구독 없이) 옮긴다. 사람이 프로젝트 설정에서 켜면 새 주소로 다시 신청한다.
--   옛 주소로 오는 이벤트는 창구가 410 으로 답해 앱이 옛 구독을 뗀다. 프로젝트에 들지 않은 에이전트의 구독은 옮기지 않는다.
-- ⚠ os.app_subscription 표와 os.agent_instance.hook_target 칸은 코드가 더 읽고 쓰지 않는다. 다음 PR 에서 지운다(두 번에 나눈다).

alter table os.project_trigger
    add column app_id text,
    add column event_name text,
    add column subscription text check (subscription in ('pending', 'active'));

alter table os.project_trigger
    drop constraint project_trigger_kind_check,
    add constraint project_trigger_kind_check check (kind in ('schedule', 'webhook', 'app_event')),
    drop constraint project_trigger_check1,
    add constraint project_trigger_secret_check check (kind in ('webhook', 'app_event') or secret is null),
    add constraint project_trigger_app_event_check check ((kind = 'app_event') = (app_id is not null and event_name is not null)),
    add constraint project_trigger_subscription_kind_check check (kind = 'app_event' or subscription is null);

insert into os.project_trigger (id, tenant_id, project_id, agent_instance_id, kind, message, app_id, event_name, enabled, from_template, created_at, updated_at)
select gen_random_uuid(), s.tenant_id, v.project_id, i.id, 'app_event',
       coalesce(nullif(btrim(i.initial_message), ''), coalesce(a.manifest ->> 'name', s.app_id) || ' 앱에서 ' || e.name || ' 이벤트가 왔어요. 붙인 app-event.json 을 읽고 무엇을 할지 정해 주세요.'),
       s.app_id, e.name, false, false, now(), now()
from os.app_subscription s
cross join lateral unnest(s.event_names) as e(name)
join os.agent_instance i on i.id = s.deployment_id and i.tenant_id = s.tenant_id
join os.project_invitee v on v.agent_instance_id = i.id and v.tenant_id = i.tenant_id
left join os.app_installation a on a.tenant_id = s.tenant_id and a.app_id = s.app_id
where i.status <> 'archived';
