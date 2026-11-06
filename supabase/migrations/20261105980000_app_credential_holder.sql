-- 앱의 자격 증명은 청중을 따른다(docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md).
--
-- app_credential.holder    자격 증명의 주인. 기억의 범위와 같은 열쇠다: org · team:<팀 번호> · project:<프로젝트 번호> · person:<사람 번호>
--                          DM 의 차례는 그 사람의 줄, 비공개 채널의 차례는 그 채널의 줄, 공개 채널과 사람 없는 차례는 조직 공개 줄을 싣는다
-- app_credential.subject   인가 서버가 아는 이 연결의 사용자(OIDC 의 ID 토큰 sub). 채널의 증서가 구성원 목록을 이 값으로 싣는다
--
-- ⚠ 지난 줄은 칸의 기본값(org)으로 조직 공개가 된다. 그 토큰은 이미 조직의 모든 대화에 실리던 것이라 새로 새는 것이 없다.
-- ⚠ 기본 키가 (tenant_id, app_id, holder)로 바뀐다. 조직 공개 줄의 봉인 문맥은 주인을 싣기 전 그대로라 다시 봉인하지 않는다.
-- ⚠ holder 의 모양은 커널(packages/apps 의 validHolder)과 같은 무늬로 막는다. 주인이 가리키는 팀 · 프로젝트 · 사람은 외래 키가 아니다.
--   기억의 범위(20261105900200)와 같은 까닭이다.

alter table os.app_credential
    add column holder text not null default 'org'
        constraint app_credential_holder_check check (holder ~ '^(org|(team|project|person):[^[:space:]:/]+)$'),
    add column subject text;

alter table os.app_credential drop constraint app_credential_pkey;
alter table os.app_credential add primary key (tenant_id, app_id, holder);
