-- 인스턴스에 Managed Agents 배포의 칸을 더한다. 화면에서는 인스턴스를 「배포」라고 부른다.
--
-- agent_version   고정한 정의의 버전. 비우면 세션을 열 때의 최신 버전
-- initial_message 실행마다 보내는 첫 말(initial_events 의 user.message)
-- budget_usd      한 세션의 예산(달러)
-- schedule        일정 실행 {type: "cron", expression, timezone}. 8단계(깨우기)에서 돈다

alter table os.instance
    add column agent_version integer check (agent_version >= 1),
    add column initial_message text,
    add column budget_usd numeric(12, 4) check (budget_usd > 0),
    add column schedule jsonb;

alter table os.instance
    add foreign key (agent_id, agent_version) references os.agent_version (agent_id, version);
