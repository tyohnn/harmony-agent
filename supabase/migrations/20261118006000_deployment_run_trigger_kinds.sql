-- 배포된 에이전트의 실행(os.deployment_run)을 실행한 것은 이제 둘이다(2026-11-18): 「지금 실행」(manual)과 앱이 청한 재실행(app).
-- 배포된 에이전트의 스케줄러 · 들어오는 웹훅 · 앱 이벤트는 프로젝트의 트리거(os.project_trigger, 20261118001000 · 20261118003000)가 맡고
-- 그 실행은 os.project_trigger_run 에 남는다. 그래서 trigger 의 'schedule' · 'webhook' 을 걷고 'app' 을 둔다.
--
-- 옛 줄은 이렇게 옮긴다.
--   webhook + source 있음  앱이 보낸 실행(앱이 청한 재실행 app_schedule · 옛 MCP Events 구독 app_event)이다. 'app' 으로 바꿔 기록을 남긴다
--   webhook + source 없음  배포된 에이전트의 들어오는 웹훅이 실행한 것이다. 갈 자리가 없어 지운다
--   schedule               배포된 에이전트의 스케줄러가 실행한 것이다. 갈 자리가 없어 지운다(그 일정은 20261118001000 이 프로젝트의 스케줄러 줄로 옮겼다)
-- 지우는 줄을 가리키는 외래 키는 없다. os.app_wake.run_id 는 외래 키가 아니고 늘 source 가 있는 줄(옮겨 남는 줄)을 가리킨다.
--
-- trigger 를 읽는 검사도 함께 고친다. 이름 없이 만든 검사(20261105100200)는 정의로 찾아 지운다.
--   trigger 의 값            manual · app (deployment_run_trigger_check). 코드의 짝은 packages/agents/src/deployment.ts 의 RUN_TRIGGERS 다
--   source                  앱 실행에만, 앱 실행에는 늘 (deployment_run_source_check)
--   event_id                앱 실행에만 (deployment_run_event_check)
--   scheduled_at            늘 비어 있다 (deployment_run_scheduled_check). 코드는 더 읽고 쓰지 않고, 칸과 색인 deployment_run_scheduled 를 지우는 일은 다음 마이그레이션이다
--
-- ⚠ 두 번에 나누는 규칙(.claude/rules/database.md)과 어긋난다. 이 마이그레이션이 앱 배포보다 먼저 적용되는 사이에 직전 코드(main)가 앱의 재실행을
--   'webhook' 으로 적으려다 검사에 걸린다. 다만 같은 PR 의 20261118002000 이 os.instance 의 이름을 이미 바꿔(사람이 받아들인 예외) 직전 코드는 그 사이에
--   배포된 에이전트를 어차피 읽지 못한다. 이 검사가 그 틈을 더 넓히지 않아 함께 낸다.
-- ⚠ 옛 검사가 'app' 을 받지 않으므로 검사를 먼저 지우고 줄을 옮긴 뒤 새 검사를 건다. 표가 작아(배포된 에이전트마다 실행 몇 줄) 검사를 거는 훑기는 짧다.

do
$$
declare
    found record;
begin
    for found in
        select conname from pg_constraint
        where conrelid = 'os.deployment_run'::regclass and contype = 'c'
          and (pg_get_constraintdef(oid) like '%trigger%' or pg_get_constraintdef(oid) like '%scheduled_at%')
    loop
        execute format('alter table os.deployment_run drop constraint %I', found.conname);
    end loop;
end;
$$;

update os.deployment_run
set trigger = 'app'
where trigger = 'webhook' and source is not null;

delete from os.deployment_run
where trigger in ('schedule', 'webhook');

alter table os.deployment_run
    add constraint deployment_run_trigger_check check (trigger in ('manual', 'app')),
    add constraint deployment_run_source_check check ((trigger = 'app') = (source is not null) and (source is null or source ->> 'type' in ('app_event', 'app_schedule'))),
    add constraint deployment_run_event_check check (event_id is null or trigger = 'app'),
    add constraint deployment_run_scheduled_check check (scheduled_at is null);

