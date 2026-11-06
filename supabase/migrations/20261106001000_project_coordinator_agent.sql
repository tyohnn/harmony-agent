-- 프로젝트의 코디네이터는 에이전트(배포)만 맡고 늘 있다(2026-11-06, 사람의 결정).
-- docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md
--
-- project.coordinator_user_id      걷는다. 사람은 코디네이터를 맡지 못한다
-- project.coordinator_instance_id  not null 이다. 코디네이터가 없는 프로젝트는 없다
--
-- ⚠ 어긋나는 행을 조용히 고치지 않는다. 사람이 코디네이터인 프로젝트나 코디네이터 에이전트가 없는 프로젝트가 하나라도 있으면
--    그 번호를 적고 실패한다. 사람이 그 프로젝트의 코디네이터를 에이전트로 정한 뒤 다시 적용한다.
-- ⚠ 배포를 지우면 코디네이터 칸을 비우던 외래 키(on delete set null)를 기본(no action)으로 바꾼다. 비울 수 없는 칸이기 때문이다.
--    조직을 지우는 한 문장 안에서 프로젝트도 함께 지워지면 문장이 끝날 때 검사하므로 막히지 않는다.
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다(20261104000002).

do $$
declare
    stray text;
begin
    select string_agg(id::text, ', ' order by created_at) into stray
    from os.project
    where coordinator_user_id is not null or coordinator_instance_id is null;

    if stray is not null then
        raise exception '코디네이터가 에이전트가 아닌 프로젝트가 있어요: %', stray
            using hint = '그 프로젝트의 코디네이터를 에이전트(배포)로 정한 뒤 이 마이그레이션을 다시 적용하세요.';
    end if;
end
$$;

alter table os.project
    drop constraint project_check,
    drop constraint project_tenant_id_coordinator_user_id_fkey,
    drop column coordinator_user_id,
    alter column coordinator_instance_id set not null,
    drop constraint project_coordinator_instance_id_tenant_id_fkey,
    add constraint project_coordinator_instance_id_tenant_id_fkey
        foreign key (coordinator_instance_id, tenant_id) references os.instance (id, tenant_id);
