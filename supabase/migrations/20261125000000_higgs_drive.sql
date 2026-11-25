-- 프로젝트 공간을 Higgs(에이전트용 공유 드라이브)에 두는 길의 표(2026-11-25, Higgs 연동).
-- 바이트와 이력은 Higgs 에 있고, drive_file · drive_file_version 의 줄은 Higgs main 에서 만든 색인이다.
--
-- project.drive_backend        프로젝트 공간의 바이트를 어디에 두는가. native(바이트 저장소) · higgs. 만들 때 적고 바꾸지 않는다(project_drive_backend_guard)
-- drive_space.indexed_commit   Higgs 에 둔 공간에서 색인이 마지막으로 맞춘 commit. null 은 아직 맞춘 적이 없는 것이다. 서버가 비교 후 교체로만 바꾼다
-- drive_file(_version).higgs_commit · higgs_hash
--                              Higgs 가 든 버전의 몸: 그 바이트가 들어간 commit 과 Higgs 가 셈한 해시. 크기 · 형식은 바이트 저장소의 몸과 같은 칸(size · media_type)을 쓴다
--
-- ⚠ 줄의 몸은 셋 가운데 하나다: 옮기기 전의 글(content) · 바이트 저장소의 자리(blob_key · sha256) · Higgs 의 자리(higgs_commit · higgs_hash).
--    지운 버전은 아무것도 들지 않는다. 몸 검사(drive_file_body · drive_file_version_body)를 셋째 갈래와 함께 다시 단다.
-- ⚠ drive_backend 는 packages/agents 의 store-projects.ts 의 DRIVE_BACKENDS 와 짝이다. 한쪽을 고치면 다른 쪽도 고친다.
-- ⚠ 이미 있는 프로젝트는 native 다. 공간은 첫 쓰기 때 서므로 내려가거나 올라가면 두 곳에 쓰인다. 그래서 바꾸지 못하게 막는다.
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다(20261104000002). 함수는 anon · authenticated 가 호출하지 못한다.

alter table os.project
    add column drive_backend text not null default 'native',
    add constraint project_drive_backend_check check (drive_backend in ('native', 'higgs'));

-- 프로젝트의 드라이브 자리는 바꾸지 못한다
create function os.project_drive_backend_guard() returns trigger
    language plpgsql
    set search_path = ''
as
$$
begin
    if new.drive_backend is distinct from old.drive_backend then
        raise exception '프로젝트의 드라이브 자리는 바꾸지 못해요';
    end if;

    return new;
end;
$$;

create trigger project_drive_backend_guard before update on os.project for each row execute function os.project_drive_backend_guard();

revoke all on function os.project_drive_backend_guard() from public, anon, authenticated;

alter table os.drive_space
    add column indexed_commit text check (indexed_commit <> '');

alter table os.drive_file
    add column higgs_commit text check (higgs_commit <> ''),
    add column higgs_hash text check (higgs_hash <> ''),
    drop constraint drive_file_body,
    add constraint drive_file_body check (
        (content is not null and blob_key is null and sha256 is null and higgs_commit is null and higgs_hash is null and size is null and media_type is null)
        or (content is null and blob_key is not null and sha256 is not null and higgs_commit is null and higgs_hash is null and size is not null and media_type is not null)
        or (content is null and blob_key is null and sha256 is null and higgs_commit is not null and higgs_hash is not null and size is not null and media_type is not null)
    );

alter table os.drive_file_version
    add column higgs_commit text check (higgs_commit <> ''),
    add column higgs_hash text check (higgs_hash <> ''),
    drop constraint drive_file_version_body,
    add constraint drive_file_version_body check (
        (operation = 'deleted' and content is null and blob_key is null and sha256 is null and higgs_commit is null and higgs_hash is null and size is null and media_type is null)
        or (operation <> 'deleted' and content is not null and blob_key is null and sha256 is null and higgs_commit is null and higgs_hash is null and size is null and media_type is null)
        or (operation <> 'deleted' and content is null and blob_key is not null and sha256 is not null and higgs_commit is null and higgs_hash is null and size is not null and media_type is not null)
        or (operation <> 'deleted' and content is null and blob_key is null and sha256 is null and higgs_commit is not null and higgs_hash is not null and size is not null and media_type is not null)
    );
