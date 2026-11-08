-- 환경의 비밀(2026-11-08, docs/decisions/2026-11-08-금고-대신-환경.md). 금고를 따로 두지 않고 비밀을 환경에 붙인다.
--
-- environment.secrets   { env_vars: [{ name, sealed }], network: [{ host, header, sealed }] }
--                       env_vars 는 세션의 셸에 들어가는 환경 변수, network 는 호스트 하나에 묶여 그 호스트로 가는 요청의 헤더에만 들어가는 토큰이다
--
-- environment.created_by  만든 사람의 번호. 비밀은 조직의 소유자와 만든 사람만 바꾼다(커널이 판정한다).
--                         기본 환경과 이 칸이 생기기 전의 환경은 비어 있고, 그 환경의 비밀은 소유자만 바꾼다
--
-- ⚠ sealed 는 앱 OAuth 토큰과 같은 봉인(AES-256-GCM, KERNEL_VAULT_KEY)이다. 장부는 풀지 않고, 환경을 읽는 길은 이름 · 호스트 · 헤더만 싣는다.
-- ⚠ 칸을 더하기만 한다. 직전 코드가 이 칸 없이 쓰는 새 줄은 빈 비밀로 서므로 배포 순서와 무관하다.
alter table os.environment
    add column secrets jsonb not null default '{"env_vars": [], "network": []}'::jsonb,
    add column created_by text,
    add constraint environment_secrets_object check (jsonb_typeof(secrets) = 'object');
