import type { AppInstallation } from "@os-playground/apps";

import { inTenant, ofTenant, type LedgerState } from "./ledger";
import { statusOfNew, type OrgSkill, type SkillVersion } from "./skill";
import type { OrgSkillStore } from "./store-org-skills";

/**
 * 메모리 DB 의 독립 스킬(2026-11-06). 붙이기는 2026-11-11 에 걷었다.
 */
const byteOrder = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

export const memoryOrgSkills = (state: LedgerState, save: () => void): OrgSkillStore =>
{
    const skillOf = (tenantId: string, id: string): OrgSkill | undefined => ofTenant(state.orgSkills, tenantId, id);

    /** 설치 표의 키(`memory-app-installations.ts` 와 같은 꼴) */
    const installKey = (tenantId: string, appId: string): string => `${tenantId}/${appId}`;

    /** 그 조직의 조직 앱. 조직 앱이 아니면 없는 것이다 */
    const orgAppOf = (tenantId: string, appId: string): AppInstallation | undefined =>
    {
        const found = state.appInstallations[installKey(tenantId, appId)];

        return found?.source?.kind === "org" ? found : undefined;
    };

    // ⚠ 폴더를 받기 전(2026-11-07)에 적은 버전에는 `files` 가 없다. 빈 목록으로 읽는다
    const versionsOf = (skillId: string): Array<SkillVersion> => (state.skillVersions[skillId] ?? []).map((row) => ({ ...row, files: row.files ?? [] }));

    return {
        createOrgApp: async (tenantId, app) =>
        {
            if (!inTenant(state, tenantId, { type: "user", userId: app.createdBy }))
            {
                return undefined;
            }

            if (state.appInstallations[installKey(tenantId, app.id)] !== undefined)
            {
                return "id-taken";
            }

            const record: AppInstallation = {
                tenantId,
                manifest: { id: app.id, name: app.name, permissions: [] },
                source: { kind: "org", createdBy: app.createdBy },
                installedAt: app.createdAt,
                updatedAt: app.createdAt,
            };

            state.appInstallations[installKey(tenantId, app.id)] = record;
            save();

            return structuredClone(record);
        },
        archiveOrgApp: async (tenantId, appId) =>
        {
            const found = orgAppOf(tenantId, appId);

            if (found?.source?.kind !== "org")
            {
                return undefined;
            }

            if (found.source.archived !== true)
            {
                state.appInstallations[installKey(tenantId, appId)] = { ...found, source: { ...found.source, archived: true } };

                for (const skill of Object.values(state.orgSkills))
                {
                    if (skill.tenantId === tenantId && skill.appId === appId && !skill.archived)
                    {
                        state.orgSkills[skill.id] = { ...skill, archived: true };
                    }
                }

                save();
            }

            return structuredClone(state.appInstallations[installKey(tenantId, appId)]);
        },
        getOrgApp: async (tenantId, appId) =>
        {
            const found = orgAppOf(tenantId, appId);

            return found === undefined ? undefined : structuredClone(found);
        },
        listOrgApps: async (tenantId) =>
            Object.values(state.appInstallations)
                .filter((row) => row.tenantId === tenantId && row.source?.kind === "org")
                .sort((left, right) => byteOrder(left.installedAt, right.installedAt) || byteOrder(left.manifest.id, right.manifest.id))
                .map((row) => structuredClone(row)),
        attachOrgAppServer: async (tenantId, appId, server) =>
        {
            const found = orgAppOf(tenantId, appId);

            if (found?.source?.kind !== "org" || found.source.archived === true)
            {
                return undefined;
            }

            const record: AppInstallation = {
                ...found,
                manifest: { ...structuredClone(server.manifest), id: found.manifest.id, name: found.manifest.name },
                source: { kind: "org", createdBy: found.source.createdBy, connectorId: server.connectorId, ...(server.values === undefined ? {} : { values: { ...server.values } }) },
                updatedAt: server.now,
            };

            state.appInstallations[installKey(tenantId, appId)] = record;
            save();

            return structuredClone(record);
        },
        createSkill: async (tenantId, skill) =>
        {
            const app = orgAppOf(tenantId, skill.appId);

            if (!inTenant(state, tenantId, { type: "user", userId: skill.createdBy }) || app?.source?.kind !== "org" || app.source.archived === true)
            {
                return undefined;
            }

            if (Object.values(state.orgSkills).some((row) => row.tenantId === tenantId && row.name === skill.name))
            {
                return "name-taken";
            }

            const record: OrgSkill = { id: skill.id, tenantId, appId: skill.appId, name: skill.name, createdBy: skill.createdBy, createdAt: skill.createdAt, archived: false };

            state.orgSkills[record.id] = record;
            state.skillVersions[record.id] = [];
            save();

            return structuredClone(record);
        },
        getSkill: async (tenantId, id) =>
        {
            const found = skillOf(tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        listSkills: async (tenantId, filter) =>
            Object.values(state.orgSkills)
                .filter((row) => row.tenantId === tenantId && (filter?.archived === true || !row.archived))
                .sort((left, right) => byteOrder(left.createdAt, right.createdAt) || byteOrder(left.id, right.id))
                .map((row) => structuredClone(row)),
        archiveSkill: async (tenantId, id) =>
        {
            const found = skillOf(tenantId, id);

            if (found === undefined)
            {
                return undefined;
            }

            if (!found.archived)
            {
                state.orgSkills[id] = { ...found, archived: true };
                save();
            }

            return structuredClone(state.orgSkills[id]);
        },
        addSkillVersion: async (tenantId, skillId, draft) =>
        {
            const skill = skillOf(tenantId, skillId);

            if (skill === undefined || skill.archived || !inTenant(state, tenantId, draft.authoredBy))
            {
                return undefined;
            }

            const status = statusOfNew(draft.authoredBy);
            const versions = versionsOf(skillId);
            const record: SkillVersion = {
                skillId,
                version: versions.length + 1,
                content: draft.content,
                files: [...draft.files].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0)).map((file) => ({ ...file })),
                description: draft.description,
                status,
                authoredBy: structuredClone(draft.authoredBy),
                authoredAt: draft.now,
                // ⚠ 사람이 올린 버전은 올린 사람이 곧 승인한 사람이다
                ...(draft.authoredBy.type === "user" ? { decidedBy: draft.authoredBy.userId, decidedAt: draft.now } : {}),
            };

            state.skillVersions[skillId] = [...versions, record];
            save();

            return structuredClone(record);
        },
        getSkillVersion: async (tenantId, skillId, version) =>
        {
            const found = skillOf(tenantId, skillId) === undefined ? undefined : versionsOf(skillId).find((row) => row.version === version);

            return found === undefined ? undefined : structuredClone(found);
        },
        listSkillVersions: async (tenantId, skillId) => (skillOf(tenantId, skillId) === undefined ? [] : versionsOf(skillId).map((row) => structuredClone(row))),
        decideSkillVersion: async (tenantId, skillId, version, decision) =>
        {
            const found = skillOf(tenantId, skillId) === undefined ? undefined : versionsOf(skillId).find((row) => row.version === version);

            if (found === undefined)
            {
                return undefined;
            }

            if (found.status !== "proposed")
            {
                return "not-proposed";
            }

            const next: SkillVersion = { ...found, status: decision.status, decidedBy: decision.decidedBy, decidedAt: decision.now };

            state.skillVersions[skillId] = versionsOf(skillId).map((row) => (row.version === version ? next : row));
            save();

            return structuredClone(next);
        },
        listUnreviewedSkillVersions: async (tenantId, limit) =>
            Object.values(state.orgSkills)
                .filter((skill) => skill.tenantId === tenantId && !skill.archived)
                .flatMap((skill) => versionsOf(skill.id).filter((row) => row.review === undefined && row.status !== "rejected"))
                .sort((left, right) => byteOrder(left.authoredAt, right.authoredAt) || byteOrder(left.skillId, right.skillId) || left.version - right.version)
                .slice(0, limit)
                .map((row) => structuredClone(row)),
        recordSkillReview: async (tenantId, skillId, version, review, approve) =>
        {
            const found = skillOf(tenantId, skillId) === undefined ? undefined : versionsOf(skillId).find((row) => row.version === version);

            if (found === undefined)
            {
                return undefined;
            }

            if (found.review !== undefined)
            {
                return "reviewed";
            }

            const next: SkillVersion = approve && found.status === "proposed"
                ? { ...found, review, status: "approved", decidedAt: review.reviewedAt }
                : { ...found, review };

            state.skillVersions[skillId] = versionsOf(skillId).map((row) => (row.version === version ? next : row));
            save();

            return structuredClone(next);
        },
    };
};
