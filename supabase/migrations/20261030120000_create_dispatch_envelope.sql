-- dispatch: 커밋 뒤에 밖으로 나가는 것(메일 · 메신저 글 · 웹훅 · 에이전트 호출)을 봉투 하나로 적는 장부.
--
-- 도메인마다 발송 장부를 따로 두면 집기 · 임대 · 재시도를 저마다 다시 적게 된다. 이 표가 「언제 보내고 몇 번 깨졌나」를
-- 한 자리에 모으고, 「무엇을 누구에게」는 각 도메인의 표에 남긴다. 상태 전이와 재시도의 판정은 `packages/dispatch` 의
-- 순수 함수가 갖고, 이 표는 적기만 한다(`docs/decisions/2026-10-30-발송은-봉투-하나로-모은다.md`).
--
-- ⚠ **봉투 하나는 채널 하나다.** 메신저 글 한 통과 메일 한 통은 봉투 둘이다.
-- ⚠ **도메인을 모른다.** 종류(`kind`)가 `billing.invoice_mail` 처럼 도메인을 제 값으로 든다.
-- ⚠ **봉투를 지우는 길이 없다.** 장부다. 어느 앱의 롤에도 DELETE 가 없다.
-- ⚠ **payload 에는 도메인 행의 id 와 보낼 때 고를 값만 싣는다.** 받는 주소 · 본문 · 금액은 각 도메인의 표에 둔다.
--    발송기가 도는 앱이 이 표 전체를 읽으므로, 여기에 실은 것은 그 앱에 통째로 열린다.

create schema dispatch;

comment on schema dispatch is '커밋 뒤에 밖으로 나가는 것(메일 · 메신저 글 · 웹훅 · 에이전트 호출)의 발송 장부';

create table dispatch.envelope
(
    id              bigint      generated always as identity primary key,
    kind            text        not null check (kind ~ '^[a-z_][a-z0-9_]*(\.[a-z0-9_]+)+$'),
    -- 봉투가 가리키는 도메인의 행. 표가 종류마다 달라 참조를 걸지 않는다
    subject_id      text,
    payload         jsonb       not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
    -- ⚠ 같은 열쇠로 두 번 쌓으면 앞의 봉투가 남는다(INV-DISPATCH-03)
    idempotency_key text        not null unique check (length(idempotency_key) between 1 and 300),
    status          text        not null default 'pending'
        check (status in ('pending', 'sending', 'sent', 'skipped', 'dead')),
    attempts        integer     not null default 0 check (attempts >= 0),
    not_before      timestamptz not null,
    claimed_at      timestamptz,
    last_error      text,
    result          jsonb       check (result is null or jsonb_typeof(result) = 'object'),
    created_at      timestamptz not null,
    settled_at      timestamptz,
    updated_at      timestamptz not null default now(),

    -- 닫힌 봉투만 닫힌 때를 갖는다
    constraint envelope_settled_check check ((status in ('sent', 'skipped', 'dead')) = (settled_at is not null)),
    -- 집힌 봉투는 집힌 때를 갖는다. 임대가 그 때로 풀린다
    constraint envelope_claimed_check check (status <> 'sending' or claimed_at is not null)
);

comment on table dispatch.envelope is '발송 봉투 하나. 집고 미루고 닫는 판정은 packages/dispatch 가 갖는다';

-- 발송기가 집는 자리. 닫힌 봉투는 쌓여도 이 인덱스를 키우지 않는다
create index envelope_claimable_idx on dispatch.envelope (kind, id) where status in ('pending', 'sending');
-- 하루 한 번의 dead 요약
create index envelope_dead_idx on dispatch.envelope (settled_at) where status = 'dead';
-- 화면이 한 행의 발송 이력을 읽는 자리
create index envelope_subject_idx on dispatch.envelope (kind, subject_id);

-- ── 닫힌 봉투 ────────────────────────────────────────────────────────────────
-- ⚠ **닫힌 봉투는 바뀌지 않는다.** sent · skipped · dead 를 pending 으로 되돌리면 나간 메일이 다시 나간다.
--    닫는 문장이 `status = 'sending'` 인 줄만 바꾸지만, UPDATE 권한을 가진 롤이 그 문장 밖에서 되돌리는 길을
--    여기서 막는다. 사람이 dead 를 다시 보내려면 새 열쇠로 새 봉투를 쌓는다.
create function dispatch.envelope_closed_guard() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    if old.status in ('sent', 'skipped', 'dead') then
        raise exception 'DP001 닫힌 봉투는 바뀌지 않는다 (id %)', old.id using errcode = 'check_violation';
    end if;

    return new;
end;
$$;

create trigger envelope_closed_guard
    before update on dispatch.envelope
    for each row execute function dispatch.envelope_closed_guard();

-- ── 접근 ────────────────────────────────────────────────────────────────────
alter table dispatch.envelope enable row level security;

create policy deny_all on dispatch.envelope as permissive for all to public using (false) with check (false);

grant usage on schema dispatch to service_role;
grant all on all tables in schema dispatch to service_role;
grant all on all sequences in schema dispatch to service_role;
grant execute on function dispatch.envelope_closed_guard() to service_role;

-- ⚠ **발송기는 web 에서 돈다.** web_app 만 봉투를 쌓고 집고 닫는다. 쌓는 칸과 닫는 칸이 갈라져 있어 쌓은 종류 ·
--    가리키는 행 · 값 · 열쇠 · 쌓은 때는 아무도 고치지 못한다. agent_app 에는 주지 않는다. 에이전트가 봉투를 쌓을
--    일이 생기면 그때 INSERT 만 연다.
grant usage on schema dispatch to web_app;

grant insert (kind, subject_id, payload, idempotency_key, not_before, created_at)
    on dispatch.envelope to web_app;
grant update (status, attempts, not_before, claimed_at, last_error, result, settled_at, updated_at)
    on dispatch.envelope to web_app;
grant select on dispatch.envelope to web_app;
