-- 12b(조직 안의 채널 접근). 채널의 공개 여부와 에이전트 기억의 범위.
--
-- team.visibility · project.visibility    채널의 공개 여부. 공개는 조직의 사람 누구나 읽고 들어오고, 비공개는 구성원만 본다. 기본은 공개다
-- memory.scope · memory_version.scope     에이전트 기억의 범위. org(조직 공개) · team:<번호> · project:<번호>(비공개 채널마다) ·
--                                         person:<사람 번호>(DM 의 사람마다)
--
-- ⚠ 지난 팀 · 프로젝트는 공개가 되고, 범위 없이 쌓인 지난 기억과 그 판은 조직 공개(org)로 옮긴다(칸의 기본값).
-- ⚠ 기억의 기본 키는 (저장소, 범위, 경로)가 된다. 같은 경로라도 범위가 다르면 다른 기억이다.
-- ⚠ 어느 범위를 누가 읽는지는 도메인(packages/agents 의 audience.ts)이 판정하고, 표는 범위의 꼴만 지킨다.
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다(20261104000002).

alter table os.team add column visibility text not null default 'public' check (visibility in ('public', 'private'));

alter table os.project add column visibility text not null default 'public' check (visibility in ('public', 'private'));

alter table os.memory add column scope text not null default 'org' check (scope ~ '^(org|(team|project|person):[^[:space:]:]+)$');
alter table os.memory drop constraint memory_pkey;
alter table os.memory add primary key (store_id, scope, path);

alter table os.memory_version add column scope text not null default 'org';
drop index os.memory_version_store;
create index memory_version_store on os.memory_version (store_id, scope, path, seq);
