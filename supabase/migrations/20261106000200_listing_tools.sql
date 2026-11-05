-- 7c-4(스토어의 목록이 보일 도구). 게시할 때의 스캔에서 정하고 하루 한 번 다시 스캔해 검사를 지난 새 도구만 더한다. 비어 있으면 거르지 않는다.

alter table os.app_listing add column approved_tools jsonb;
