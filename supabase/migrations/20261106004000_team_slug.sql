-- 팀의 슬러그(2026-11-06, docs/decisions/2026-11-06-메모리는-공간의-memory-폴더이고-세션은-프로젝트-팀-에이전트의-MEMORY-md-를-받는다.md).
-- 메모리 도구의 팀 경로를 이름이 아니라 슬러그로 부른다(/memories/team/<슬러그>). 이름이 같은 팀이 한 조직에 둘 서면 경로가 겹치기 때문이다.
--
-- team.slug    조직 안에서 유일한 짧은 이름. 만들 때 서버가 이름과 팀 번호로 한 번 짓고(packages/agents 의 pickSlug), 이름을 바꿔도 그대로다
--
-- ⚠ 슬러그는 늘 팀 번호(하이픈을 뺀 것)의 앞 여섯 자를 붙인다(마케팅-3f9a1c). 겹칠 때만 -2 를 붙이면 구성원이 같은 이름의 팀을 만들어 돌려받은
--    슬러그로 보이지 않는 비공개 팀이 있는지 알아낼 수 있기 때문이다(Vercel 보안 리뷰 2026-11-06). 앞 여섯 자까지 같은 슬러그가 이미 있으면 8 · 12 · 32 자로 늘린다.
-- ⚠ 지난 팀은 여기서 채운다. 이름의 소문자에서 띄어쓰기를 하이픈으로 바꾸고 ASCII 기호를 걷는다. 한글은 그대로 둔다.
--    서버의 slugBase 는 ASCII 밖의 기호(· 「 」 …)도 걷지만 여기서는 남긴다. 슬러그는 유일하고 바뀌지
--    않기만 하면 되므로 지난 팀의 슬러그가 서버가 지었을 것과 한 글자 다를 수 있다.
-- ⚠ RLS 는 그대로다(os.team 은 20261105100000 에서 모두 거절이다).

alter table os.team add column slug text;

do $$
declare
    row record;
    base text;
    candidate text;
    hex text;
    tail integer;
begin
    for row in select id, tenant_id, name from os.team order by tenant_id, created_at, id
    loop
        base := lower(btrim(row.name));
        base := regexp_replace(base, '[!-,./:-@\[-`{-~]', '', 'g');
        base := regexp_replace(base, '\s+', '-', 'g');
        base := regexp_replace(base, '-{2,}', '-', 'g');
        base := btrim(left(btrim(base, '-'), 40), '-');

        if base = '' then
            base := '팀';
        end if;

        hex := replace(row.id::text, '-', '');

        foreach tail in array array[6, 8, 12, 32]
        loop
            candidate := base || '-' || left(hex, tail);
            exit when not exists (select 1 from os.team where tenant_id = row.tenant_id and slug = candidate);
        end loop;

        update os.team set slug = candidate where id = row.id;
    end loop;
end
$$;

alter table os.team alter column slug set not null;
alter table os.team add constraint team_slug_present check (slug <> '');
alter table os.team add constraint team_slug_unique unique (tenant_id, slug);
