-- 스킬 판의 점검(2026-11-07, docs/decisions/2026-11-06-앱과-독립-스킬은-팀-프로젝트-에이전트에-붙인다.md 「판의 점검」).
-- 리뷰어 에이전트가 판을 먼저 읽고 결과를 판에 적는다. 에이전트의 제안은 점검을 지나면 승인한 판이 되고, 이때 정한 사람은 없다.
--
-- ⚠ 점검의 칸은 모두 차거나 모두 빈다. 걸린 것(review_findings)은 `[{ path?, severity, reason }]` 의 JSON 배열이다.
-- ⚠ 정한 사람이 없는 승인한 판은 점검을 지난 판뿐이다. 그 밖에는 지금처럼 정한 때와 정한 사람이 함께 찬다.

alter table os.org_skill_version
    add column review_status text check (review_status in ('passed', 'flagged', 'unreadable')),
    add column review_summary text,
    add column review_findings jsonb check (review_findings is null or jsonb_typeof(review_findings) = 'array'),
    add column reviewer text,
    add column reviewed_at timestamptz,
    add constraint org_skill_version_review_whole check (num_nulls(review_status, review_summary, review_findings, reviewer, reviewed_at) in (0, 5)),
    drop constraint org_skill_version_check2,
    add constraint org_skill_version_decided_by check (
        (decided_at is null and decided_by is null)
        or (decided_at is not null and (decided_by is not null or (status = 'approved' and review_status = 'passed')))
    );

-- 점검을 기다리는 판을 올린 때의 차례로 꺼낸다
create index org_skill_version_unreviewed on os.org_skill_version (tenant_id, authored_at) where review_status is null;
