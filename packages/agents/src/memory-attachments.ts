import { attachmentKey, sameItem, sameTarget, type Attachment } from "./attachment";
import { inTenant, ofTenant, type LedgerState } from "./ledger";
import { statusOfNew, type OrgSkill, type SkillVersion } from "./skill";
import type { AttachmentStore } from "./store-attachments";

/**
 * 메모리 장부의 붙이기와 독립 스킬(2026-11-06). 붙인 줄의 열쇠는 `<테넌트>/<자리>/<붙인 것>` 이라 Postgres 의 유일 제약
 * `(tenant_id, 자리, 붙인 것)` 과 같은 규칙이다.
 *
 * ⚠ 자리가 이 조직의 팀 · 프로젝트 · 배포인지, 앱이 이 조직이 설치한 것인지, 스킬이 보관하지 않은 것인지를 적을 때 본다. Postgres 의 외래 키가 같은 규칙을 지킨다.
 * ⚠ 앱을 지우면 그 앱에 붙인 줄도 지운다(`memory-app-installations.ts` 가 `dropAppAttachments` 를 부른다). 스킬을 보관해도 그렇다.
 */
const byteOrder = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const keyOf = (tenantId: string, attachment: Pick<Attachment, "target" | "item">): string => `${tenantId}/${attachmentKey(attachment.target, attachment.item)}`;

/** 그 앱에 붙인 줄을 모두 지운다 */
export const dropAppAttachments = (state: LedgerState, tenantId: string, appId: string): void =>
{
    for (const [key, row] of Object.entries(state.attachments))
    {
        if (row.tenantId === tenantId && row.item.kind === "app" && row.item.appId === appId)
        {
            delete state.attachments[key];
        }
    }
};

export const memoryAttachments = (state: LedgerState, save: () => void): AttachmentStore =>
{
    const targetExists = (tenantId: string, target: Attachment["target"]): boolean =>
    {
        switch (target.kind)
        {
            case "team":
                return ofTenant(state.teams, tenantId, target.teamId) !== undefined;
            case "project":
                return ofTenant(state.projects, tenantId, target.projectId) !== undefined;
            case "agent":
                return ofTenant(state.instances, tenantId, target.instanceId) !== undefined;
        }
    };

    const itemExists = (tenantId: string, item: Attachment["item"]): boolean =>
        item.kind === "app"
            ? state.appInstallations[`${tenantId}/${item.appId}`] !== undefined
            : ofTenant(state.orgSkills, tenantId, item.skillId)?.archived === false;

    const skillOf = (tenantId: string, id: string): OrgSkill | undefined => ofTenant(state.orgSkills, tenantId, id);

    // ⚠ 폴더를 받기 전(2026-11-07)에 적은 판에는 `files` 가 없다. 빈 목록으로 읽는다
    const versionsOf = (skillId: string): Array<SkillVersion> => (state.skillVersions[skillId] ?? []).map((row) => ({ ...row, files: row.files ?? [] }));

    return {
        attach: async (tenantId, attachment) =>
        {
            if (!targetExists(tenantId, attachment.target) || !itemExists(tenantId, attachment.item))
            {
                return undefined;
            }

            if (attachment.attachedBy !== undefined && !inTenant(state, tenantId, { type: "user", userId: attachment.attachedBy }))
            {
                return undefined;
            }

            const key = keyOf(tenantId, attachment);
            const existing = state.attachments[key];

            if (existing !== undefined)
            {
                return structuredClone(existing);
            }

            const record: Attachment = {
                tenantId,
                target: structuredClone(attachment.target),
                item: structuredClone(attachment.item),
                ...(attachment.attachedBy === undefined ? {} : { attachedBy: attachment.attachedBy }),
                attachedAt: attachment.attachedAt,
            };

            state.attachments[key] = record;
            save();

            return structuredClone(record);
        },
        detach: async (tenantId, target, item) =>
        {
            const key = keyOf(tenantId, { target, item });

            if (state.attachments[key] === undefined)
            {
                return false;
            }

            delete state.attachments[key];
            save();

            return true;
        },
        listAttachments: async (tenantId, filter) =>
            Object.entries(state.attachments)
                .filter(([, row]) => row.tenantId === tenantId
                    && (filter?.target === undefined || sameTarget(row.target, filter.target))
                    && (filter?.item === undefined || sameItem(row.item, filter.item)))
                .sort(([leftKey, left], [rightKey, right]) => byteOrder(left.attachedAt, right.attachedAt) || byteOrder(leftKey, rightKey))
                .map(([, row]) => structuredClone(row)),

        createSkill: async (tenantId, skill) =>
        {
            if (!inTenant(state, tenantId, { type: "user", userId: skill.createdBy }))
            {
                return undefined;
            }

            if (Object.values(state.orgSkills).some((row) => row.tenantId === tenantId && row.name === skill.name))
            {
                return "name-taken";
            }

            const record: OrgSkill = { id: skill.id, tenantId, name: skill.name, createdBy: skill.createdBy, createdAt: skill.createdAt, archived: false };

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

                for (const [key, row] of Object.entries(state.attachments))
                {
                    if (row.tenantId === tenantId && row.item.kind === "skill" && row.item.skillId === id)
                    {
                        delete state.attachments[key];
                    }
                }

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
                // ⚠ 사람이 올린 판은 올린 사람이 곧 승인한 사람이다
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
