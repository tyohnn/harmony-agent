-- 조직마다 「전체」 팀 하나(2026-11-06, docs/decisions/2026-11-06-조직마다-전체-팀을-하나-두고-사람은-모두-그-팀원이다.md).
-- 조직 전체가 보는 자료는 이 팀의 채널에 둔다. 공유 공간은 자리에 동기화하지 않기로 했기 때문이다.
--
-- team.everyone   「전체」 팀이면 true. 조직마다 하나다(team_everyone_unique)
--
-- ⚠ 팀을 세우고 사람을 넣는 일은 장부(packages/store 의 postgresTeams)가 한다. 조직을 세울 때 팀을 세우고, 사람을 세울 때 그 사람을 넣는다.
--    여기서는 지난 조직을 채우고, 장부가 놓쳐도 깨지지 않을 규칙만 표에 건다.
-- ⚠ 「전체」 팀은 늘 공개다(team_everyone_public). 지우지 못하고(조직을 지울 때의 연쇄만 된다), 다른 팀이 「전체」 팀이 되거나 그 반대로 바뀌지 못한다.
-- ⚠ 「전체」 팀에서 사람을 빼거나 다른 팀으로 옮기지 못한다. 조직에서 뺀 사람(removed_at 이 찬 사람)과 조직을 지울 때의 연쇄만 빠진다. 에이전트는 다른 팀처럼 빠진다.
-- ⚠ 지난 조직의 「전체」 팀 슬러그는 서버의 pickSlug 처럼 「전체-<팀 번호의 앞 여섯 자>」다. 겹치면 8 · 12 · 32 자로 늘린다.
-- ⚠ RLS 는 그대로다(os.team · os.team_member 는 20261105100000 에서 모두 거절이다).

alter table os.team add column everyone boolean not null default false;
alter table os.team add constraint team_everyone_public check (not everyone or visibility = 'public');

create unique index team_everyone_unique on os.team (tenant_id) where everyone;

do $$
declare
    row record;
    team_id uuid;
    hex text;
    candidate text;
    tail integer;
begin
    for row in select t.id, t.created_at from os.tenant t where not exists (select 1 from os.team where tenant_id = t.id and everyone) order by t.id
    loop
        team_id := gen_random_uuid();
        hex := replace(team_id::text, '-', '');

        foreach tail in array array[6, 8, 12, 32]
        loop
            candidate := '전체-' || left(hex, tail);
            exit when not exists (select 1 from os.team where tenant_id = row.id and slug = candidate);
        end loop;

        insert into os.team (id, tenant_id, name, slug, visibility, everyone, created_at) values (team_id, row.id, '전체', candidate, 'public', true, row.created_at);
    end loop;
end
$$;

insert into os.team_member (team_id, tenant_id, user_id, instance_id, joined_at)
select t.id, m.tenant_id, m.user_id, null, now()
from os.member m
join os.team t on t.tenant_id = m.tenant_id and t.everyone
where m.removed_at is null
on conflict do nothing;

-- 「전체」 팀을 지우거나 「전체」 칸과 조직을 바꾸지 못한다. 조직을 지울 때의 연쇄는 조직 행이 먼저 지워져 지난다
create function os.team_everyone_guard() returns trigger
    language plpgsql
    set search_path = ''
as
$$
begin
    if tg_op = 'UPDATE' then
        if new.everyone is distinct from old.everyone or (old.everyone and new.tenant_id is distinct from old.tenant_id) then
            raise exception '「전체」 팀인지와 그 조직은 바꾸지 못해요';
        end if;

        return new;
    end if;

    if old.everyone and exists (select 1 from os.tenant where id = old.tenant_id) then
        raise exception '「전체」 팀은 지우지 못해요';
    end if;

    return old;
end;
$$;

create trigger team_everyone_guard before update or delete on os.team for each row execute function os.team_everyone_guard();

-- 「전체」 팀에서 조직의 사람을 빼지 못한다. 조직에서 뺀 사람과 연쇄(팀 · 사람 · 조직이 먼저 지워진 것)만 지난다
create function os.team_everyone_member_guard() returns trigger
    language plpgsql
    set search_path = ''
as
$$
begin
    if old.user_id is not null
        and exists (select 1 from os.team where id = old.team_id and everyone)
        and exists (select 1 from os.member where tenant_id = old.tenant_id and user_id = old.user_id and removed_at is null) then
        raise exception '「전체」 팀에서는 사람을 빼지 못해요';
    end if;

    return old;
end;
$$;

create trigger team_everyone_member_guard before delete on os.team_member for each row execute function os.team_everyone_member_guard();

-- 「전체」 팀의 사람 행을 다른 팀이나 다른 사람으로 옮기지 못한다. 옮기면 빼는 것과 같기 때문이다
create function os.team_everyone_member_move_guard() returns trigger
    language plpgsql
    set search_path = ''
as
$$
begin
    if old.user_id is not null
        and (new.team_id is distinct from old.team_id or new.user_id is distinct from old.user_id or new.tenant_id is distinct from old.tenant_id)
        and exists (select 1 from os.team where id = old.team_id and everyone) then
        raise exception '「전체」 팀에서는 사람을 빼지 못해요';
    end if;

    return new;
end;
$$;

create trigger team_everyone_member_move_guard before update on os.team_member for each row execute function os.team_everyone_member_move_guard();
