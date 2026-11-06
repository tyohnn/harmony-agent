-- 7d-3 개발자에게 대화 공유. 조직이 켜면 스토어의 앱을 만든 개발자가 콘솔에서 이 조직의 대화를 가명으로, 앱의 conversation.read 범위 안에서 본다.
-- 기본은 꺼짐이다. 지난 동의도 꺼짐으로 남는다.

alter table os.app_grant add column share_conversations boolean not null default false;
