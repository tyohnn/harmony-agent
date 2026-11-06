-- 배포의 에이전트 계정(docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md).
--
-- app_credential.holder    주인에 agent:<배포 번호> 를 더한다. 조직 소유자가 자기 토큰으로 앱의 등록 끝점(RFC 7591)에 그 배포를 등록한 줄이다
-- app_credential.kind      종류에 agent 를 더한다. 봉인한 글은 등록의 관리 토큰(RFC 7592)과 마지막으로 받은 접근 토큰이다. 비밀은 없다
--
-- ⚠ 주인이 가리키는 배포는 외래 키가 아니다. 다른 주인(팀 · 프로젝트 · 사람)과 같은 까닭이다. 배포를 보관하면 커널이 앱의 등록과 이 줄을 함께 지운다.
-- ⚠ 무늬는 커널(packages/apps 의 validHolder)과 같다.

alter table os.app_credential drop constraint app_credential_holder_check;
alter table os.app_credential add constraint app_credential_holder_check check (holder ~ '^(org|(team|project|person|agent):[^[:space:]:/]+)$');

alter table os.app_credential drop constraint app_credential_kind_check;
alter table os.app_credential add constraint app_credential_kind_check check (kind in ('oauth', 'token', 'agent'));
