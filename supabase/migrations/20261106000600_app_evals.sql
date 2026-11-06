-- 7d-4 콘솔의 평가. 묶음마다의 평가 케이스와, 판 하나에 케이스를 돌린 실행. 묶음의 것이고 조직을 가리지 않는 전역 표다.
--
-- app_eval_case   케이스 하나. 성공 케이스(그 앱이 나서야 할 말)와 실패 케이스(나서지 말아야 할 말), 불러야 할 도구, 출처(제출 · 대화 · 손)
-- app_eval_run    실행 하나. 케이스마다의 결과를 jsonb 로 든다. 도는 중에 적고 끝나면 바꾼다
--
-- ⚠ version_id 는 외래 키가 아니다. 판은 덧붙이기만 하지만 실행의 기록은 판이 지워져도 남긴다.

create table os.app_eval_case
(
    id uuid primary key,
    bundle_id uuid not null references os.app_bundle (id) on delete cascade,
    kind text not null check (kind in ('positive', 'negative')),
    prompt text not null,
    expectation text not null,
    expect_tools jsonb not null,
    source text not null check (source in ('review', 'message', 'manual')),
    created_at timestamptz not null
);

create index app_eval_case_bundle on os.app_eval_case (bundle_id, created_at);

create table os.app_eval_run
(
    id uuid primary key,
    bundle_id uuid not null references os.app_bundle (id) on delete cascade,
    version_id uuid not null,
    runner text not null check (runner in ('real', 'scripted')),
    status text not null check (status in ('running', 'done', 'failed')),
    started_at timestamptz not null,
    finished_at timestamptz,
    results jsonb not null
);

create index app_eval_run_bundle on os.app_eval_run (bundle_id, started_at desc);

alter table os.app_eval_case enable row level security;
alter table os.app_eval_run enable row level security;
revoke all on os.app_eval_case, os.app_eval_run from anon, authenticated;
grant select, insert, update, delete on os.app_eval_case, os.app_eval_run to service_role;
create policy app_eval_case_deny_all on os.app_eval_case as restrictive for all to public using (false) with check (false);
create policy app_eval_run_deny_all on os.app_eval_run as restrictive for all to public using (false) with check (false);
