-- 프로젝트의 트리거(2026-11-18, docs/decisions/2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md 4번).
-- 웹훅 주소와 일정은 배포가 아니라 프로젝트가 갖는다. 줄마다 어느 에이전트(배포)를 무슨 말로 실행할지가 붙는다.
--
-- project_trigger       프로젝트의 트리거 한 줄. 에이전트를 프로젝트에 더하면 그 정의의 트리거 본이 줄로 복사된다(from_template)
--   kind                schedule · webhook. 코드의 짝은 packages/agents 의 project-trigger.ts 의 PROJECT_TRIGGER_KINDS 다
--   message             실행할 때 보낼 말
--   cron · timezone     일정이면 다섯 칸 cron 과 IANA 시간대. 웹훅이면 비운다
--   enabled             꺼 둔 줄은 실행하지 않는다(웹훅은 409)
--   secret              웹훅의 서명 비밀(Standard Webhooks 의 whsec_). 처음 「보기」를 누를 때 만든다
--   updated_at          마지막으로 켜고 끄거나 고친 때. 일정은 그다음 시각부터 실행된다
-- project_trigger_run   실행 한 줄. 같은 줄의 같은 번호(일정은 예약 시각, 웹훅은 webhook-id)는 한 번만 잡혀 실행하는 쪽이 둘이어도 세션은 하나다
--
-- ⚠ 줄의 에이전트는 그 프로젝트에 초대한 에이전트다. 외래 키가 project_invitee 를 가리켜, 에이전트를 빼면 그 줄과 실행 기록도 함께 지워진다.
-- ⚠ 배포의 일정(instance.schedule)과 웹훅 비밀(deployment_secret)을 그 배포를 초대한 프로젝트마다 한 줄씩 옮긴다. 웹훅 주소는 바뀐다(쓰는 고객이 없다).
--   프로젝트에 들지 않은 배포의 것은 옮기지 않고 그대로 둔다. 코드가 더 읽지 않아 꺼진 것과 같다. 칸과 표는 다음 PR 에서 지운다(두 번에 나눈다).
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.project_trigger
(
    id uuid primary key,
    tenant_id uuid not null,
    project_id uuid not null,
    instance_id uuid not null,
    kind text not null check (kind in ('schedule', 'webhook')),
    message text not null check (btrim(message) <> ''),
    cron text,
    timezone text,
    enabled boolean not null default true,
    from_template boolean not null,
    secret text,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    unique (id, tenant_id),
    foreign key (project_id, tenant_id) references os.project (id, tenant_id) on delete cascade,
    foreign key (project_id, instance_id) references os.project_invitee (project_id, instance_id) on delete cascade,
    check ((kind = 'schedule') = (cron is not null and timezone is not null)),
    check (kind = 'webhook' or secret is null)
);

create index project_trigger_list on os.project_trigger (tenant_id, project_id, created_at);

create table os.project_trigger_run
(
    trigger_id uuid not null,
    tenant_id uuid not null,
    key text not null,
    started_at timestamptz not null,
    primary key (trigger_id, key),
    foreign key (trigger_id, tenant_id) references os.project_trigger (id, tenant_id) on delete cascade
);

do
$$
declare
    t text;
begin
    foreach t in array array['project_trigger', 'project_trigger_run']
    loop
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('alter table os.%I enable row level security', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;

-- 배포의 일정을 그 배포를 초대한 프로젝트로 옮긴다. 초기 메시지가 없는 일정은 실행해도 실패만 남겼으므로 옮기지 않는다. 멈춘 배포의 줄은 꺼 둔다
insert into os.project_trigger (id, tenant_id, project_id, instance_id, kind, message, cron, timezone, enabled, from_template, created_at, updated_at)
select gen_random_uuid(), i.tenant_id, v.project_id, i.id, 'schedule', btrim(i.initial_message), i.schedule ->> 'expression', i.schedule ->> 'timezone',
       i.status = 'active', false, now(), now()
from os.instance i
join os.project_invitee v on v.instance_id = i.id and v.tenant_id = i.tenant_id
where i.schedule is not null and i.status <> 'archived' and btrim(coalesce(i.initial_message, '')) <> '';

-- 배포의 웹훅을 그 배포를 초대한 프로젝트로 옮긴다. 비밀을 그대로 옮기고, 초기 메시지가 없으면 본문을 보라는 말로 실행한다
insert into os.project_trigger (id, tenant_id, project_id, instance_id, kind, message, enabled, from_template, secret, created_at, updated_at)
select gen_random_uuid(), i.tenant_id, v.project_id, i.id, 'webhook',
       coalesce(nullif(btrim(i.initial_message), ''), '웹훅이 왔어요. 붙인 webhook.json 을 읽고 할 일을 해 주세요.'),
       i.status = 'active', false, s.secret, now(), now()
from os.instance i
join os.deployment_secret s on s.deployment_id = i.id and s.tenant_id = i.tenant_id
join os.project_invitee v on v.instance_id = i.id and v.tenant_id = i.tenant_id
where i.status <> 'archived';
