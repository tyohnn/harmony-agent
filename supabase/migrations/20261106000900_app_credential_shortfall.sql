-- 범위가 모자란 도구만 막는다(2026-11-06, 사람의 결정). 앱 도구 하나가 403 insufficient_scope 를 받아도 그 앱의 연결 전체를 「다시 연결」로 두지 않는다.
--
-- app_credential.missing_scope    모자란 범위: 서버가 청한 범위 가운데 받은 범위에 없는 것. 연결은 'connected' 그대로이고, 사람이 「권한 더 받기」로
--                                 받은 범위와 이 범위를 합쳐 다시 인가하면 지운다
-- app_credential.blocked_tools    범위를 적지 않았는데 403 을 받아 막힌 도구. [{ "tool": 이름, "scope"?: 받지 못한 범위 }] 배열이고, 그 도구만 막는다
--
-- app_credential.required_scope   걷는다. 받은 범위와 더 필요한 범위를 합쳐 들던 칸이고, 그 차이를 missing_scope 로 옮긴다
-- app_credential.reason           'scope'(범위가 모자라 다시 연결)를 걷는다. 범위가 모자라도 연결됨이다
--
-- ⚠ 봉인하지 않은 칸이다. 비밀이 아니고, 화면이 「권한 더 받기」를 세우고 커널이 도구를 고르는 데 쓴다.
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다(20261105800000).

alter table os.app_credential add column missing_scope text;

alter table os.app_credential add column blocked_tools jsonb not null default '[]'::jsonb check (jsonb_typeof(blocked_tools) = 'array');

-- 지난 줄을 옮긴다. 「다시 연결(scope)」은 연결됨으로, required_scope(받은 범위와 더 필요한 범위를 합친 것)는 받은 범위와의 차이로 옮긴다.
-- 파일 장부는 같은 규칙을 읽을 때 지난다(packages/apps 의 fromLegacyScope).
update os.app_credential
set missing_scope = nullif(array_to_string(array(
        select distinct_word from (
            select word as distinct_word, min(position) as first
            from unnest(regexp_split_to_array(coalesce(required_scope, ''), '\s+')) with ordinality as words (word, position)
            where word <> '' and not (word = any (regexp_split_to_array(coalesce(scope, ''), '\s+')))
            group by word
        ) as lacking
        order by first
    ), ' '), '')
where required_scope is not null;

update os.app_credential set status = 'connected', reason = null where status = 'needs-reconnect' and reason = 'scope';

update os.app_credential set reason = null where reason = 'scope';

alter table os.app_credential drop column required_scope;

alter table os.app_credential drop constraint app_credential_reason_check;

alter table os.app_credential add constraint app_credential_reason_check check (reason is null or reason in ('expired', 'revoked', 'server-changed', 'unreadable'));
