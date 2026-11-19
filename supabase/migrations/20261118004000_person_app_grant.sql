-- 앱의 동의를 사람마다로(2026-11-18, docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md).
-- 앱은 사람마다 추가하고 연결도 사람마다다. 앱이 갖는 권한(「허용」)도 그 앱을 추가하고 연결하는 사람, 곧 턴의 실행 주체가 정한다.
--
-- person_app_grant    (조직, 사람, 앱 번호)마다 한 동의. 앱이 갖는 권한은 매니페스트가 청한 것 가운데 여기 적힌 것이다. 대화 공유(7d-3)도 그 사람의 것이다
--
-- ⚠ 옛 표 os.app_grant((조직, 앱)마다 하나)는 지우지 않는다. 새 코드는 읽지도 쓰지도 않고, 지우는 일은 다음 마이그레이션의 몫이다(두 번에 나누기).
--   옮길 데이터는 없다(사람이 확인했다). 조직의 동의 하나를 누구의 것으로 옮길지 정할 수도 없다.
-- ⚠ (tenant_id, user_id) 는 os.member 를 가리킨다. 구성원을 빼도 os.member 의 행은 남으므로(removed_at) 줄도 남는다.
-- ⚠ app_id 는 설치의 외래 키가 아니다(app_grant 와 같은 까닭). 앱을 빼면 커널이 그 사람의 동의를 지운다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.person_app_grant
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    user_id uuid not null,
    app_id text not null,
    permissions text[] not null,
    share_conversations boolean not null default false,
    granted_at timestamptz not null,
    updated_at timestamptz not null,
    primary key (tenant_id, user_id, app_id),
    foreign key (tenant_id, user_id) references os.member (tenant_id, user_id) on delete cascade
);

create index person_app_grant_app_idx on os.person_app_grant (tenant_id, app_id);

alter table os.person_app_grant enable row level security;
revoke all on os.person_app_grant from anon, authenticated;
grant select, insert, update, delete on os.person_app_grant to service_role;
create policy person_app_grant_deny_all on os.person_app_grant as restrictive for all to public using (false) with check (false);
