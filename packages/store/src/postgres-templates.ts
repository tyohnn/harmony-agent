import { templateOutcome, type TeamTemplate, type Template, type TemplateRecord, type TemplateVersion } from "@os-playground/collab";
import { type Store } from "@os-playground/ledger";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 팀 템플릿(`collab.template` · `collab.template_version`)과 팀이 도는 템플릿(`collab.team_template`, 11단계).
 *
 * ⚠ 템플릿의 이름과 내용은 버전에 있다. 정의(`agents.agent` · `agents.agent_version`)와 같은 모양이고, 고침은 한 트랜잭션에서 지금 행을
 *    `for update` 로 잡는다.
 * ⚠ 팀이 도는 템플릿의 승인자와 팀원의 배포는 jsonb 다. 그 테넌트의 사람 · 배포인지는 적을 때 이 질의가 지킨다. 값은 글로 견주어,
 *    uuid 가 아닌 번호가 와도 형 변환 오류로 던지지 않고 그냥 받지 않는다.
 */
interface TemplateRow
{
    id: string;
    tenant_id: string;
    version: number;
    created_at: Date;
    updated_at: Date;
    content: Template;
}

interface VersionRow
{
    template_id: string;
    version: number;
    content: Template;
    created_at: Date;
}

interface TeamTemplateRow
{
    team_id: string;
    tenant_id: string;
    source_tenant_id: string;
    source_template_id: string;
    source_version: number;
    variable_values: TeamTemplate["values"];
    approvers: TeamTemplate["approvers"];
    members: TeamTemplate["members"];
    content: Template;
    injected_at: Date;
}

const TEMPLATE_COLUMNS = "t.id, t.tenant_id, t.version, t.created_at, t.updated_at, v.content";

const TEMPLATE_FROM = "from collab.template t join collab.template_version v on v.template_id = t.id and v.version = t.version";

const toTemplate = (row: TemplateRow): TemplateRecord => ({ id: row.id, tenantId: row.tenant_id, version: row.version, content: row.content, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) });

const toVersion = (row: VersionRow): TemplateVersion => ({ templateId: row.template_id, version: row.version, content: row.content, createdAt: iso(row.created_at) });

const toTeamTemplate = (row: TeamTemplateRow): TeamTemplate => ({
    teamId: row.team_id,
    tenantId: row.tenant_id,
    source: { tenantId: row.source_tenant_id, templateId: row.source_template_id, version: row.source_version },
    values: row.variable_values,
    approvers: row.approvers,
    members: row.members,
    content: row.content,
    injectedAt: iso(row.injected_at),
});

export type TemplateLedger = Pick<Store, "createTemplate" | "updateTemplate" | "getTemplate" | "getTemplateVersion" | "listTemplates" | "listTemplateVersions" | "setTeamTemplate" | "getTeamTemplate">;

export const postgresTemplates = ({ rows, transaction }: Database): TemplateLedger => ({
    createTemplate: async (tenantId, template) => transaction(async (client) =>
    {
        await client.query("insert into collab.template (id, tenant_id, version, created_at, updated_at) values ($1, $2, 1, $3, $3)", [template.id, tenantId, template.now]);
        await client.query("insert into collab.template_version (template_id, tenant_id, version, content, created_at) values ($1, $2, 1, $3, $4)", [template.id, tenantId, JSON.stringify(template.content), template.now]);

        return { id: template.id, tenantId, version: 1, content: template.content, createdAt: template.now, updatedAt: template.now };
    }),
    updateTemplate: async (tenantId, id, content, now, expectedVersion) => transaction(async (client) =>
    {
        const current = (await client.query<TemplateRow>(`select ${TEMPLATE_COLUMNS} ${TEMPLATE_FROM} where t.tenant_id = $1 and t.id = $2 for update of t`, [tenantId, id])).rows[0];

        if (current === undefined)
        {
            return undefined;
        }

        const outcome = templateOutcome({ templateId: id, version: current.version, content: current.content, createdAt: iso(current.created_at) }, content, expectedVersion);

        if (outcome.kind === "conflict")
        {
            return "conflict" as const;
        }

        if (outcome.kind === "unchanged")
        {
            return toTemplate(current);
        }

        await client.query("insert into collab.template_version (template_id, tenant_id, version, content, created_at) values ($1, $2, $3, $4, $5)", [id, tenantId, outcome.version, JSON.stringify(content), now]);
        await client.query("update collab.template set version = $3, updated_at = $4 where tenant_id = $1 and id = $2", [tenantId, id, outcome.version, now]);

        return { ...toTemplate(current), version: outcome.version, content, updatedAt: now };
    }),
    getTemplate: async (tenantId, id) =>
    {
        const [row] = await rows<TemplateRow>(`select ${TEMPLATE_COLUMNS} ${TEMPLATE_FROM} where t.tenant_id = $1 and t.id = $2`, [tenantId, id]);

        return row === undefined ? undefined : toTemplate(row);
    },
    getTemplateVersion: async (tenantId, id, version) =>
    {
        const [row] = await rows<VersionRow>("select template_id, version, content, created_at from collab.template_version where tenant_id = $1 and template_id = $2 and version = $3", [tenantId, id, version]);

        return row === undefined ? undefined : toVersion(row);
    },
    listTemplates: async (tenantId) => (await rows<TemplateRow>(`select ${TEMPLATE_COLUMNS} ${TEMPLATE_FROM} where t.tenant_id = $1 order by t.created_at, t.id`, [tenantId])).map(toTemplate),
    listTemplateVersions: async (tenantId, id) =>
        (await rows<VersionRow>("select template_id, version, content, created_at from collab.template_version where tenant_id = $1 and template_id = $2 order by version", [tenantId, id])).map(toVersion),

    setTeamTemplate: async (tenantId, link) =>
    {
        const [row] = await rows<TeamTemplateRow>(
            `insert into collab.team_template (team_id, tenant_id, source_tenant_id, source_template_id, source_version, variable_values, approvers, members, content, injected_at)
             select $2, $1, $3, $4, $5, $6, $7, $8, $9, $10
             where exists (select 1 from collab.team where tenant_id = $1 and id = $2)
               and not exists (
                   select 1 from jsonb_array_elements($7::jsonb) approver
                   where not exists (select 1 from org.member m where m.tenant_id = $1 and m.removed_at is null and m.user_id::text = approver ->> 'userId'))
               and not exists (
                   select 1 from jsonb_array_elements($8::jsonb) member
                   where not exists (select 1 from agents.instance i where i.tenant_id = $1 and i.id::text = member ->> 'instanceId' and i.agent_id::text = member ->> 'agentId'))
             on conflict (team_id) do update set
                 source_tenant_id = excluded.source_tenant_id, source_template_id = excluded.source_template_id, source_version = excluded.source_version,
                 variable_values = excluded.variable_values, approvers = excluded.approvers, members = excluded.members, content = excluded.content, injected_at = excluded.injected_at
             where collab.team_template.tenant_id = $1
             returning *`,
            [
                tenantId,
                link.teamId,
                link.source.tenantId,
                link.source.templateId,
                link.source.version,
                JSON.stringify(link.values),
                JSON.stringify(link.approvers),
                JSON.stringify(link.members),
                JSON.stringify(link.content),
                link.injectedAt,
            ],
        );

        return row === undefined ? undefined : toTeamTemplate(row);
    },
    getTeamTemplate: async (tenantId, teamId) =>
    {
        const [row] = await rows<TeamTemplateRow>("select * from collab.team_template where tenant_id = $1 and team_id = $2", [tenantId, teamId]);

        return row === undefined ? undefined : toTeamTemplate(row);
    },
});
