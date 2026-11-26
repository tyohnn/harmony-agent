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
    principal.kind === "system" || isProjectMaker(project, principal.userId);

/** 그 사람이 프로젝트를 만든 사람인가. 행위자 없이 사람 번호만 아는 자리(턴을 시작한 사람)가 쓴다 */
export const isProjectMaker = (project: Pick<Project, "createdBy">, userId: string): boolean => userId === project.createdBy;
