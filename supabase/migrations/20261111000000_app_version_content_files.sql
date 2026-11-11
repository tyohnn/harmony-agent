-- 스토어 상세의 「내용」 탭에 보이는 묶음의 공개 글 파일(2026-11-11). 올릴 때의 ZIP 에서 README · LICENSE · commands/ · skills/ 아래의 글만 담는다.
--
-- ⚠ 칸을 더하기만 한다(null 이면 이 칸이 생기기 전에 올린 판이다. 그때는 skill_files 가 내용이다). 지우거나 이름을 바꾸지 않는다.
-- ⚠ 허용 목록은 packages/apps 의 publicContentFiles 와 짝이다. plugin.json · mcp.json 은 리뷰 계정이나 열쇠가 있을 수 있어 담지 않는다.
-- ⚠ 표의 RLS(모두 거절)와 권한은 그대로다. 새 표가 아니라 칸이다.
alter table os.app_version add column content_files jsonb;
