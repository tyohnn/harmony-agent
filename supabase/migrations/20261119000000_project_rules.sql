-- 프로젝트의 규칙(2026-11-18, docs/decisions/2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md 5번).
-- 「이렇게 하라 / 하지 마라」는 행동의 약속을 프로젝트와 에이전트가 갖고, 둘 다 시스템 프롬프트의 「## 규칙」에 실린다.
-- 에이전트의 규칙은 정의(os.agent_version.config 의 rules)에 있어 표가 늘지 않는다.
--
-- project.rules    규칙 한 줄씩, 적은 차례 그대로다. null 은 아직 적은 적이 없는 것이고, 빈 배열은 사람이 비운 것이다
--
-- ⚠ 줄 수와 줄 길이의 상한은 도메인(packages/agents 의 definition-parts.ts 의 RULE_LINE_LIMITS: 30줄 · 300자)이 잰다. 표는 줄 수만 한 번 더 지킨다.
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다(20261104000002).

alter table os.project add column rules text[] check (rules is null or cardinality(rules) <= 30);
