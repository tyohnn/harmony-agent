-- 조직 앱(2026-11-16, docs/decisions/2026-11-16-설치하는-단위는-앱-하나이고-조직이-만든-스킬은-조직-앱에-든다.md).
-- 설치하는 단위를 앱 하나로 모은다. 조직이 만든 스킬은 조직 앱(설치 표의 한 줄, 출처 source.kind = 'org')에 든다.
--
-- org_skill.app_id    그 스킬이 든 조직 앱의 번호. (tenant_id, app_id) 가 os.app_installation 을 가리킨다
--
-- ⚠ 조직 앱은 설치 표의 한 줄이다. 커넥터를 잇기 전에는 매니페스트에 server 가 없다. 서버는 그 매니페스트를 MCP 의 길에 싣지 않는다
--   (packages/apps 의 decodeManifest 가 server 없는 줄을 거른다).
-- ⚠ 조직 앱은 삭제하지 않고 보관한다(source.archived). 외래 키는 on delete restrict 라 스킬이 든 조직 앱의 줄은 지워지지 않고,
--   서버의 deleteAppInstallation 은 조직 앱이면 지우려 하지 않고 false 로 답한다.
-- ⚠ 지난 독립 스킬은 여기서 옮긴다. 스킬 하나가 조직 앱 하나이고 번호는 packages/agents 의 orgAppIdFor 와 같은 규칙이다:
--   이름이 앱 번호로 쓰이면 그대로(숫자로 시작하면 app- 를 붙이고, 마흔 자까지), 그 조직에 같은 번호의 설치가 있으면 스킬 번호(하이픈을 뺀 것)의
--   앞 4 · 6 · 8 · 12 · 32 자를 꼬리로 붙인다. 이름이 창의 예약한 주소 이름(RESERVED_APP_IDS)이어도 꼬리를 붙인다.
--   파일 DB 는 같은 일을 열 때마다 withOrgApps 로 한다.
-- ⚠ 끈 줄(os.turned_off)의 옛 이름 org:<이름> 은 <앱 번호>:<이름> 으로 바꾼다. 사람이 끈 스킬이 옮긴 뒤 다시 켜지지 않게 한다.
-- ⚠ RLS 는 그대로다(두 표 모두 모두 거절이다). 새 표는 없다.

alter table os.org_skill add column app_id text;

do $$
declare
    row record;
    base text;
    candidate text;
    picked text;
    hex text;
    tail integer;
    -- packages/apps 의 RESERVED_APP_IDS 와 짝이다. 창의 /apps/<이름> 에 따로 선 주소라 앱 번호로 쓰지 않는다
    reserved text[] := array['connections', 'connectors', 'defaults', 'installed', 'mine', 'open', 'org', 'review', 'skills', 'store'];
begin
    for row in select id, tenant_id, name, created_by, created_at, archived from os.org_skill order by created_at, id
    loop
        if length(row.name) < 2 then
            base := 'app';
        elsif row.name ~ '^[a-z]' then
            base := rtrim(left(row.name, 40), '-');
        else
            base := rtrim(left('app-' || row.name, 40), '-');
        end if;

        hex := replace(lower(row.id::text), '-', '');
        picked := null;

        if length(row.name) >= 2
            and base ~ '^[a-z][a-z0-9-]{1,39}$' and position('--' in base) = 0
            and base <> all (reserved)
            and not exists (select 1 from os.app_installation where tenant_id = row.tenant_id and app_id = base) then
            picked := base;
        end if;

        if picked is null then
            foreach tail in array array[4, 6, 8, 12, 32]
            loop
                candidate := rtrim(left(base, 40 - 1 - least(tail, length(hex))), '-') || '-' || left(hex, tail);

                if candidate ~ '^[a-z][a-z0-9-]{1,39}$' and position('--' in candidate) = 0
                    and not exists (select 1 from os.app_installation where tenant_id = row.tenant_id and app_id = candidate) then
                    picked := candidate;
                    exit;
                end if;
            end loop;
        end if;

        if picked is null then
            picked := candidate;
        end if;

        insert into os.app_installation (tenant_id, app_id, manifest, source, installed_at, updated_at)
        values (
            row.tenant_id,
            picked,
            jsonb_build_object('id', picked, 'name', row.name, 'permissions', '[]'::jsonb),
            jsonb_build_object('kind', 'org', 'createdBy', row.created_by) || case when row.archived then jsonb_build_object('archived', true) else '{}'::jsonb end,
            row.created_at,
            row.created_at
        );

        update os.org_skill set app_id = picked where id = row.id;
    end loop;
end
$$;

insert into os.turned_off (tenant_id, seat, kind, item_id, created_at)
select off.tenant_id, off.seat, off.kind, skill.app_id || ':' || skill.name, off.created_at
from os.turned_off off
join os.org_skill skill on skill.tenant_id = off.tenant_id and off.item_id = 'org:' || skill.name
where off.kind = 'skill'
on conflict do nothing;

delete from os.turned_off off
using os.org_skill skill
where off.kind = 'skill' and skill.tenant_id = off.tenant_id and off.item_id = 'org:' || skill.name;

alter table os.org_skill alter column app_id set not null;
alter table os.org_skill add constraint org_skill_app_fk foreign key (tenant_id, app_id) references os.app_installation (tenant_id, app_id) on delete restrict;
create index org_skill_by_app on os.org_skill (tenant_id, app_id);
