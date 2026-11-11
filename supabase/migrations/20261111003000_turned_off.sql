-- 자리마다 끈 커넥터(앱)와 스킬(2026-11-11, 세 층(설치 · 연결 · 켜기) 가운데 켜기,
-- docs/decisions/2026-11-11-앱과-스킬은-설치-연결-켜기의-세-층이고-자리마다-끈-것만-적는다.md).
--
-- turned_off   (조직, 자리, 종류, 번호)마다 한 줄. 끈 것만 적고 다시 켜면 줄을 지운다. 적은 적 없는 것은 켜진 것이다.
--              자리는 DM(dm:<배포>:<사람>, 그 DM 의 스레드도)과 채널(team:<팀> · project:<프로젝트>, 채널 하나에 설정 하나)이다.
--
-- ⚠ seat 은 코드의 toggleSeatKey(packages/agents/src/toggle.ts)가 짓는다. 한쪽을 고치면 다른 쪽도 함께 고친다.
-- ⚠ kind 는 코드의 ToggleKind 와 짝이다. item_id 는 앱이면 앱 번호, 스킬이면 SDK 가 부르는 이름(<앱 번호>:<스킬 이름> · org:<이름>)이고
--   상한은 TOGGLE_ID_LIMIT 와 짝이다.
-- ⚠ seat 과 item_id 는 외래 키가 아니다(permission_rule 과 같은 까닭). 앱을 지우거나 스킬을 보관해도 줄은 남고, 같은 번호로 다시 서면 꺼진 채로 선다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.turned_off
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    seat text not null constraint turned_off_seat_check check (seat ~ '^(dm:[^:]+:[^:]+|team:[^:]+|project:[^:]+)$' and char_length(seat) <= 200),
    kind text not null constraint turned_off_kind_check check (kind in ('app', 'skill')),
    item_id text not null constraint turned_off_item_check check (item_id <> '' and char_length(item_id) <= 400),
    created_at timestamptz not null,
    primary key (tenant_id, seat, kind, item_id)
);

alter table os.turned_off enable row level security;
revoke all on os.turned_off from anon, authenticated;
grant select, insert, update, delete on os.turned_off to service_role;
create policy turned_off_deny_all on os.turned_off as restrictive for all to public using (false) with check (false);
