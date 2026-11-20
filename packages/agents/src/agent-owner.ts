import type { Agent } from "./definition";
import type { Principal } from "./identity";
import type { AgentInstance } from "./store-deployments";
import type { Project } from "./store-projects";

/**
 * 에이전트 정의와 고용한 에이전트는 사람의 것이다(2026-11-20, `docs/decisions/2026-11-20-에이전트와-고용한-에이전트는-사람의-것이다.md`).
 *
 * ⚠ **정의는 만든 사람의 것이다.** 읽기 · 고치기 · 보관 · 그 정의로 고용하기는 주인만 한다. 같은 조직의 소유자에게도 남의 정의는 없는 것과 같다(커널은 404).
 * ⚠ **고용한 에이전트는 고용한 사람의 것이다.** 보기 · 지금 실행 · 상태 · 환경 · 도구 권한 · 컴퓨터 · 메모리는 고용한 사람만 한다.
 * ⚠ 주인이 없는 것은 운영이 관리하는 정의(하모니)와 그 내부 줄뿐이다. 그 줄은 어느 사람의 것도 아니다. 하모니를 바꾸는 길은 `managed` 가 따로 막는다.
 * ⚠ 시스템(일정 · 웹훅 · 앱 이벤트 · 코디네이터의 채널 세션)은 그 고용한 에이전트의 턴 자체라 막지 않는다. 사람의 창구만 이 판정으로 막는다.
 *    다만 사람 없이 정의를 만들거나 고용하지는 않는다(커널의 `createAgent` 는 던지고 `hire` 는 `undefined`). 주인 없는 줄이 하모니 밖에 서지 않게 한다.
 * ⚠ 번호가 빈 사람과 주인이 빈 글인 줄은 서로 맞아떨어지지 않는다(`ownsEnvironment` 와 같은 까닭).
 */
const owns = (principal: Principal, owner: string | undefined): boolean =>
    principal.kind === "system" || (principal.userId !== "" && owner !== undefined && owner === principal.userId);

/** 그 정의를 읽고 고치고 보관하고 그 정의로 고용할 수 있는가. 만든 사람만이다 */
export const canUseAgent = (principal: Principal, agent: Pick<Agent, "createdBy">): boolean => owns(principal, agent.createdBy);

/** 그 고용한 에이전트를 보고 움직일 수 있는가. 고용한 사람만이다 */
export const ownsInstance = (principal: Principal, instance: Pick<AgentInstance, "hiredBy">): boolean => owns(principal, instance.hiredBy);

/**
 * 그 고용한 에이전트를 프로젝트에 더할 수 있는가. 프로젝트를 만든 사람이 고용한 에이전트만이다.
 *
 * ⚠ 프로젝트의 턴은 만든 사람의 앱과 연결로 돈다(`runnerOf`). 그 프로젝트의 고용한 에이전트도 늘 만든 사람의 것이라, 한 고용한 에이전트의 턴이
 *    프로젝트마다 다른 사람의 것으로 도는 일이 없다(2026-11-18 의 `coordinatesOthersProject` 를 이 규칙이 대신한다).
 * ⚠ 코디네이터는 하모니라 이 판정을 지나지 않는다.
 */
export const canJoinProject = (project: Pick<Project, "createdBy">, instance: Pick<AgentInstance, "hiredBy">): boolean =>
    project.createdBy !== "" && instance.hiredBy === project.createdBy;

/** 명부에 실을 고용한 사람(`Roster` 의 `hirers`). 고용한 사람이 없는 줄(하모니)은 싣지 않는다 */
export const hirersOf = (instances: ReadonlyArray<Pick<AgentInstance, "id" | "hiredBy">>): Readonly<Record<string, string>> =>
    Object.fromEntries(instances.flatMap((instance) => (instance.hiredBy === undefined ? [] : [[instance.id, instance.hiredBy]])));
