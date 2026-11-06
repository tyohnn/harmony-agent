-- 앱이 DB 에 붙을 때 쓰는 전용 롤 둘. 창(apps/shell)은 shell_app, 콘솔(apps/console)은 console_app 으로 붙는다.
--
-- ⚠ **롤은 앱(붙는 프로세스)당 하나다.** 스키마당 하나가 아니다. 앱이 새 표를 읽게 되면 그 앱의 롤에 GRANT 를 더하고,
--    앱이 늘면 그 앱의 롤이 따로 선다. 사고 반경을 앱마다 좁히는 것이 이 롤들의 목적이다.
-- ⚠ **이 파일은 이름과 GRANT 만 만든다.** LOGIN · BYPASSRLS 속성과 비밀번호는 여기 두지 않는다. 비밀번호는 커밋되고
--    마이그레이션 기록에도 남는다. 로컬은 scripts/db-local.sh 가, 원격은 사람이 Supabase 에서 넣는다.
-- ⚠ 롤은 클러스터 수준이라 DB 를 지우고 다시 세워도 남는다. 그래서 `if not exists` 로 가드한다.
-- ⚠ RLS 는 모두 거절이고 두 롤은 bypassrls 로 붙으므로 **GRANT 가 유일한 경계다.** 새 표를 만드는 마이그레이션은 두 롤의 GRANT 를 함께 갖는다.
--
--   shell_app    모든 도메인 스키마의 표를 읽고 쓴다(커널 · 스케줄러 · 앱 API 가 이 프로세스에서 돈다)
--   console_app  개발자의 것(market)을 읽고 쓰고, 조직의 표는 읽기만 한다(집계 · 공유된 대화 · 로그인). 쓰는 것은 둘이다:
--                - 플레이그라운드가 지금 조직에 써 보는 판을 설치한다(apps.app_installation · apps.app_grant)
--                - 커넥터를 스캔할 때 그 조직이 연결한 토큰으로 도구 목록을 읽고(`scanConnector` → `bearerFor`), 끝나 가면 갱신해
--                  다시 적는다(apps.app_credential)
--                배포의 웹훅 비밀(agents.deployment_secret)은 읽지 않는다

do
$$
begin
    if not exists (select 1 from pg_roles where rolname = 'shell_app') then
        create role shell_app;
    end if;

    if not exists (select 1 from pg_roles where rolname = 'console_app') then
        create role console_app;
    end if;
end;
$$;

comment on role shell_app is '창(apps/shell) 전용 DB 접속 롤. LOGIN · BYPASSRLS · 비밀번호는 마이그레이션 밖에서 준다';
comment on role console_app is '콘솔(apps/console) 전용 DB 접속 롤. LOGIN · BYPASSRLS · 비밀번호는 마이그레이션 밖에서 준다';

-- 창: 모두
grant usage on schema org, agents, collab, sessions, apps, market to shell_app;
grant select, insert, update, delete on all tables in schema org, agents, collab, sessions, apps, market to shell_app;
grant usage, select on all sequences in schema org, agents, collab, sessions, apps, market to shell_app;
grant execute on function org.append_only(), collab.drive_version_move_only() to shell_app;

-- 콘솔: 개발자의 것은 읽고 쓴다
grant usage on schema org, agents, collab, sessions, apps, market to console_app;
grant select, insert, update, delete on all tables in schema market to console_app;
grant usage, select on all sequences in schema market to console_app;

-- 콘솔: 조직의 것은 읽기만 한다. 비밀을 든 표는 뺀다
grant select on all tables in schema org, agents, collab, sessions, apps to console_app;
revoke select on agents.deployment_secret from console_app;
grant update on apps.app_credential to console_app;
grant insert, update, delete on apps.app_installation, apps.app_grant to console_app;
