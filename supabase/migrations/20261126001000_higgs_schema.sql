-- 프로젝트 공간의 드라이브 Higgs 의 표(2026-11-26). 따로 띄우던 Higgs 서버를 걷고 packages/higgs 가 이 표에 바로 쓴다.
--
-- higgs.chunk    조각. 이름은 바이트의 SHA-256 이고 같은 바이트는 한 번만 저장한다. 드라이브를 가리지 않는다(이름이 곧 내용이다)
-- higgs.commit   commit. 부모 commit 들과 그 시점의 파일 목록(files: 경로 → 해시 · 크기 · 조각)을 든다. 이름은 내용의 SHA-256 이다
-- higgs.head     드라이브마다 main 이 가리키는 commit. 서버가 비교 후 교체로만 옮긴다
--
-- ⚠ commit.session 은 그 commit 을 만든 세션이다. 세션 하나에 commit 하나라서 같은 세션이 두 번 넣으면 고유 제약이 막는다.
--    합치며 만든 commit 은 세션이 없다.
-- ⚠ 누가 어느 드라이브를 읽고 쓰는지는 여기서 정하지 않는다. 커널이 os 의 공간 권한(canRead · canWrite)으로 정하고 드라이브 이름을 넘긴다.
-- ⚠ RLS 는 os 와 같이 모두 거절이다(20261104000002). 커널은 소유자로 붙어 RLS 를 지나지 않는다.
-- ⚠ 하모니 운영 DB 에는 걷은 Higgs 서버를 세우려던 빈 higgs 스키마가 있을 수 있어 `if not exists` 로 받고 주인을 postgres 로 돌린다.

create schema if not exists higgs;
alter schema higgs owner to postgres;
revoke all on schema higgs from public, anon, authenticated;

create table higgs.chunk
(
    hash       text primary key check (hash ~ '^[0-9a-f]{64}$'),
    bytes      bytea not null,
    created_at timestamptz not null default now()
);

create table higgs.commit
(
    id           text primary key check (id ~ '^[0-9a-f]{64}$'),
    drive        text not null check (drive <> ''),
    parents      text[] not null,
    files        jsonb not null check (jsonb_typeof(files) = 'object'),
    author       text not null check (author <> ''),
    on_behalf_of text check (on_behalf_of <> ''),
    message      text not null,
    session      text unique check (session <> ''),
    created_at   timestamptz not null
);

create index commit_drive on higgs.commit (drive);

create table higgs.head
(
    drive      text primary key check (drive <> ''),
    commit     text not null references higgs.commit (id),
    updated_at timestamptz not null
);

do
$$
declare
    t text;
begin
    foreach t in array array['chunk', 'commit', 'head']
    loop
        execute format('revoke all on higgs.%I from public, anon, authenticated', t);
        execute format('alter table higgs.%I enable row level security', t);
        execute format('create policy %I on higgs.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;
