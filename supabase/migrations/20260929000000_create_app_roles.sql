-- 앱이 DB 에 붙을 때 쓰는 전용 롤 둘. web 앱은 web_app, agent 앱은 agent_app 으로 붙는다.
--
-- ⚠ **롤은 앱(붙는 프로세스)당 하나다.** 스키마당 하나가 아니다. 앱이 새 스키마를 읽게 되면 그 앱의 롤에
--    GRANT 를 더하고, 앱이 늘면 그 앱의 롤이 따로 선다. 사고 반경을 앱마다 좁히는 것이 이 롤들의 목적이다.
--
-- ⚠ **이 파일은 이름만 만든다.** LOGIN · BYPASSRLS 속성과 비밀번호는 여기 두지 않는다. 비밀번호는 커밋되고
--    `schema_migrations.statements` 에도 남는다. 로컬은 `supabase/seed.sql`, 원격은 Management API 가 넣는다.
--
-- ⚠ 롤은 **클러스터 수준** 객체라 `db reset` 을 지나도 남는다. `if not exists` 가드가 없으면 두 번째 reset 이 깨진다.
--
-- GRANT 는 스키마를 세우는 마이그레이션이 함께 갖는다.

do $$
begin
    if not exists (select 1 from pg_roles where rolname = 'web_app') then
        create role web_app;
    end if;

    if not exists (select 1 from pg_roles where rolname = 'agent_app') then
        create role agent_app;
    end if;
end
$$;

comment on role web_app is
    'web 앱 전용 DB 접속 롤. LOGIN·BYPASSRLS·비밀번호는 마이그레이션 밖에서 부여한다';
comment on role agent_app is
    'agent 앱 전용 DB 접속 롤. LOGIN·BYPASSRLS·비밀번호는 마이그레이션 밖에서 부여한다';
