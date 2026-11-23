import type { Project } from "./store-projects";
import type { ChannelVisibility } from "./roster";

/**
 * 기본 프로젝트(2026-11-20, `docs/decisions/2026-11-20-팀을-걷고-사람마다-기본-프로젝트를-둔다.md`). 하모니와 이야기하는 자리이고,
 * 걷은 「전체」 팀 채널이 하던 일을 맡는다.
 *
 * ⚠ **사람마다 하나다.** 조직을 세우거나 조직에 들어온 사람에게 커널이 하나 세우고(`ensureDefaultProject`), 다시 들어와도 둘째가 서지 않는다.
 *    DB 가 (조직, 만든 사람)마다 하나로 지킨다(`project_default_unique`).
 * ⚠ **지우거나 보관하지 못한다.** 하모니와 이야기할 자리가 늘 남게 한다. DB 의 `project_default_guard` 가 지우기와 기본인지 바꾸기를 막는다.
 * ⚠ 이름 · 공개 범위 · 고정은 DB 의 채우기(`20261120001000_default_project.sql` 의 `os.fill_default_projects`)와 짝이다. 한쪽을 고치면 다른 쪽도 고친다.
 */
export const DEFAULT_PROJECT_NAME = "기본 프로젝트";

/** 기본 프로젝트의 공개 범위. 그 사람과 하모니가 이야기하는 자리라 비공개다 */
export const DEFAULT_PROJECT_VISIBILITY: ChannelVisibility = "private";

export const isDefaultProject = (project: Pick<Project, "isDefault">): boolean => project.isDefault === true;

/** 그 사람의 기본 프로젝트. 없으면 `undefined` 다 */
export const defaultProjectOf = <P extends Pick<Project, "isDefault" | "createdBy">>(projects: ReadonlyArray<P>, userId: string): P | undefined =>
    projects.find((project) => isDefaultProject(project) && project.createdBy === userId);

/**
 * 그 사람이 만든 프로젝트 가운데 조직에서 빼는 것을 막는 수(`memberChangeVerdict` 의 `projectsMade`). 기본 프로젝트는 세지 않는다.
 * 사람마다 늘 하나 있어서 세면 아무도 빼지 못한다.
 */
export const projectsMadeBy = (projects: ReadonlyArray<Pick<Project, "isDefault" | "createdBy">>, userId: string): number =>
    projects.filter((project) => project.createdBy === userId && !isDefaultProject(project)).length;
