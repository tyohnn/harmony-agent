-- 리뷰 초안(7c-3, ChatGPT 의 제출과 같게). 제출 전 판에 묶음(ZIP)이 비워 둔 릴리스 노트와 데모 영상을 적어 둔다.
--
-- app_review_draft    판 하나에 한 줄. 다시 적으면 바꾼다. 판을 지우면 함께 지운다
--
-- ⚠ 테스트 케이스 · 나라 · 번역은 여기 두지 않는다. 묶음이 정하고 판의 read 에 든다.
-- ⚠ 리뷰 계정은 여기 두지 않는다. 제출할 때 받아 봉인해 app_submission.sealed_account 에만 둔다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.app_review_draft
(
    version_id uuid primary key references os.app_version (id) on delete cascade,
    video_url text,
    release_notes text,
    updated_at timestamptz not null
);

alter table os.app_review_draft enable row level security;
revoke all on os.app_review_draft from anon, authenticated;
grant select, insert, update, delete on os.app_review_draft to service_role;
create policy app_review_draft_deny_all on os.app_review_draft as restrictive for all to public using (false) with check (false);
