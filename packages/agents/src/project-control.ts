import type { Principal } from "./identity";
import type { Project } from "./store-projects";

/**
 * 프로젝트를 다루는 사람(2026-11-18, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`).
 *
 * ⚠ **프로젝트는 만든 사람 하나만 다룬다.** 말 보내기 · 멘션 · 승인(도구 허용 · 앱 동의) · 댓글은 만든 사람만 하고, 다른 조직원은 소유자든 초대받은
 *    사람이든 보기만 한다. 프로젝트의 턴은 늘 만든 사람의 앱과 연결로 실행되므로(`runnerOf`) 그 턴을 시작하고 승인하는 사람도 그 사람이다.
 * ⚠ 만든 사람은 조직을 떠나지 못하므로 주인 없는 프로젝트와 넘겨주기는 없다.
 * ⚠ 시스템(일정 · 웹훅 · 앱 이벤트 · 코디네이터의 채널 세션)은 그 프로젝트의 턴 자체라 막지 않는다. 사람의 창구만 이 판정으로 막는다.
 */
export const canControlProject = (project: Pick<Project, "createdBy">, principal: Principal): boolean =>
    principal.kind === "system" || principal.userId === project.createdBy;

/**
 * 그 고용한 에이전트가 다른 사람이 만든 프로젝트를 이미 맡았는가(보안 리뷰 2026-11-18). 그렇다면 `maker` 의 프로젝트의 코디네이터로 고르지 못한다.
 *
 * ⚠ 자리 없이 실행된 고용한 에이전트의 턴(일정 · 웹훅 · 앱 이벤트 · 지금 실행)은 그 고용한 에이전트가 맡은 프로젝트를 만든 사람의 연결로 돈다(커널의 `projectOfDeployment`).
 *    남이 그 고용한 에이전트를 제 프로젝트의 코디네이터로 고르면 맡은 프로젝트가 둘이 되어 실행 주체가 바뀐다. 그래서 고용한 에이전트 하나는 한 사람이 만든 프로젝트들만 맡는다.
 * ⚠ 코디네이터를 바꾸는 그 프로젝트(`except`)는 세지 않는다.
 */
export const coordinatesOthersProject = (
    projects: ReadonlyArray<Pick<Project, "id" | "createdBy" | "coordinator">>,
    deploymentId: string,
    maker: string,
    except?: string,
): boolean =>
    projects.some((project) => project.id !== except && project.coordinator.type === "instance" && project.coordinator.instanceId === deploymentId && project.createdBy !== maker);

/**
 * 코디네이터로 고르는 배포에 적힌 환경이 프로젝트를 만든 사람의 것이 아닌가(보안 리뷰 2026-11-19). 그렇다면 고르지 못하고, 이미 맡은 배포의 환경도 그런
 * 환경으로 바꾸지 못한다.
 *
 * ⚠ 프로젝트의 턴은 만든 사람의 연결로 돌고(`runnerOf`) 배포에 적힌 환경으로 돈다. 그 환경이 남의 것이면 그 사람이 환경을 고쳐 만든 사람의 턴의 설정 ·
 *    컴퓨터를 움직이게 된다. 환경이 적히지 않은 배포(`undefined`)는 실행 주체의 기본 환경으로 돌아 고를 수 있다.
 */
export const runsOnOthersEnvironment = (environment: { readonly createdBy: string } | undefined, maker: string): boolean =>
    environment !== undefined && environment.createdBy !== maker;
