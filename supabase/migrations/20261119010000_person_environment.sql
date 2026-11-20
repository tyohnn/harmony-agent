-- 환경은 사람의 것이다(2026-11-19, docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md 「환경도 사람의 것」).
--
-- environment.created_by  주인. 꼭 있다. 주인만 환경을 보고 바꾼다(판정은 커널, RLS 는 그대로 모두 거절)
-- environment_default     기본 환경은 조직마다 하나 → (조직, 사람)마다 하나
--
-- ⚠ 주인 없는 줄(조직의 기본 환경 · 만든 사람 칸이 생기기 전의 환경)은 지운다. 원격에 옮길 데이터가 없다(사람의 결정).
--   그 환경을 가리키던 고용한 에이전트 · 세션은 환경 칸을 비운다. 그 고용한 에이전트의 턴은 실행 주체의 기본 환경으로 돈다. 파일 DB 는 열 때 같은 일을 한다(withOwnedEnvironments).
-- ⚠ 칸을 지우거나 이름을 바꾸지 않는다. 직전 코드는 기본 환경을 사람 없이 세우려다 not null 에 걸리지만, 원격에 쓰는 사람이 없어 고용한 에이전트 순서와 무관하다.
update os.agent_instance set environment_id = null
where environment_id in (select id from os.environment where created_by is null or created_by = '');

update os.session set environment_id = null
where environment_id in (select id from os.environment where created_by is null or created_by = '');

delete from os.environment where created_by is null or created_by = '';

alter table os.environment
    alter column created_by set not null,
    add constraint environment_created_by_check check (created_by <> '');

drop index os.environment_default;

create unique index environment_default on os.environment (tenant_id, created_by) where is_default;
