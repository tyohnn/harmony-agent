-- 앱 화면 공유의 조직 설정(2026-11-11, 7단계). 조직 소유자가 공개 링크를 막거나 허용한다.
--
-- widget_share_policy   조직마다 한 줄. 줄이 없으면 공개 링크를 허용한다
--
-- ⚠ 막을 때 그 조직의 모든 공개 링크의 해시(widget_share.public_token_hash)를 함께 걷는다. 다시 허용해도 옛 링크는 살아나지 않는다(서버가 한 묶음에서 한다).
-- ⚠ 누가 바꾸는지(조직 소유자)는 서버(커널의 widget-share-links.ts)가 판정한다.
-- ⚠ RLS 는 모두 거절이다. 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.widget_share_policy
(
    tenant_id uuid primary key references os.tenant (id) on delete cascade,
    public_links boolean not null,
    updated_by uuid not null,
    updated_at timestamptz not null
);

alter table os.widget_share_policy enable row level security;
revoke all on os.widget_share_policy from anon, authenticated;
grant select, insert, update, delete on os.widget_share_policy to service_role;
create policy widget_share_policy_deny_all on os.widget_share_policy as restrictive for all to public using (false) with check (false);
