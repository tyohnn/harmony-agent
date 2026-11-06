-- 창 · 콘솔이 붙는 앱 롤 둘: `shell_app`(apps/shell) · `console_app`(apps/console). scaffold 의 `create_app_roles` 와 같은 모양이다.
--
-- ⚠ 이름과 권한만 만든다. LOGIN · BYPASSRLS · 비밀번호는 마이그레이션에 두지 않는다(이력에 평문으로 남는다). 원격은 사람이 따로 넣는다:
--      alter role shell_app with login bypassrls password '<비밀번호>';
--      alter role console_app with login bypassrls password '<비밀번호>';
--    접속 주소의 사용자는 풀러에서 `<롤>.<프로젝트 ref>` 다.
-- ⚠ RLS 는 모두 거절이다(20261104000002). 두 롤은 BYPASSRLS 로 지나가고, 누가 무엇을 보는지는 장부의 질의가 테넌트로 좁힌다(packages/store).
--    창과 콘솔은 같은 장부를 읽고 쓰므로 두 롤의 권한은 같다. 롤을 나눈 것은 열쇠가 새면 그 앱의 비밀번호만 바꾸려는 것이다.
-- ⚠ 앞으로 더할 표도 받도록 기본 권한을 준다. 마이그레이션을 적용하는 롤(원격은 postgres)이 만든 표에 걸린다.

do $$
declare
    role_name text;
begin
    foreach role_name in array array['shell_app', 'console_app']
    loop
        if not exists (select 1 from pg_roles where rolname = role_name)
        then
            execute format('create role %I nologin', role_name);
        end if;

        execute format('grant usage on schema os to %I', role_name);
        execute format('grant select, insert, update, delete on all tables in schema os to %I', role_name);
        execute format('grant usage, select on all sequences in schema os to %I', role_name);
        execute format('grant execute on all functions in schema os to %I', role_name);
        execute format('alter default privileges in schema os grant select, insert, update, delete on tables to %I', role_name);
        execute format('alter default privileges in schema os grant usage, select on sequences to %I', role_name);
        execute format('alter default privileges in schema os grant execute on functions to %I', role_name);
    end loop;
end
$$;
