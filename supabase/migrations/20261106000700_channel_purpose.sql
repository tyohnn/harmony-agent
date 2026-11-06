-- 채널의 목적(2026-11-06, 사람의 결정). 채널의 캔버스(채널 공간의 캔버스.md)를 걷고, 팀 · 프로젝트에 짧은 글 하나를 둔다.
--
-- team.purpose · project.purpose    채널의 목적. 200자까지다. null 은 아직 적은 적이 없는 것이고, 빈 글('')은 사람이 비운 것이다
--
-- ⚠ 지난 팀 · 프로젝트는 null 이다. 커널이 처음 읽을 때 그 채널 공간의 캔버스.md 첫 단락을 옮기고, 캔버스가 없으면 빈 글로 적는다.
-- ⚠ 상한은 도메인(packages/agents 의 channel-purpose.ts)이 먼저 재고, 표는 같은 상한을 한 번 더 지킨다.
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다(20261104000002).

alter table os.team add column purpose text check (char_length(purpose) <= 200);

alter table os.project add column purpose text check (char_length(purpose) <= 200);
