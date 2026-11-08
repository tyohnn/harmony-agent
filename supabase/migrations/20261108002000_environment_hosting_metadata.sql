-- 환경의 호스팅과 메타데이터(Console 의 만들기 양식 「Hosting」 · 「Metadata」).
--
-- environment.hosting   cloud | self_hosted. 만든 뒤에 바꾸지 못한다(커널이 막는다). 지금 컴퓨터(로컬 어댑터)는 기록만 한다
-- environment.metadata  사람의 기록용 열쇠와 값(객체). 에이전트에게 보이지 않는다. 한도(쌍 16 · 열쇠 64자 · 값 512자)는 도메인이 잰다
--
-- ⚠ 칸을 더하기만 한다. 직전 코드가 이 칸 없이 쓰는 새 줄은 기본값(cloud · {})으로 서므로 배포 순서와 무관하다.
-- ⚠ 값의 목록은 packages/agents/src/environment-metadata.ts 의 HOSTINGS 와 짝이다(제약 environment_hosting).
alter table os.environment
    add column hosting text not null default 'cloud',
    add column metadata jsonb not null default '{}'::jsonb,
    add constraint environment_hosting check (hosting in ('cloud', 'self_hosted')),
    add constraint environment_metadata_object check (jsonb_typeof(metadata) = 'object');
