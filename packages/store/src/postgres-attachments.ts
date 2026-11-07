import { Option, Schema } from "effect";

import type { AttachItem, Attachment, AttachmentStore, AttachTarget, OrgSkill, ReviewStatus, SkillFile, SkillReview, SkillVersion, VersionStatus } from "@os-playground/agents";

import { actorValues, iso, toActor, type ActorColumns, type Database } from "./postgres-db";

/**
 * Postgres 장부의 붙이기와 독립 스킬(`os.attachment` · `os.org_skill` · `os.org_skill_version`, `20261106007000`, 판의 파일 `os.org_skill_file`, `20261107002000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 장부에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 외래 키가 던지기 전에 조건으로 먼저 걸러 `undefined` 로 답한다(자리 · 붙일 것 · 붙인 사람이 이 조직에 있는지). 번호가 uuid 꼴이 아니면 Postgres 가 던지므로 묻기 전에 걸러 없는 것으로 답한다.
 * ⚠ 열쇠(`target_key` · `item_key`)는 생성 칸이다. 목록의 차례는 메모리 장부의 열쇠(`attachmentKey`)와 같게 `target_key || '/' || item_key` 의 바이트 차례다.
 * ⚠ 새 판의 번호는 스킬 행을 `for update` 로 잡고 센다. 두 사람이 겹쳐 올려도 번호가 겹치지 않는다.
 */
interface AttachmentRow
{
    tenant_id: string;
    team_id: string | null;
    project_id: string | null;
    instance_id: string | null;
    app_id: string | null;
    skill_id: string | null;
    attached_by: string | null;
    attached_at: Date;
}

interface SkillRow
{
    id: string;
    tenant_id: string;
    name: string;
    created_by: string;
    created_at: Date;
    archived: boolean;
}

interface VersionRow
{
    skill_id: string;
    version: number;
    content: string;
    description: string;
    status: VersionStatus;
    author_user_id: string | null;
    author_instance_id: string | null;
    authored_at: Date;
    decided_by: string | null;
    decided_at: Date | null;
    review_status: ReviewStatus | null;
    review_summary: string | null;
    review_findings: unknown;
    reviewer: string | null;
    reviewed_at: Date | null;
}

const Findings = Schema.Array(Schema.Struct({
    path: Schema.optionalKey(Schema.String),
    severity: Schema.Literals(["high", "medium", "low"]),
    reason: Schema.String,
}));

/** 점검의 칸. 모두 찬 줄만 점검으로 읽는다(마이그레이션의 제약이 모두 차거나 모두 비게 지킨다) */
const reviewOf = (row: VersionRow): SkillReview | undefined =>
{
    if (row.review_status === null || row.review_summary === null || row.reviewer === null || row.reviewed_at === null)
    {
        return undefined;
    }

    return {
        status: row.review_status,
        summary: row.review_summary,
        findings: Option.getOrElse(Schema.decodeUnknownOption(Findings)(row.review_findings), () => []),
        reviewer: row.reviewer,
        reviewedAt: iso(row.reviewed_at),
    };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const targetOf = (row: AttachmentRow): AttachTarget =>
    row.team_id !== null ? { kind: "team", teamId: row.team_id } : row.project_id !== null ? { kind: "project", projectId: row.project_id } : { kind: "agent", instanceId: row.instance_id ?? "" };

const itemOf = (row: AttachmentRow): AttachItem => (row.app_id !== null ? { kind: "app", appId: row.app_id } : { kind: "skill", skillId: row.skill_id ?? "" });

const toAttachment = (row: AttachmentRow): Attachment => ({
    tenantId: row.tenant_id,
    target: targetOf(row),
    item: itemOf(row),
    ...(row.attached_by === null ? {} : { attachedBy: row.attached_by }),
    attachedAt: iso(row.attached_at),
});

const toSkill = (row: SkillRow): OrgSkill => ({ id: row.id, tenantId: row.tenant_id, name: row.name, createdBy: row.created_by, createdAt: iso(row.created_at), archived: row.archived });

interface FileRow
{
    version: number;
    path: string;
    size: number;
    sha256: string;
    media_type: string;
}

const toFile = (row: FileRow): SkillFile => ({ path: row.path, size: row.size, sha256: row.sha256, mediaType: row.media_type });

const toVersion = (row: VersionRow, files: ReadonlyArray<FileRow> = []): SkillVersion =>
{
    const review = reviewOf(row);

    return {
        skillId: row.skill_id,
        version: row.version,
        content: row.content,
        files: files.filter((file) => file.version === row.version).map(toFile),
        description: row.description,
        status: row.status,
        authoredBy: toActor({ user_id: row.author_user_id, instance_id: row.author_instance_id } satisfies ActorColumns),
        authoredAt: iso(row.authored_at),
        ...(row.decided_by === null ? {} : { decidedBy: row.decided_by }),
        ...(row.decided_at === null ? {} : { decidedAt: iso(row.decided_at) }),
        ...(review === undefined ? {} : { review }),
    };
};

/** 자리와 붙인 것을 칸 여섯 개의 값(`team_id` · `project_id` · `instance_id` · `app_id` · `skill_id`)으로 푼다. uuid 꼴이 아니면 `undefined` 다 */
const columnsOf = (target: AttachTarget, item: AttachItem): readonly [string | null, string | null, string | null, string | null, string | null] | undefined =>
{
    const targetId = target.kind === "team" ? target.teamId : target.kind === "project" ? target.projectId : target.instanceId;

    if (!UUID.test(targetId) || (item.kind === "skill" && !UUID.test(item.skillId)))
    {
        return undefined;
    }

    return [
        target.kind === "team" ? targetId : null,
        target.kind === "project" ? targetId : null,
        target.kind === "agent" ? targetId : null,
        item.kind === "app" ? item.appId : null,
        item.kind === "skill" ? item.skillId : null,
    ];
};

const MEMBER = (tenant: string, user: string): string => `exists (select 1 from os.member where tenant_id = ${tenant} and user_id = ${user} and removed_at is null)`;

export const postgresAttachments = ({ rows, transaction }: Database): AttachmentStore =>
{
    /** 판의 파일들. 판을 주지 않으면 그 스킬의 모든 판의 것이고, 경로의 바이트 차례다 */
    const filesOf = (tenantId: string, skillId: string, version?: number): Promise<ReadonlyArray<FileRow>> =>
        rows<FileRow>(
            "select version, path, size, sha256, media_type from os.org_skill_file where tenant_id = $1 and skill_id = $2 and ($3::integer is null or version = $3) order by version, path collate \"C\"",
            [tenantId, skillId, version ?? null],
        );

    return {
    attach: async (tenantId, attachment) =>
    {
        const columns = columnsOf(attachment.target, attachment.item);

        if (columns === undefined || (attachment.attachedBy !== undefined && !UUID.test(attachment.attachedBy)))
        {
            return undefined;
        }

        const [team, project, instance, app, skill] = columns;
        const values = [tenantId, team, project, instance, app, skill, attachment.attachedBy ?? null, attachment.attachedAt];
        const inserted = await rows<AttachmentRow>(
            `insert into os.attachment (tenant_id, team_id, project_id, instance_id, app_id, skill_id, attached_by, attached_at)
             select $1, $2::uuid, $3::uuid, $4::uuid, $5::text, $6::uuid, $7::uuid, $8
             where ($2::uuid is null or exists (select 1 from os.team where tenant_id = $1 and id = $2::uuid))
               and ($3::uuid is null or exists (select 1 from os.project where tenant_id = $1 and id = $3::uuid))
               and ($4::uuid is null or exists (select 1 from os.instance where tenant_id = $1 and id = $4::uuid))
               and ($5::text is null or exists (select 1 from os.app_installation where tenant_id = $1 and app_id = $5::text))
               and ($6::uuid is null or exists (select 1 from os.org_skill where tenant_id = $1 and id = $6::uuid and not archived))
               and ($7::uuid is null or ${MEMBER("$1", "$7::uuid")})
             on conflict (tenant_id, target_key, item_key) do nothing
             returning *`,
            values,
        );

        if (inserted[0] !== undefined)
        {
            return toAttachment(inserted[0]);
        }

        // ⚠ 넣지 않았다면 이미 붙어 있거나(처음 붙인 줄을 돌려준다), 참조가 맞지 않은 것이다
        const [existing] = await rows<AttachmentRow>(
            `select * from os.attachment
             where tenant_id = $1 and team_id is not distinct from $2::uuid and project_id is not distinct from $3::uuid and instance_id is not distinct from $4::uuid
               and app_id is not distinct from $5::text and skill_id is not distinct from $6::uuid`,
            values.slice(0, 6),
        );

        return existing === undefined ? undefined : toAttachment(existing);
    },
    detach: async (tenantId, target, item) =>
    {
        const columns = columnsOf(target, item);

        if (columns === undefined)
        {
            return false;
        }

        return (await rows<{ tenant_id: string }>(
            `delete from os.attachment
             where tenant_id = $1 and team_id is not distinct from $2::uuid and project_id is not distinct from $3::uuid and instance_id is not distinct from $4::uuid
               and app_id is not distinct from $5::text and skill_id is not distinct from $6::uuid
             returning tenant_id`,
            [tenantId, ...columns],
        )).length > 0;
    },
    listAttachments: async (tenantId, filter) =>
    {
        const target = filter?.target;
        const item = filter?.item;
        const targetId = target === undefined ? undefined : target.kind === "team" ? target.teamId : target.kind === "project" ? target.projectId : target.instanceId;

        if ((targetId !== undefined && !UUID.test(targetId)) || (item?.kind === "skill" && !UUID.test(item.skillId)))
        {
            return [];
        }

        const found = await rows<AttachmentRow>(
            `select * from os.attachment
             where tenant_id = $1
               and ($2::text is null or ($2::text = 'team' and team_id = $3::uuid) or ($2::text = 'project' and project_id = $3::uuid) or ($2::text = 'agent' and instance_id = $3::uuid))
               and ($4::text is null or ($4::text = 'app' and app_id = $5::text) or ($4::text = 'skill' and skill_id = $6::uuid))
             order by attached_at, (target_key || '/' || item_key) collate "C"`,
            [tenantId, target?.kind ?? null, targetId ?? null, item?.kind ?? null, item?.kind === "app" ? item.appId : null, item?.kind === "skill" ? item.skillId : null],
        );

        return found.map(toAttachment);
    },

    createSkill: async (tenantId, skill) =>
    {
        if (!UUID.test(skill.createdBy) || !UUID.test(skill.id))
        {
            return undefined;
        }

        const [member] = await rows<{ user_id: string }>(`select user_id from os.member where tenant_id = $1 and user_id = $2 and removed_at is null`, [tenantId, skill.createdBy]);

        if (member === undefined)
        {
            return undefined;
        }

        const [row] = await rows<SkillRow>(
            `insert into os.org_skill (id, tenant_id, name, created_by, created_at) values ($1, $2, $3, $4, $5)
             on conflict (tenant_id, name) do nothing returning *`,
            [skill.id, tenantId, skill.name, skill.createdBy, skill.createdAt],
        );

        return row === undefined ? "name-taken" : toSkill(row);
    },
    getSkill: async (tenantId, id) =>
    {
        if (!UUID.test(id))
        {
            return undefined;
        }

        const [row] = await rows<SkillRow>("select * from os.org_skill where tenant_id = $1 and id = $2", [tenantId, id]);

        return row === undefined ? undefined : toSkill(row);
    },
    listSkills: async (tenantId, filter) =>
        (await rows<SkillRow>(`select * from os.org_skill where tenant_id = $1 and ($2::boolean or not archived) order by created_at, id`, [tenantId, filter?.archived === true])).map(toSkill),
    archiveSkill: async (tenantId, id) =>
    {
        if (!UUID.test(id))
        {
            return undefined;
        }

        return transaction(async (client) =>
        {
            const { rows: found } = await client.query<SkillRow>("update os.org_skill set archived = true where tenant_id = $1 and id = $2 returning *", [tenantId, id]);

            if (found[0] === undefined)
            {
                return undefined;
            }

            // ⚠ 보관은 행을 지우지 않아 외래 키가 붙인 줄을 지우지 않는다. 연산이 함께 지운다
            await client.query("delete from os.attachment where tenant_id = $1 and skill_id = $2", [tenantId, id]);

            return toSkill(found[0]);
        });
    },
    addSkillVersion: async (tenantId, skillId, draft) =>
    {
        if (!UUID.test(skillId))
        {
            return undefined;
        }

        const [userId, instanceId] = actorValues(draft.authoredBy);

        if ((userId !== null && !UUID.test(userId)) || (instanceId !== null && !UUID.test(instanceId)))
        {
            return undefined;
        }

        return transaction(async (client) =>
        {
            const { rows: skills } = await client.query<SkillRow>("select * from os.org_skill where tenant_id = $1 and id = $2 for update", [tenantId, skillId]);
            const author = await client.query(
                `select 1 where ($1::uuid is not null and ${MEMBER("$3", "$1::uuid")}) or ($2::uuid is not null and exists (select 1 from os.instance where tenant_id = $3 and id = $2::uuid))`,
                [userId, instanceId, tenantId],
            );

            if (skills[0] === undefined || skills[0].archived || author.rowCount === 0)
            {
                return undefined;
            }

            const { rows: inserted } = await client.query<VersionRow>(
                `insert into os.org_skill_version (skill_id, tenant_id, version, content, description, status, author_user_id, author_instance_id, authored_at, decided_by, decided_at)
                 select $1, $2, coalesce(max(version), 0) + 1, $3, $4, $5, $6, $7, $8, $9, $10 from os.org_skill_version where skill_id = $1
                 returning *`,
                [skillId, tenantId, draft.content, draft.description, userId === null ? "proposed" : "approved", userId, instanceId, draft.now, userId, userId === null ? null : draft.now],
            );

            const version = inserted[0];

            if (version === undefined)
            {
                return undefined;
            }

            for (const file of draft.files)
            {
                await client.query(
                    "insert into os.org_skill_file (skill_id, tenant_id, version, path, size, sha256, media_type) values ($1, $2, $3, $4, $5, $6, $7)",
                    [skillId, tenantId, version.version, file.path, file.size, file.sha256, file.mediaType],
                );
            }

            const { rows: files } = await client.query<FileRow>("select version, path, size, sha256, media_type from os.org_skill_file where skill_id = $1 and version = $2 order by path collate \"C\"", [skillId, version.version]);

            return toVersion(version, files);
        });
    },
    getSkillVersion: async (tenantId, skillId, version) =>
    {
        if (!UUID.test(skillId))
        {
            return undefined;
        }

        const [row] = await rows<VersionRow>("select v.* from os.org_skill_version v where v.tenant_id = $1 and v.skill_id = $2 and v.version = $3", [tenantId, skillId, version]);

        return row === undefined ? undefined : toVersion(row, await filesOf(tenantId, skillId, version));
    },
    listSkillVersions: async (tenantId, skillId) =>
    {
        if (!UUID.test(skillId))
        {
            return [];
        }

        const [versions, files] = await Promise.all([
            rows<VersionRow>("select v.* from os.org_skill_version v where v.tenant_id = $1 and v.skill_id = $2 order by v.version", [tenantId, skillId]),
            filesOf(tenantId, skillId),
        ]);

        return versions.map((row) => toVersion(row, files));
    },
    decideSkillVersion: async (tenantId, skillId, version, decision) =>
    {
        if (!UUID.test(skillId) || !UUID.test(decision.decidedBy))
        {
            return undefined;
        }

        // ⚠ 제안일 때만 고친다. 두 사람이 겹쳐 정해도 앞선 쪽만 들어가고 뒤의 쪽은 `not-proposed` 를 받는다
        const [changed] = await rows<VersionRow>(
            `update os.org_skill_version set status = $4, decided_by = $5, decided_at = $6
             where tenant_id = $1 and skill_id = $2 and version = $3 and status = 'proposed' returning *`,
            [tenantId, skillId, version, decision.status, decision.decidedBy, decision.now],
        );

        if (changed !== undefined)
        {
            return toVersion(changed, await filesOf(tenantId, skillId, version));
        }

        const [exists] = await rows<{ version: number }>("select version from os.org_skill_version where tenant_id = $1 and skill_id = $2 and version = $3", [tenantId, skillId, version]);

        return exists === undefined ? undefined : "not-proposed";
    },
    listUnreviewedSkillVersions: async (tenantId, limit) =>
    {
        const versions = await rows<VersionRow>(
            `select v.* from os.org_skill_version v join os.org_skill s on s.id = v.skill_id and s.tenant_id = v.tenant_id
             where v.tenant_id = $1 and v.review_status is null and v.status <> 'rejected' and not s.archived
             order by v.authored_at, v.skill_id, v.version limit $2`,
            [tenantId, limit],
        );
        const files = versions.length === 0
            ? []
            : await rows<FileRow & { skill_id: string }>(
                "select skill_id, version, path, size, sha256, media_type from os.org_skill_file where tenant_id = $1 and (skill_id, version) in (select * from unnest($2::uuid[], $3::integer[])) order by path collate \"C\"",
                [tenantId, versions.map((row) => row.skill_id), versions.map((row) => row.version)],
            );

        return versions.map((row) => toVersion(row, files.filter((file) => file.skill_id === row.skill_id)));
    },
    recordSkillReview: async (tenantId, skillId, version, review, approve) =>
    {
        if (!UUID.test(skillId))
        {
            return undefined;
        }

        // ⚠ 점검하지 않은 판일 때만 적는다. 승인은 그 판이 아직 제안일 때만이고, 사람이 먼저 정했으면 상태를 그대로 둔다
        const [changed] = await rows<VersionRow>(
            `update os.org_skill_version set
                 review_status = $4, review_summary = $5, review_findings = $6::jsonb, reviewer = $7, reviewed_at = $8,
                 status = case when $9 and status = 'proposed' then 'approved' else status end,
                 decided_at = case when $9 and status = 'proposed' then $8 else decided_at end
             where tenant_id = $1 and skill_id = $2 and version = $3 and review_status is null returning *`,
            [tenantId, skillId, version, review.status, review.summary, JSON.stringify(review.findings), review.reviewer, review.reviewedAt, approve],
        );

        if (changed !== undefined)
        {
            return toVersion(changed, await filesOf(tenantId, skillId, version));
        }

        const [exists] = await rows<{ version: number }>("select version from os.org_skill_version where tenant_id = $1 and skill_id = $2 and version = $3", [tenantId, skillId, version]);

        return exists === undefined ? undefined : "reviewed";
    },
    };
};
