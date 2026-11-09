-- 커넥터의 도전 주소(Challenge Base URL, ChatGPT 와 같다). 도메인 소유 확인의 토큰을 MCP 서버의 호스트 대신 그 상위 호스트의 origin 에 둘 수 있다.
--
-- ⚠ 값은 커널이 readChallengeBase(packages/apps/src/connector.ts)를 지난 origin 만 적는다. 비어 있으면 서버 주소의 origin 이다.
-- ⚠ verified_at 은 이제 「마지막으로 확인한 때」다. 제출할 때와 하루 한 번의 다시 스캔에서 다시 확인하고, 토큰이 사라졌으면 status 만 registered 로
--    돌리고 verified_at 은 둔다. 한 번 확인한 프로필의 커넥터를 남이 가져가지 못하게 하는 표지다.
-- ⚠ 표의 RLS 는 20261106000000 그대로 모두 거절이다.

alter table os.connector add column challenge_base text;
