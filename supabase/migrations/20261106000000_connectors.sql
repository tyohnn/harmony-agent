-- 7c-1(앱 스토어의 커넥터 등록부와 기본 카탈로그). 조직의 경계를 지나는 첫 표들이다.
--
-- publisher        개발자 프로필. 사람 하나에 하나이고, 커넥터와 앱 묶음은 프로필의 것이라 조직을 옮겨도 따라간다
-- connector        등록한 원격 MCP 서버 하나. 정준 주소(url_key) 하나에 하나이고 슬러그는 설치한 앱의 번호다. 주인은 운영(카탈로그)이거나 프로필이다
-- connector_scan   스캔 한 번의 결과(닿는지 · 인증 · 도구와 주석 · 사건 · 검사). 덧붙이기만 하고 마지막 것을 읽는다
-- app_installation 설치의 출처(source)를 더한다. 비어 있으면 매니페스트를 붙여 넣은 사설 앱이다
-- app_credential   자격 증명의 종류(kind)를 더한다. token 은 사람이 붙여 넣은 API 키를 봉인한 줄이다
--
-- ⚠ 전역 표에는 tenant_id 가 없다. 누가 무엇을 고칠 수 있는지는 커널이 판정한다(ownsConnector). 조직의 데이터(설치 · 금고)는 지금처럼 조직의 표에 둔다.
-- ⚠ url_key 는 커널이 정준 주소로 다듬어 넣는다(connectorKey). 끝의 슬래시와 호스트의 대소문자가 달라도 같은 열쇠다.
-- ⚠ publisher.user_id 는 auth.users 이거나 로컬 계정이라 외래 키를 걸지 않는다(identity 와 같은 까닭이다).
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.publisher
(
    id uuid primary key,
    user_id uuid not null unique,
    display_name text not null check (char_length(display_name) between 1 and 60),
    website text,
    support_email text,
    verified boolean not null default false,
    created_at timestamptz not null,
    updated_at timestamptz not null
);

create table os.connector
(
    id text primary key check (id ~ '^conn_[a-z0-9_-]{2,64}$'),
    slug text not null unique,
    name text not null,
    description text,
    url text not null,
    url_key text not null unique,
    variables jsonb,
    owner_kind text not null check (owner_kind in ('platform', 'publisher')),
    owner_publisher_id uuid references os.publisher (id) on delete cascade,
    auth jsonb not null,
    category text,
    docs_url text,
    status text not null check (status in ('registered', 'verified', 'broken')),
    verified_at timestamptz,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    check ((owner_kind = 'platform') = (owner_publisher_id is null))
);

create index connector_owner on os.connector (owner_publisher_id);

create table os.connector_scan
(
    seq bigint generated always as identity primary key,
    connector_id text not null references os.connector (id) on delete cascade,
    at timestamptz not null,
    body jsonb not null
);

create index connector_scan_latest on os.connector_scan (connector_id, at desc, seq desc);

alter table os.app_installation add column source jsonb;

alter table os.app_credential add column kind text not null default 'oauth' check (kind in ('oauth', 'token'));

alter table os.publisher enable row level security;
alter table os.connector enable row level security;
alter table os.connector_scan enable row level security;
revoke all on os.publisher, os.connector, os.connector_scan from anon, authenticated;
grant select, insert, update, delete on os.publisher, os.connector, os.connector_scan to service_role;
create policy publisher_deny_all on os.publisher as restrictive for all to public using (false) with check (false);
create policy connector_deny_all on os.connector as restrictive for all to public using (false) with check (false);
create policy connector_scan_deny_all on os.connector_scan as restrictive for all to public using (false) with check (false);
