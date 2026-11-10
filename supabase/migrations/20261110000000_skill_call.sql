-- 스킬을 부른 기록(2026-11-10). 스킬 상세의 「도입률」 · 「활동」(이 조직의 최근 30일)과 탐색의 「많이 사용됨」(모든 조직의 합)이 센다.
--
-- skill_call   스킬을 부른 때마다 한 줄. skill 은 열쇠 글이다: 앱의 스킬은 app:<앱 번호>, 독립 스킬은 skill:<번호>
--
-- ⚠ 사람 · 조직 · 스킬 · 때만 적는다. 말이나 인자는 적지 않는다. user_id 가 없으면 사람 없이 도는 길(배포의 일정)이다.
-- ⚠ 열쇠 글의 모양은 packages/agents 의 skillKey 와 짝이다(skill_call_skill_shape).
-- ⚠ 「많이 사용됨」은 조직을 가로질러 앱의 스킬(app:)만 센다. 조직별 값은 서버가 내지 않는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.skill_call
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    skill text not null,
    user_id uuid,
    called_at timestamptz not null,
    constraint skill_call_skill_shape check (skill ~ '^(app|skill):.+')
);

create index skill_call_by_tenant on os.skill_call (tenant_id, skill, called_at);
create index skill_call_by_skill on os.skill_call (skill, called_at) where skill like 'app:%';

alter table os.skill_call enable row level security;
revoke all on os.skill_call from anon, authenticated;
grant select, insert, update, delete on os.skill_call to service_role;
create policy skill_call_deny_all on os.skill_call as restrictive for all to public using (false) with check (false);
