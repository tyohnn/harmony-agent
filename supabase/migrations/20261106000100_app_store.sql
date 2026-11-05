-- 7c-2 ~ 7c-4(앱 묶음 · 판 · 제출과 심사 · 스토어의 목록). 커넥터 등록부(20261106000000)처럼 조직의 경계를 지나는 전역 표다.
--
-- app_bundle        앱 묶음 하나. 앱 번호 하나에 하나이고 개발자 프로필의 것이다
-- app_version       판 하나. ZIP 바이트의 sha256 이 판이고 덧붙이기만 한다. 읽어 둔 묶음(read)과 스킬의 본문(skill_files)을 든다
-- app_submission    판 하나의 제출. 상태 · 리뷰 정보 · 검사 · 사람이 볼 판인지, 그리고 커널이 봉인한 리뷰 계정(sealed_account)을 둔다
-- app_review_event  심사의 사건(제출 · 거둠 · 심사 시작 · 승인 · 거절 · 게시 · 1차 검토). 덧붙이기만 한다
-- app_listing       스토어에 보이는 한 줄. 묶음 하나에 하나이고 게시한 판을 가리킨다. 슬러그는 앱 번호다
--
-- ⚠ app_version.connector_id 는 외래 키가 아니다. 커넥터를 지워도 판은 그때 이은 커넥터의 번호를 남긴다.
-- ⚠ ZIP 바이트는 두지 않는다. 판에는 읽어 둔 묶음과 스킬의 글만 둔다(그림은 v0 에 담지 않는다). 해시가 같은 판을 다시 올리면 같은 판이다.
-- ⚠ sealed_account 는 커널이 KERNEL_VAULT_KEY 로 봉인한 글이다. 심사자의 화면에서만 푼다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.app_bundle
(
    id uuid primary key,
    app_id text not null unique,
    publisher_id uuid not null references os.publisher (id) on delete cascade,
    created_at timestamptz not null
);

create table os.app_version
(
    id uuid primary key,
    bundle_id uuid not null references os.app_bundle (id) on delete cascade,
    hash text not null,
    read jsonb not null,
    skill_files jsonb not null,
    connector_id text,
    created_at timestamptz not null,
    unique (bundle_id, hash)
);

create table os.app_submission
(
    id uuid primary key,
    bundle_id uuid not null references os.app_bundle (id) on delete cascade,
    version_id uuid not null unique references os.app_version (id) on delete cascade,
    publisher_id uuid not null references os.publisher (id) on delete cascade,
    status text not null check (status in ('submitted', 'in_review', 'approved', 'rejected', 'published', 'withdrawn')),
    review jsonb not null,
    sealed_account text,
    checks jsonb not null,
    needs_reviewer boolean not null,
    created_at timestamptz not null,
    updated_at timestamptz not null
);

create index app_submission_bundle on os.app_submission (bundle_id, created_at desc);

create table os.app_review_event
(
    seq bigint generated always as identity primary key,
    submission_id uuid not null references os.app_submission (id) on delete cascade,
    at timestamptz not null,
    actor jsonb not null,
    kind text not null check (kind in ('submitted', 'withdrawn', 'review-started', 'approved', 'rejected', 'published', 'agent-note')),
    note text
);

create index app_review_event_submission on os.app_review_event (submission_id, seq);

create table os.app_listing
(
    id uuid primary key,
    bundle_id uuid not null unique references os.app_bundle (id) on delete cascade,
    slug text not null unique,
    publisher_id uuid not null references os.publisher (id) on delete cascade,
    version_id uuid not null references os.app_version (id),
    published_at timestamptz not null,
    updated_at timestamptz not null
);

alter table os.app_bundle enable row level security;
alter table os.app_version enable row level security;
alter table os.app_submission enable row level security;
alter table os.app_review_event enable row level security;
alter table os.app_listing enable row level security;
revoke all on os.app_bundle, os.app_version, os.app_submission, os.app_review_event, os.app_listing from anon, authenticated;
grant select, insert, update, delete on os.app_bundle, os.app_version, os.app_submission, os.app_review_event, os.app_listing to service_role;
create policy app_bundle_deny_all on os.app_bundle as restrictive for all to public using (false) with check (false);
create policy app_version_deny_all on os.app_version as restrictive for all to public using (false) with check (false);
create policy app_submission_deny_all on os.app_submission as restrictive for all to public using (false) with check (false);
create policy app_review_event_deny_all on os.app_review_event as restrictive for all to public using (false) with check (false);
create policy app_listing_deny_all on os.app_listing as restrictive for all to public using (false) with check (false);
