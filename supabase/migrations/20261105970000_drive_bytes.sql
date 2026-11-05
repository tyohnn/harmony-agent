-- 드라이브의 바이트를 글 칸에서 꺼내 바이트 저장소(Supabase Storage, 로컬은 파일 시스템)로 옮긴다
-- (docs/decisions/2026-11-05-드라이브의-바이트는-바이트-저장소에-두고-장부는-자리만-든다.md).
--
-- drive_file · drive_file_version 이 내용 대신 바이트의 자리를 든다: 객체 열쇠(blob_key) · 바이트 수(size) · SHA-256(sha256) · 미디어 형식(media_type).
-- 파일에는 변하지 않는 번호(file_id)를 둔다. 같은 경로에서는 지웠다 다시 써도 그대로이고, 공유처럼 파일을 가리킬 표가 이 번호를 가리킨다.
-- 이미 있던 파일은 (공간, 경로)마다 번호 하나를 받는다.
--
-- ⚠ 지난 판의 글(content)은 그대로 둔다. 커널이 처음 읽을 때나 옮기는 스크립트(scripts/move-drive-bytes.mjs)가 바이트 저장소에 두고 자리로 바꾼다.
--    바꾸는 동안에도 그 글로 읽힌다. 한 줄은 글과 자리 가운데 하나만 든다(지운 판은 둘 다 없다).
-- ⚠ 판은 여전히 덧붙이기만 한다. 고칠 수 있는 것은 「글 → 자리」 옮기기 하나이고, 그때도 다른 칸은 바뀌지 않는다(os.drive_version_move_only).
-- ⚠ 열쇠는 판마다 하나다(blob_key 의 부분 유일 색인). 같은 객체를 두 판이 가리키지 않아 한 판을 지워도 다른 판의 바이트가 남는다.
-- ⚠ 버킷(drive, 비공개)은 사람이 만든다. storage.objects 에는 정책을 두지 않는다. 서버 열쇠만 Storage 를 부르고, RLS 를 지나치는 서버 열쇠
--    밖의 길(anon · authenticated)은 정책이 없어 모두 거절된다.

alter table os.drive_file
    alter column content drop not null,
    add column blob_key text,
    add column size integer check (size >= 0 and size <= 4194304),
    add column sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
    add column media_type text check (media_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'),
    add constraint drive_file_body check (
        (content is not null and blob_key is null and size is null and sha256 is null and media_type is null)
        or (content is null and blob_key is not null and size is not null and sha256 is not null and media_type is not null)
    );

alter table os.drive_file_version
    add column blob_key text,
    add column size integer check (size >= 0 and size <= 4194304),
    add column sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
    add column media_type text check (media_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'),
    add constraint drive_file_version_body check (
        (operation = 'deleted' and content is null and blob_key is null and size is null and sha256 is null and media_type is null)
        or (operation <> 'deleted' and content is not null and blob_key is null and size is null and sha256 is null and media_type is null)
        or (operation <> 'deleted' and content is null and blob_key is not null and size is not null and sha256 is not null and media_type is not null)
    );

-- 파일의 번호. 지난 판을 채우는 동안 덧붙이기 전용 트리거를 떼고, 다 채운 뒤 옮기기만 받는 트리거로 다시 단다
drop trigger drive_file_version_append_only on os.drive_file_version;

alter table os.drive_file add column file_id uuid;
alter table os.drive_file_version add column file_id uuid;

with numbered as (select space_id, path, gen_random_uuid() as file_id from (select distinct space_id, path from os.drive_file_version) paths)
update os.drive_file_version v set file_id = numbered.file_id from numbered where v.space_id = numbered.space_id and v.path = numbered.path;

update os.drive_file f set file_id = v.file_id from (select distinct space_id, path, file_id from os.drive_file_version) v where f.space_id = v.space_id and f.path = v.path;
update os.drive_file set file_id = gen_random_uuid() where file_id is null;

alter table os.drive_file alter column file_id set not null;
alter table os.drive_file_version alter column file_id set not null;

create unique index drive_file_file_id on os.drive_file (file_id);
create index drive_file_version_file on os.drive_file_version (file_id, version);

create unique index drive_file_version_blob_key on os.drive_file_version (blob_key) where blob_key is not null;

-- 옮기지 않은 판을 조직마다 오래된 차례로 찾는다(옮기는 스크립트)
create index drive_file_version_inline on os.drive_file_version (tenant_id, created_at) where content is not null;

-- 판은 덧붙이기만 한다. 다만 옮기기 전의 글을 바이트의 자리로 바꾸는 일 하나는 받는다. 그 밖의 고침은 지난 트리거와 같은 글로 거절한다
create function os.drive_version_move_only() returns trigger
    language plpgsql
    set search_path = ''
as
$$
begin
    if old.content is not null and old.blob_key is null
        and new.content is null and new.blob_key is not null
        and new.id = old.id and new.space_id = old.space_id and new.tenant_id = old.tenant_id and new.file_id = old.file_id and new.path = old.path
        and new.version = old.version and new.operation = old.operation and new.author = old.author and new.created_at = old.created_at
    then
        return new;
    end if;

    raise exception '% 는 덧붙이기만 하는 표예요', tg_table_name;
end;
$$;

create trigger drive_file_version_append_only before update on os.drive_file_version for each row execute function os.drive_version_move_only();

revoke all on function os.drive_version_move_only() from public, anon, authenticated;
