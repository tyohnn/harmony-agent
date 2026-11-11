-- 사람이 DM 의 「+」 메뉴에서 끈 커넥터(앱)와 스킬(2026-11-11,
-- docs/decisions/2026-11-11-DM-의-커넥터와-스킬은-사람이-끈-것만-장부에-적고-그-사람의-DM-차례에서-뺀다.md).
--
-- turned_off   (조직, 사람, 종류, 번호)마다 한 줄. 끈 것만 적고 다시 켜면 줄을 지운다. 적은 적 없는 것은 켜진 것이다.
--              그 사람이 연 DM · DM 스레드의 차례가 이 줄의 앱을 싣지 않고 스킬을 스킬 필터에서 뺀다. 채널의 차례는 읽지 않는다.
--
-- ⚠ kind 는 코드의 ToggleKind(packages/agents/src/toggle.ts)와 짝이다. 한쪽을 고치면 다른 쪽도 함께 고친다.
-- ⚠ item_id 는 앱이면 앱 번호, 스킬이면 SDK 가 부르는 이름(<앱 번호>:<스킬 이름> · org:<이름>)이다. 상한은 TOGGLE_ID_LIMIT 와 짝이다.
-- ⚠ user_id 와 item_id 는 외래 키가 아니다(permission_rule 과 같은 까닭). 앱을 지우거나 스킬을 보관해도 줄은 남고, 같은 번호로 다시 서면 꺼진 채로 선다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.turned_off
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    user_id uuid not null,
    kind text not null constraint turned_off_kind_check check (kind in ('app', 'skill')),
    item_id text not null constraint turned_off_item_check check (item_id <> '' and char_length(item_id) <= 400),
    created_at timestamptz not null,
    primary key (tenant_id, user_id, kind, item_id)
);

alter table os.turned_off enable row level security;
revoke all on os.turned_off from anon, authenticated;
grant select, insert, update, delete on os.turned_off to service_role;
create policy turned_off_deny_all on os.turned_off as restrictive for all to public using (false) with check (false);
