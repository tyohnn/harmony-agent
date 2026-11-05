-- 9단계(앱에게 더 주기). 설치할 때의 동의 · 앱이 한 일 · 조직의 받은편지함 · 앱이 청한 다시 깨우기
-- (docs/decisions/2026-11-05-앱에게-더-주는-것은-설치할-때-동의받고-부를-때마다-판정한다.md)
--
-- app_grant              조직과 앱 하나에 하나인 동의. 앱이 갖는 권한은 매니페스트가 청한 것 가운데 여기 적힌 것이다
-- app_call               앱이 서버 API 를 부른 기록. 덧붙이기만 한다(os.append_only). 거절된 부름도 남는다
-- notification           조직의 받은편지함. 보낸 이(source)는 앱(app_actor)이거나 배포의 세션(session_actor)이다
-- app_wake               앱이 청한 다시 깨우기 한 번. 때가 오면 시계(tick)가 그 배포를 웹훅 실행으로 깨운다
-- deployment_run.source  앱이 청한 다시 깨우기가 깨운 실행이면 {type: "app_schedule", appId, appName, wakeId}
--
-- ⚠ 설치한 앱은 아직 표가 아니라 파일에 있어서 app_id 는 외래 키가 아니다. 앱을 지우면 커널이 그 앱의 동의를 지운다.
-- ⚠ app_call 은 세션이나 배포를 지워도 남는다. 그래서 session_id · deployment_id 도 외래 키가 아니다.
-- ⚠ 기록에는 내용을 싣지 않는다. 경로 · 공간 · 도구 이름 같은 자리만 detail 에 남는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.app_grant
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    app_id text not null,
    permissions text[] not null,
    granted_at timestamptz not null,
    updated_at timestamptz not null,
    primary key (tenant_id, app_id)
);

create table os.app_call
(
    id uuid primary key,
    seq bigserial not null,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    app_id text not null,
    api text not null,
    status integer not null check (status between 100 and 599),
    permission text,
    session_id uuid,
    deployment_id uuid,
    detail jsonb,
    at timestamptz not null
);

create index app_call_list on os.app_call (tenant_id, app_id, seq desc);

create trigger app_call_append_only before update on os.app_call for each row execute function os.append_only();

create table os.notification
(
    id uuid primary key,
    seq bigserial not null,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    title text not null check (char_length(title) between 1 and 80),
    body text check (body is null or char_length(body) <= 1000),
    source jsonb not null check (source ->> 'type' in ('app_actor', 'session_actor')),
    created_at timestamptz not null,
    read_at timestamptz
);

create index notification_list on os.notification (tenant_id, created_at desc, seq desc);

create table os.app_wake
(
    id uuid primary key,
    tenant_id uuid not null,
    app_id text not null,
    app_name text not null,
    deployment_id uuid not null,
    session_id uuid,
    at timestamptz not null,
    note text check (note is null or char_length(note) <= 2000),
    status text not null default 'pending' check (status in ('pending', 'fired', 'skipped')),
    run_id uuid,
    created_at timestamptz not null,
    settled_at timestamptz,
    foreign key (deployment_id, tenant_id) references os.instance (id, tenant_id) on delete cascade,
    check ((status = 'pending') = (settled_at is null))
);

create index app_wake_due on os.app_wake (tenant_id, at) where status = 'pending';

-- 8b 가 칸과 함께 건 이름 없는 검사(source 는 app_event 만)를 찾아 걷고, 이름을 붙여 다시 건다
do
$$
declare
    found text;
begin
    select conname into found from pg_constraint
    where conrelid = 'os.deployment_run'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%source%';

    if found is not null
    then
        execute format('alter table os.deployment_run drop constraint %I', found);
    end if;
end;
$$;

alter table os.deployment_run
    add constraint deployment_run_source_check check (source is null or (trigger = 'webhook' and source ->> 'type' in ('app_event', 'app_schedule')));

do
$$
declare
    t text;
begin
    foreach t in array array['app_grant', 'app_call', 'notification', 'app_wake']
    loop
        execute format('alter table os.%I enable row level security', t);
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;

grant usage on sequence os.app_call_seq_seq to service_role;
grant usage on sequence os.notification_seq_seq to service_role;
