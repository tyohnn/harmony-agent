-- 팀의 표와 칸을 지운다(2026-11-23, 팀 걷기의 2단계, docs/decisions/2026-11-20-팀을-걷고-사람마다-기본-프로젝트를-둔다.md 「2단계」).
-- 1단계(20261120001000 과 그 PR)에서 코드가 팀을 더 읽고 쓰지 않게 했고, 이 파일이 남은 표 · 칸 · 함수와 팀의 줄을 지운다(.claude/rules/database.md 의 두 번 나누기).
-- 지금 쓰는 사람이 없어 팀의 데이터는 옮기지 않고 지운다(사람의 결정).
--
-- 지우는 표     team · team_member · project_team · team_template · template · template_version
-- 지우는 칸     project.origin_team_id · channel_message.team_id · plan_item.team_id · drive_space.team_id · attachment.team_id
-- 지우는 함수   team_everyone_guard · team_everyone_member_guard · team_everyone_member_move_guard(20261106008000) · drop_team_channel_sessions(20261120001000)
-- 지우는 줄     팀 공간(drive_space.kind = 'team')과 그 파일 · 버전 · 공유, 팀 채널의 메시지와 끝난 스레드의 기록, 팀 계획, 팀에 붙인 줄,
--               팀 채널 자리의 끈 것(turned_off 의 team:)과 「항상 허용」의 규칙(permission_rule 의 <고용한 에이전트>/team:)
-- 새 표         byte_sweep  지울 바이트의 대기열. 바이트 저장소의 객체는 SQL 로 지우지 못해, 지운 버전이 가리키던 키를 여기에 남기고 서버가 뜰 때 지운다
--
-- ⚠ 공간 종류의 검사(drive_space_kind_check)는 org · project · agent · dm 넷이다. 짝인 코드는 packages/agents 의 SpaceScope(drive.ts)다.
-- ⚠ 끈 것의 자리 검사(turned_off_seat_check)는 dm: · project: 둘이다. 짝인 코드는 packages/agents 의 toggleSeatKey(toggle.ts)다.
-- ⚠ 채널 메시지와 계획은 늘 프로젝트의 것이라 project_id 를 비우지 못한다(팀이거나 프로젝트이던 검사를 갈음한다).
-- ⚠ 붙이기(attachment)는 2026-11-11 에 걷어 읽는 코드가 없다. 표는 다음에 지우고, 여기서는 팀 칸과 그 칸으로 짓던 키만 고친다.
-- ⚠ 옛 기억(os.memory)의 범위 검사에 남은 team: 은 그 표를 지울 때 함께 걷는다(옮기는 길만 읽고, 팀 범위는 옮길 자리가 없어 건너뛴다).
-- ⚠ 조직의 이벤트 로그(tenant_event)에 남은 channel:team: 토픽은 보관 기한(7일)이 지나면 시계가 지운다. 종류 이름 team.changed 는 더하기만 하므로 둔다.
-- ⚠ RLS 는 모두 거절 그대로다. 새 표 byte_sweep 도 같다(20261104000002 와 같은 모양).

-- 1. 팀 채널의 세션. 20261120001000 이 지웠지만 그 뒤 생긴 줄이 있으면 메시지를 지우기 전에 다시 지운다(session.thread_id 가 메시지를 막는다)
select os.drop_team_channel_sessions();

drop function os.drop_team_channel_sessions();

-- 2. 지울 바이트의 대기열. 키는 바이트 저장소의 객체 키(packages/agents 의 driveObjectKey)이고 (조직, 키)마다 한 줄이다
create table os.byte_sweep
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    key text not null check (key <> '' and char_length(key) <= 400),
    queued_at timestamptz not null,
    primary key (tenant_id, key)
);

alter table os.byte_sweep enable row level security;
revoke all on os.byte_sweep from anon, authenticated;
grant select, insert, update, delete on os.byte_sweep to service_role;
create policy byte_sweep_deny_all on os.byte_sweep as restrictive for all to public using (false) with check (false);

-- 팀 공간의 지금 파일과 버전이 가리키던 바이트. 옮기기 전의 줄(글을 든 줄)은 바이트가 없다
insert into os.byte_sweep (tenant_id, key, queued_at)
select s.tenant_id, v.blob_key, now()
from os.drive_space s
join os.drive_file_version v on v.tenant_id = s.tenant_id and v.space_id = s.id
where s.kind = 'team' and v.blob_key is not null
union
select s.tenant_id, f.blob_key, now()
from os.drive_space s
join os.drive_file f on f.tenant_id = s.tenant_id and f.space_id = s.id
where s.kind = 'team' and f.blob_key is not null
on conflict do nothing;

-- 3. 팀의 줄. 공간을 지우면 파일 · 버전 · 공유가, 메시지를 지우면 끝난 스레드의 기록이 cascade 로 함께 지워진다
delete from os.drive_space where kind = 'team';
delete from os.channel_message where team_id is not null;
delete from os.plan_item where team_id is not null;
delete from os.attachment where team_id is not null;
delete from os.turned_off where seat like 'team:%';
delete from os.permission_rule where seat like '%/team:%';

-- 4. 팀을 가리키는 표. 팀과 팀원은 다른 표의 칸이 가리키므로 6 에서 지운다
drop table os.team_template;
drop table os.template_version;
drop table os.template;
drop table os.project_team;

-- 5. 칸. 외래 키 · 그 칸의 색인 · 「팀이거나 프로젝트」 검사는 칸과 함께 지워진다
alter table os.project drop column origin_team_id;

alter table os.channel_message drop column team_id;
alter table os.channel_message alter column project_id set not null;

alter table os.plan_item drop column team_id;
alter table os.plan_item alter column project_id set not null;

alter table os.drive_space drop column team_id;
alter table os.drive_space drop constraint drive_space_kind_check;
alter table os.drive_space add constraint drive_space_kind_check check (kind in ('org', 'project', 'agent', 'dm'));
alter table os.drive_space add constraint drive_space_check check (
    (kind = 'org' and project_id is null and agent_instance_id is null and user_id is null)
    or (kind = 'project' and project_id is not null and agent_instance_id is null and user_id is null)
    or (kind = 'agent' and agent_instance_id is not null and project_id is null and user_id is null)
    or (kind = 'dm' and agent_instance_id is not null and user_id is not null and project_id is null)
);

-- 붙이기의 키(target_key)는 team_id 로도 지었으므로 칸을 지우면 키 · 기본 키가 함께 지워진다. 남은 두 갈래로 다시 짓는다
alter table os.attachment drop column team_id cascade;
alter table os.attachment add column target_key text generated always as (
    case
        when project_id is not null then 'project:' || project_id::text
        else 'agent:' || agent_instance_id::text
    end
) stored not null;
alter table os.attachment add primary key (tenant_id, target_key, item_key);
alter table os.attachment add constraint attachment_target_check check (num_nonnulls(project_id, agent_instance_id) = 1);

alter table os.turned_off drop constraint turned_off_seat_check;
alter table os.turned_off add constraint turned_off_seat_check check (seat ~ '^(dm:[^:]+:[^:]+|project:[^:]+)$' and char_length(seat) <= 200);

-- 6. 팀과 팀원. 서로를 가리키므로(팀장 · 팀) 한 문장으로 지운다. 「전체」 팀의 트리거는 표와 함께 지워지고 그 함수는 따로 지운다
drop table os.team_member, os.team;

drop function os.team_everyone_guard();
drop function os.team_everyone_member_guard();
drop function os.team_everyone_member_move_guard();
