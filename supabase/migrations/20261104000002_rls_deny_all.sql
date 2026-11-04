-- RLS 는 모두 거절한다. 표는 서버(커널)만 읽고 쓰며, 누가 무엇을 볼 수 있는지는 서버의 비즈니스 로직이 정한다
-- (docs/decisions/2026-11-04-RLS-는-모두-거절하고-서버가-읽는다.md).
--
-- ⚠ 앞 마이그레이션의 「멤버만 자기 테넌트를 읽는다」 정책과 os.is_member 를 걷는다. anon · authenticated 는 표에 아무 권한도 없고,
--    RLS 는 켜 둔 채 모든 행을 거절하는 정책 하나만 둔다. 권한을 실수로 다시 주어도 행은 보이지 않는다.
-- ⚠ 커널은 service_role(또는 소유자)로 붙어 RLS 를 지나지 않는다. 테넌트로 좁히는 일은 장부의 질의가 한다(packages/store).

do
$$
declare
    t text;
begin
    foreach t in array array['tenant', 'member', 'agent', 'agent_version', 'environment', 'memory_store', 'memory', 'memory_version', 'instance', 'project', 'project_message', 'session', 'session_event']
    loop
        execute format('drop policy if exists %I on os.%I', case when t = 'tenant' then 'tenant_read' else t || '_read' end, t);
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('alter table os.%I enable row level security', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;

revoke usage on schema os from authenticated;
drop function if exists os.is_member(uuid);
