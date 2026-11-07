-- 스킬은 폴더다(2026-11-07, 사람의 결정, docs/decisions/2026-11-06-앱과-독립-스킬은-팀-프로젝트-에이전트에-붙인다.md).
-- 판마다 폴더의 파일 목록을 행으로 둔다. 바이트는 표에 두지 않고 바이트 저장소(로컬 · Supabase Storage)에 sha256 을 열쇠로 둔다.
--
-- org_skill_file    판의 파일 하나. 경로는 판 안에서 하나이고, 루트의 SKILL.md 도 든다(그 글은 판의 content 에도 있다)
--
-- ⚠ 이 표가 서기 전에 올린 판에는 파일 행이 없다. 커널이 그 판을 SKILL.md 하나로 읽는다(filesOfVersion).
-- ⚠ 경로는 도메인(validSkillPath)이 재고 표는 모양만 한 번 더 막는다. 플러그인 폴더에 그대로 쓰므로 `..` 칸을 들이지 않는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.org_skill_file
(
    skill_id uuid not null,
    tenant_id uuid not null,
    version integer not null,
    path text not null check (length(path) between 1 and 255 and path !~ '(^|/)\.{1,2}(/|$)' and path !~ '(^/|//|/$|\\)'),
    size integer not null check (size >= 0),
    sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
    media_type text not null,
    primary key (skill_id, version, path),
    foreign key (skill_id, version) references os.org_skill_version (skill_id, version) on delete cascade,
    foreign key (skill_id, tenant_id) references os.org_skill (id, tenant_id) on delete cascade
);

alter table os.org_skill_file enable row level security;
revoke all on os.org_skill_file from anon, authenticated;
grant select, insert, update, delete on os.org_skill_file to service_role;
create policy org_skill_file_deny_all on os.org_skill_file as restrictive for all to public using (false) with check (false);
