-- 표를 `os` 하나에 두지 않고 도메인별 스키마 여섯으로 나눈다. 스키마는 도메인 패키지와 같은 선으로 자른다.
--
--   org       조직과 사람: tenant · member · invitation · local_account
--   agents    정의 · 환경 · 배포 · 기억: agent · agent_version · environment · instance · computer · memory_store · memory · memory_version · deployment_secret
--   collab    팀 · 프로젝트 · 채널 · 템플릿 · 드라이브 · 알림: team · team_member · team_template · template · template_version · project · project_team · project_invitee · project_message · channel_message · thread_closure · drive_space · drive_file · drive_file_version · drive_share · notification
--   sessions  세션과 배포의 실행: session · session_event · deployment_run
--   apps      조직이 설치한 앱: app_installation · app_grant · app_call · app_subscription · app_wake · app_credential
--   market    개발자의 앱 · 커넥터 · 제출 · 평가(조직을 건넌다): publisher · connector · connector_scan · app_bundle · app_version · app_listing · app_submission · app_review_event · app_eval_case · app_eval_run
--
-- 의존은 org → agents → collab → sessions 한 방향이고, apps 는 org · agents 만 보며, market 은 아무 스키마도 보지 않는다.
-- ⚠ `alter table … set schema` 는 FK · 제약 · 인덱스 · 트리거 · RLS 정책 · GRANT 와 표가 가진 시퀀스(serial · identity)를 그대로 옮긴다.
-- ⚠ 스키마의 usage 는 따라가지 않아서 새 스키마마다 service_role 에 준다. anon · authenticated 에는 주지 않는다.

create schema org;
create schema agents;
create schema collab;
create schema sessions;
create schema apps;
create schema market;

grant usage on schema org, agents, collab, sessions, apps, market to service_role;

do
$$
declare
    moved text[];
    t text;
    s text;
begin
    foreach s in array array['org', 'agents', 'collab', 'sessions', 'apps', 'market']
    loop
        moved := case s
            when 'org' then array['tenant', 'member', 'invitation', 'local_account']
            when 'agents' then array['agent', 'agent_version', 'environment', 'instance', 'computer', 'memory_store', 'memory', 'memory_version', 'deployment_secret']
            when 'collab' then array['team', 'team_member', 'team_template', 'template', 'template_version', 'project', 'project_team', 'project_invitee', 'project_message', 'channel_message', 'thread_closure', 'drive_space', 'drive_file', 'drive_file_version', 'drive_share', 'notification']
            when 'sessions' then array['session', 'session_event', 'deployment_run']
            when 'apps' then array['app_installation', 'app_grant', 'app_call', 'app_subscription', 'app_wake', 'app_credential']
            when 'market' then array['publisher', 'connector', 'connector_scan', 'app_bundle', 'app_version', 'app_listing', 'app_submission', 'app_review_event', 'app_eval_case', 'app_eval_run']
        end;
        foreach t in array moved
        loop
            execute format('alter table os.%I set schema %I', t, s);
        end loop;
    end loop;
end;
$$;

-- 트리거 함수. append_only 는 여러 스키마의 표가 함께 쓰는 받침이라 뿌리인 org 에 둔다
alter function os.append_only() set schema org;
alter function os.drive_version_move_only() set schema collab;

-- 하나라도 못 옮겼으면 여기서 멈춘다(cascade 없음)
drop schema os;
