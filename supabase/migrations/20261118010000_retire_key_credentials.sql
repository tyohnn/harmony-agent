-- 옛 API 키의 금고 줄을 지운다(2026-11-18, docs/decisions/2026-11-18-커넥터는-원격-MCP-이고-연결은-로그인-하나다.md 「다시 정한 것」).
-- 커넥터의 연결은 로그인(OAuth) 하나이고, 사람이 붙여 넣은 API 키를 봉인하던 줄(kind = 'token')은 「다시 연결(key-retired)」로만 읽혔다.
-- 그 줄을 짓는 길은 이미 없으므로 줄을 지우고, 다시 생기지 않게 제약을 하나 더 건다.
--
-- app_credential                 kind = 'token' 인 줄을 지운다
-- app_credential_kind_not_token  kind 가 'token' 이 아니어야 한다
--
-- ⚠ 종류의 목록 제약(app_credential_kind_check)은 고치지 않고 따로 하나를 더한다. 그 제약은 다른 정리(에이전트 계정 agent 의 줄)도 고칠 수 있어,
--   둘이 어느 차례로 적용되어도 서로를 되돌리지 않게 한다.
-- ⚠ 주인(holder)으로 줄을 가르지 않는다. org · team: · project: · agent: 의 줄을 걷는 일은 다른 마이그레이션의 몫이다.
-- ⚠ 직전 코드도 token 줄을 새로 적지 않으므로(키를 넣는 길은 이미 걷었다) 앱 배포보다 먼저 적용되어도 깨지지 않는다.
-- ⚠ 파일 DB 는 열 때 같은 줄을 걷는다(packages/apps 의 withoutRetiredKeys).

delete from os.app_credential where kind = 'token';

alter table os.app_credential add constraint app_credential_kind_not_token check (kind <> 'token');
