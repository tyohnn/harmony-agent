-- 프로젝트를 만든 사람(2026-11-18, docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md).
-- 프로젝트의 턴(사람이 보낸 말 · 일정 · 웹훅 · 앱 이벤트)은 만든 사람이 추가한 앱과 그 사람의 연결로 실행된다(packages/agents 의 runnerOf).
--
-- project.created_by    만든 사람. (tenant_id, created_by) 가 os.member 를 가리킨다
--
-- ⚠ 이 칸을 들이기 전에 만든 프로젝트는 비어 있다. 누가 만들었는지 적힌 곳이 없어 채우지 않는다. 비어 있는 프로젝트의 턴은 앱을 싣지 않는다.
-- ⚠ 구성원을 빼도 os.member 의 행은 남으므로(removed_at) 외래 키가 걸린 채로 둔다. 조직을 지우면 프로젝트도 함께 지워진다.
-- ⚠ RLS 는 그대로다(모두 거절).

alter table os.project add column created_by uuid;
alter table os.project add constraint project_created_by_fk foreign key (tenant_id, created_by) references os.member (tenant_id, user_id);
