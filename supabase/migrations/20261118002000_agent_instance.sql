-- 배포된 에이전트의 표 이름을 바꾼다(2026-11-18, 사람이 승인한 범위 ③). os.instance → os.agent_instance, 그 표를 가리키는 칸 *instance_id → *agent_instance_id.
--
-- ⚠ 이름만 바꾼다. 줄 · 칸의 값 · 외래 키의 관계는 그대로다. 외래 키 · 검사 · 생성 칸(attachment.holder)은 칸의 번호로 묶여 있어 RENAME 을 따라간다.
-- ⚠ 표나 칸의 이름을 글로 든 함수 · 뷰 · 트리거 · 정책은 없다(2026-11-18 에 os 스키마의 함수 본문 · 뷰 · 정책 식을 확인했다). 그래서 다시 만들 것이 없다.
--   함수(os.append_only · os.is_member · os.drive_version_move_only · os.team_everyone_*)는 instance 를 읽지 않고, 정책은 모두 false 다.
-- ⚠ 두 번에 나누는 규칙(.claude/rules/database.md)의 예외다. 옛 이름을 읽는 직전 코드가 이 마이그레이션 뒤에 잠시 실패할 수 있다는 것을 사람이 받아들였다.
-- ⚠ 제약 · 색인의 이름도 새 이름에 맞춘다. 고유 · 기본 키 제약의 이름을 바꾸면 그 색인의 이름도 함께 바뀐다.

alter table os.instance rename to agent_instance;

alter table os.agent_instance rename constraint instance_pkey to agent_instance_pkey;
alter table os.agent_instance rename constraint instance_id_tenant_id_key to agent_instance_id_tenant_id_key;
alter table os.agent_instance rename constraint instance_tenant_id_fkey to agent_instance_tenant_id_fkey;
alter table os.agent_instance rename constraint instance_agent_id_tenant_id_fkey to agent_instance_agent_id_tenant_id_fkey;
alter table os.agent_instance rename constraint instance_agent_id_agent_version_fkey to agent_instance_agent_id_agent_version_fkey;
alter table os.agent_instance rename constraint instance_memory_store_id_tenant_id_fkey to agent_instance_memory_store_id_tenant_id_fkey;
alter table os.agent_instance rename constraint instance_environment to agent_instance_environment;
alter table os.agent_instance rename constraint instance_agent_version_check to agent_instance_agent_version_check;
alter table os.agent_instance rename constraint instance_budget_usd_check to agent_instance_budget_usd_check;
alter table os.agent_instance rename constraint instance_hook_target_check to agent_instance_hook_target_check;
alter table os.agent_instance rename constraint instance_status_check to agent_instance_status_check;
alter index os.instance_environment_id rename to agent_instance_environment_id;
alter policy instance_deny_all on os.agent_instance rename to agent_instance_deny_all;

alter table os.session rename column instance_id to agent_instance_id;
alter table os.session rename constraint session_instance_id_tenant_id_fkey to session_agent_instance_id_tenant_id_fkey;
alter index os.session_thread_instance rename to session_thread_agent_instance;

alter table os.team rename column lead_instance_id to lead_agent_instance_id;
alter table os.team rename constraint team_id_lead_instance_id_fkey to team_id_lead_agent_instance_id_fkey;

alter table os.team_member rename column instance_id to agent_instance_id;
alter table os.team_member rename constraint team_member_instance_id_tenant_id_fkey to team_member_agent_instance_id_tenant_id_fkey;
alter table os.team_member rename constraint team_member_team_id_instance_id_key to team_member_team_id_agent_instance_id_key;
alter index os.team_member_instance rename to team_member_agent_instance;

alter table os.project rename column coordinator_instance_id to coordinator_agent_instance_id;
alter table os.project rename constraint project_coordinator_instance_id_tenant_id_fkey to project_coordinator_agent_instance_id_tenant_id_fkey;

alter table os.project_invitee rename column instance_id to agent_instance_id;
alter table os.project_invitee rename constraint project_invitee_instance_id_tenant_id_fkey to project_invitee_agent_instance_id_tenant_id_fkey;
alter table os.project_invitee rename constraint project_invitee_project_id_instance_id_key to project_invitee_project_id_agent_instance_id_key;

alter table os.project_trigger rename column instance_id to agent_instance_id;
alter table os.project_trigger rename constraint project_trigger_project_id_instance_id_fkey to project_trigger_project_id_agent_instance_id_fkey;

alter table os.channel_message rename column author_instance_id to author_agent_instance_id;
alter table os.channel_message rename constraint channel_message_author_instance_id_tenant_id_fkey to channel_message_author_agent_instance_id_tenant_id_fkey;

alter table os.thread_closure rename column by_instance_id to by_agent_instance_id;
alter table os.thread_closure rename constraint thread_closure_by_instance_id_tenant_id_fkey to thread_closure_by_agent_instance_id_tenant_id_fkey;

alter table os.drive_space rename column instance_id to agent_instance_id;
alter table os.drive_space rename constraint drive_space_instance_fkey to drive_space_agent_instance_fkey;

alter table os.memory_capture rename column instance_id to agent_instance_id;
alter table os.memory_capture rename constraint memory_capture_instance_id_tenant_id_fkey to memory_capture_agent_instance_id_tenant_id_fkey;

alter table os.plan_item rename column owner_instance_id to owner_agent_instance_id;
alter table os.plan_item rename column updated_by_instance_id to updated_by_agent_instance_id;
alter table os.plan_item rename constraint plan_item_owner_instance_id_tenant_id_fkey to plan_item_owner_agent_instance_id_tenant_id_fkey;

alter table os.session_wake rename column instance_id to agent_instance_id;
alter table os.session_wake rename constraint session_wake_instance_id_tenant_id_fkey to session_wake_agent_instance_id_tenant_id_fkey;

alter table os.attachment rename column instance_id to agent_instance_id;
alter table os.attachment rename constraint attachment_instance_id_tenant_id_fkey to attachment_agent_instance_id_tenant_id_fkey;

alter table os.org_skill_version rename column author_instance_id to author_agent_instance_id;

alter table os.system_turn rename column instance_id to agent_instance_id;
alter table os.system_turn rename constraint system_turn_instance_id_check to system_turn_agent_instance_id_check;
