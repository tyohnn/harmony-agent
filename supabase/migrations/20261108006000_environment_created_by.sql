-- 환경을 만든 사람(2026-11-08, docs/decisions/2026-11-08-금고-대신-환경.md). 환경의 비밀은 조직의 소유자와 만든 사람만 넣고 바꾸고 지운다.
--
-- environment.created_by  만든 사람의 번호. 판정은 커널이 한다(canEditSecrets). 기본 환경과 이 칸이 생기기 전의 환경은 비어 있고,
--                         그 환경의 비밀은 소유자만 바꾼다
--
-- ⚠ 칸을 더하기만 한다. 직전 코드가 이 칸 없이 쓰는 새 줄은 비어 있으므로 배포 순서와 무관하다.
alter table os.environment
    add column created_by text;
