import type { SkillSummary } from "@os-playground/kernel";

/** 스킬 목록의 한 줄. 지금 버전의 번호와 설명, 사람이 정하기를 기다리는 제안의 수를 싣는다 */
export const skillRow = (summary: SkillSummary) => ({
    id: summary.skill.id,
    name: summary.skill.name,
    appId: summary.skill.appId,
    archived: summary.skill.archived,
    createdAt: summary.skill.createdAt,
    ...(summary.current === undefined ? {} : { current: summary.current }),
    ...(summary.description === undefined ? {} : { description: summary.description }),
    pending: summary.pending,
});
