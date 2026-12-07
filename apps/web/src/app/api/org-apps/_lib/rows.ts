import type { OrgAppRow } from "@os-playground/kernel";

/**
 * 조직 앱 한 줄의 답(2026-11-16). 목록과 앱 하나의 창구가 함께 쓴다. `skills` 는 든 스킬의 수다.
 */
export const orgAppJson = (row: OrgAppRow, skills: number) => ({
    id: row.app.id,
    name: row.app.name,
    createdBy: row.app.createdBy,
    createdAt: row.app.createdAt,
    archived: row.app.archived,
    ...(row.connectorId === undefined ? {} : { connectorId: row.connectorId }),
    connected: row.connected,
    canArchive: row.canArchive,
    canAttach: row.canAttach,
    canAddSkills: row.canAddSkills,
    added: row.added,
    skills,
});
