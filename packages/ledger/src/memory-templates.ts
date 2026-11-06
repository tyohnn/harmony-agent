import { inTenant, ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";
import { templateOutcome, type TeamTemplate, type TemplateRecord } from "@os-playground/collab";

export type TemplateLedger = Pick<Store, "createTemplate" | "updateTemplate" | "getTemplate" | "getTemplateVersion" | "listTemplates" | "listTemplateVersions" | "setTeamTemplate" | "getTeamTemplate">;

/**
 * 메모리 장부의 팀 템플릿과 그 버전, 팀이 도는 템플릿(11단계).
 *
 * ⚠ 버전은 정의처럼 쌓기만 하고 지난 버전은 고치지 않는다.
 * ⚠ 팀이 도는 템플릿의 출처는 번호만 적는다. 그 템플릿이 다른 테넌트에 있어도, 없어도 적는다. 지키는 것은 팀 · 승인자 · 배포가
 *    그 테넌트의 것인지와 배포가 적은 정의의 배포인지다.
 */
export const memoryTemplates = (state: LedgerState, save: () => void): TemplateLedger =>
{
    const templateOf = (tenantId: string, id: string): TemplateRecord | undefined => ofTenant(state.templates, tenantId, id);

    return {
        createTemplate: async (tenantId, template) =>
        {
            const record: TemplateRecord = { id: template.id, tenantId, version: 1, content: structuredClone(template.content), createdAt: template.now, updatedAt: template.now };

            state.templates[record.id] = record;
            state.templateVersions[record.id] = [{ templateId: record.id, version: 1, content: structuredClone(template.content), createdAt: template.now }];
            save();

            return structuredClone(record);
        },
        updateTemplate: async (tenantId, id, content, now, expectedVersion) =>
        {
            const found = templateOf(tenantId, id);
            const history = state.templateVersions[id] ?? [];
            const current = history.at(-1);

            if (found === undefined || current === undefined)
            {
                return undefined;
            }

            const outcome = templateOutcome(current, content, expectedVersion);

            if (outcome.kind === "conflict")
            {
                return "conflict";
            }

            if (outcome.kind === "unchanged")
            {
                return structuredClone(found);
            }

            const next: TemplateRecord = { ...found, version: outcome.version, content: structuredClone(content), updatedAt: now };

            state.templateVersions[id] = [...history, { templateId: id, version: outcome.version, content: structuredClone(content), createdAt: now }];
            state.templates[id] = next;
            save();

            return structuredClone(next);
        },
        getTemplate: async (tenantId, id) =>
        {
            const found = templateOf(tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        getTemplateVersion: async (tenantId, id, version) =>
            templateOf(tenantId, id) === undefined ? undefined : structuredClone(state.templateVersions[id]?.find((row) => row.version === version)),
        listTemplates: async (tenantId) =>
            Object.values(state.templates).filter((row) => row.tenantId === tenantId).sort((left, right) => left.createdAt.localeCompare(right.createdAt)).map((row) => structuredClone(row)),
        listTemplateVersions: async (tenantId, id) => (templateOf(tenantId, id) === undefined ? [] : structuredClone(state.templateVersions[id] ?? [])),

        setTeamTemplate: async (tenantId, link) =>
        {
            const teamHere = ofTenant(state.teams, tenantId, link.teamId) !== undefined;
            const approversHere = link.approvers.every((approver) => inTenant(state, tenantId, { type: "user", userId: approver.userId }));
            const membersHere = link.members.every((member) => ofTenant(state.instances, tenantId, member.instanceId)?.agentId === member.agentId);

            if (!teamHere || !approversHere || !membersHere)
            {
                return undefined;
            }

            const record: TeamTemplate = { ...structuredClone(link), tenantId };

            state.teamTemplates[link.teamId] = record;
            save();

            return structuredClone(record);
        },
        getTeamTemplate: async (tenantId, teamId) =>
        {
            const found = ofTenant(state.teamTemplates, tenantId, teamId);

            return found === undefined ? undefined : structuredClone(found);
        },
    };
};
