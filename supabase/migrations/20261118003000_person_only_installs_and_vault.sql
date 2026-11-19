-- 조직 단위로 남은 옛 줄을 지운다(2026-11-18, docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md 「남긴 것」의 두 번째 마이그레이션).
-- 앱은 사람마다 추가하고(os.person_app, 20261118001000), 연결은 사람마다만이다. 직전 PR 의 코드는 아래 줄을 더 읽지도 쓰지도 않는다.
--
-- app_installation               출처가 org 가 아닌 줄(조직이 설치하던 앱)을 지운다. 조직 앱의 등록 줄(source.kind = 'org')은 남는다
-- attachment                     app_installation 을 가리키던 외래 키를 걷는다. 붙인 앱의 줄은 사람이 추가한 앱(os.person_app)을 가리킬 수 있다
-- app_credential                 주인이 사람(person:)이 아닌 줄(org · team: · project: · agent:)을 지운다
-- app_credential_holder_check    주인은 사람의 줄 하나만 받는다. packages/apps 의 validHolder(credential.ts 의 HOLDER)와 짝이다
--
-- ⚠ 옮길 데이터는 없다(사람이 확인했다). 원격에도 지울 줄이 없거나, 있어도 새 코드가 읽지 않던 줄이다.
-- ⚠ 조직 설치 줄을 지우면 그 줄을 가리키던 os.attachment 의 줄이 함께 지워진다(on delete cascade). 그 뒤에 외래 키를 걷는다.
--   os.org_skill 의 외래 키(org_skill_app_fk, on delete restrict)는 조직 앱의 등록 줄만 가리키므로 지우는 줄과 겹치지 않는다.
-- ⚠ 키를 넣던 금고 줄(kind = 'token')을 지우는 일은 다른 마이그레이션(retire_key_credentials)의 몫이다. 이 파일은 주인으로만 가른다.
-- ⚠ 파일 DB 는 열 때 같은 줄을 걷는다(packages/agents 의 withoutOrgScoped).

delete from os.app_installation where source is null or source ->> 'kind' is distinct from 'org';

alter table os.attachment drop constraint attachment_tenant_id_app_id_fkey;

delete from os.app_credential where holder !~ '^person:';

alter table os.app_credential drop constraint app_credential_holder_check;
alter table os.app_credential add constraint app_credential_holder_check check (holder ~ '^person:[^[:space:]:/]+$');
