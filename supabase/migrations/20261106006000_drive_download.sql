-- 드라이브 파일의 내려받기 주소(2026-11-06, docs/decisions/2026-11-06-드라이브의-링크는-앱의-화면으로-열고-앱이-없으면-창-안에서-연다.md 의 「파일의 형식으로 열기」).
-- 파일을 열 수 있는 앱(opens 의 mediaTypes)에 넘기는 주소는 불투명한 토큰이다. 토큰이 가리키는 조직 · 앱 · 공간 · 경로 · 판 · 끝나는 때는 이 표가 들고,
-- 주소(앱 서버의 접근 로그에 남을 수 있다)에는 조직 · 공간 · 경로가 실리지 않는다.
--
-- drive_download    토큰의 해시(sha-256, 16진수) 하나에 한 줄. 앱이 처음 받은 때(received_at)를 적는다
--
-- ⚠ 토큰은 두지 않고 해시만 둔다. 이 표가 새도 받을 수 있는 주소가 되지 않는다.
-- ⚠ space_id · app_id 는 외래 키가 아니다. 공간이나 앱이 지워져도 줄은 5분 안에 끝나고, 받을 때 서버가 공간과 앱의 동의를 다시 본다.
-- ⚠ 조직을 지우면 함께 지워진다. RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 읽고 쓴다.

create table os.drive_download
(
    token_hash text primary key check (token_hash <> ''),
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    app_id text not null,
    space_id text not null,
    path text not null,
    version integer not null check (version > 0),
    expires_at timestamptz not null,
    created_at timestamptz not null,
    received_at timestamptz
);

create index drive_download_tenant_app on os.drive_download (tenant_id, app_id, created_at);

alter table os.drive_download enable row level security;
revoke all on os.drive_download from anon, authenticated;
grant select, insert, update, delete on os.drive_download to service_role;
create policy drive_download_deny_all on os.drive_download as restrictive for all to public using (false) with check (false);
