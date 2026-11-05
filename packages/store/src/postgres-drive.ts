import type { DriveEntry, DriveFile, DriveSpace, FileAuthor, FileVersion, SpaceScope, Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 조직 드라이브(`os.drive_space` · `os.drive_file` · `os.drive_file_version`, 10단계).
 *
 * ⚠ 쓰기는 한 트랜잭션이고 공간 행을 `for update` 로 잡는다. 같은 공간에 동시에 쓰는 둘이 같은 판 번호를 받지 않는다.
 * ⚠ 판 번호는 그 경로에 쌓인 판의 가장 큰 번호 다음이다. 지운 것도 판 하나라서 다시 쓰면 번호가 이어진다.
 */
interface SpaceRow
{
    id: string;
    tenant_id: string;
    kind: SpaceScope["kind"];
    team_id: string | null;
    project_id: string | null;
    created_at: Date;
}

interface EntryRow
{
    space_id: string;
    path: string;
    version: number;
    size: number;
    author: FileAuthor;
    updated_at: Date;
}

interface FileRow extends EntryRow
{
    content: string;
}

interface VersionRow
{
    id: string;
    space_id: string;
    path: string;
    version: number;
    operation: FileVersion["operation"];
    content: string | null;
    author: FileAuthor;
    created_at: Date;
}

const toScope = (row: SpaceRow): SpaceScope =>
{
    switch (row.kind)
    {
        case "org":
            return { kind: "org" };
        case "team":
            return { kind: "team", teamId: row.team_id ?? "" };
        case "project":
            return { kind: "project", projectId: row.project_id ?? "" };
    }
};

const toSpace = (row: SpaceRow): DriveSpace => ({ id: row.id, tenantId: row.tenant_id, scope: toScope(row), createdAt: iso(row.created_at) });

const toEntry = (row: EntryRow): DriveEntry => ({ spaceId: row.space_id, path: row.path, version: row.version, size: row.size, author: row.author, updatedAt: iso(row.updated_at) });

const toVersion = (row: VersionRow): FileVersion => ({ id: row.id, spaceId: row.space_id, path: row.path, version: row.version, operation: row.operation, content: row.content, author: row.author, createdAt: iso(row.created_at) });

/** 범위를 질의의 칸 셋(`kind` · `team_id` · `project_id`)으로 */
const scopeValues = (scope: SpaceScope): readonly [string, string | null, string | null] =>
{
    switch (scope.kind)
    {
        case "org":
            return ["org", null, null];
        case "team":
            return ["team", scope.teamId, null];
        case "project":
            return ["project", null, scope.projectId];
    }
};

const SPACE_BY_SCOPE = "select * from os.drive_space where tenant_id = $1 and kind = $2 and team_id is not distinct from $3::uuid and project_id is not distinct from $4::uuid";

const ENTRY_COLUMNS = "space_id, path, version, octet_length(content)::integer as size, author, updated_at";

export type DriveLedger = Pick<Store, "ensureSpace" | "getSpace" | "listDriveFiles" | "readDriveFile" | "writeDriveFile" | "driveFileVersions">;

export const postgresDrive = ({ rows, transaction }: Database): DriveLedger =>
{
    const spaceOf = async (tenantId: string, scope: SpaceScope): Promise<DriveSpace | undefined> =>
    {
        const [row] = await rows<SpaceRow>(SPACE_BY_SCOPE, [tenantId, ...scopeValues(scope)]);

        return row === undefined ? undefined : toSpace(row);
    };

    return {
        ensureSpace: async (tenantId, space) =>
        {
            const [kind, teamId, projectId] = scopeValues(space.scope);

            // ⚠ 겹치는 공간은 부분 고유 색인이 막고 `do nothing` 이 조용히 넘긴다. 그 뒤에 있던 공간을 다시 읽는다
            await rows(
                `insert into os.drive_space (id, tenant_id, kind, team_id, project_id, created_at)
                 select $1, $2, $3, $4, $5, $6
                 where ($4::uuid is null or exists (select 1 from os.team where tenant_id = $2 and id = $4))
                   and ($5::uuid is null or exists (select 1 from os.project where tenant_id = $2 and id = $5))
                 on conflict do nothing`,
                [space.id, tenantId, kind, teamId, projectId, space.createdAt],
            );

            return spaceOf(tenantId, space.scope);
        },
        getSpace: spaceOf,
        listDriveFiles: async (tenantId, spaceId) =>
            (await rows<EntryRow>(`select ${ENTRY_COLUMNS} from os.drive_file where tenant_id = $1 and space_id = $2 order by path collate "C"`, [tenantId, spaceId])).map(toEntry),
        readDriveFile: async (tenantId, spaceId, path) =>
        {
            const [row] = await rows<FileRow>(`select ${ENTRY_COLUMNS}, content from os.drive_file where tenant_id = $1 and space_id = $2 and path = $3`, [tenantId, spaceId, path]);

            return row === undefined ? undefined : ({ ...toEntry(row), content: row.content } satisfies DriveFile);
        },
        writeDriveFile: async (tenantId, spaceId, change) => transaction(async (client) =>
        {
            const owned = (await client.query<{ id: string }>("select id from os.drive_space where tenant_id = $1 and id = $2 for update", [tenantId, spaceId])).rows[0];

            if (owned === undefined)
            {
                return undefined;
            }

            const before = (await client.query<{ content: string }>("select content from os.drive_file where space_id = $1 and path = $2", [spaceId, change.path])).rows[0];
            const last = (await client.query<{ version: number }>("select coalesce(max(version), 0)::integer as version from os.drive_file_version where space_id = $1 and path = $2", [spaceId, change.path])).rows[0]?.version ?? 0;

            if (change.baseVersion !== undefined && change.baseVersion !== last)
            {
                return "conflict" as const;
            }

            if ((before === undefined && change.content === null) || before?.content === change.content)
            {
                return "unchanged" as const;
            }

            const version = last + 1;
            const author = JSON.stringify(change.author);

            if (change.content === null)
            {
                await client.query("delete from os.drive_file where space_id = $1 and path = $2", [spaceId, change.path]);
            }
            else
            {
                await client.query(
                    `insert into os.drive_file (space_id, tenant_id, path, content, version, author, updated_at) values ($1, $2, $3, $4, $5, $6, $7)
                     on conflict (space_id, path) do update set content = excluded.content, version = excluded.version, author = excluded.author, updated_at = excluded.updated_at`,
                    [spaceId, tenantId, change.path, change.content, version, author, change.now],
                );
            }

            const operation: FileVersion["operation"] = change.content === null ? "deleted" : before === undefined ? "created" : "modified";
            const row = (await client.query<VersionRow>(
                "insert into os.drive_file_version (id, space_id, tenant_id, path, version, operation, content, author, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *",
                [change.id, spaceId, tenantId, change.path, version, operation, change.content, author, change.now],
            )).rows[0];

            return row === undefined ? undefined : toVersion(row);
        }),
        driveFileVersions: async (tenantId, spaceId, path) =>
            (await rows<VersionRow>("select * from os.drive_file_version where tenant_id = $1 and space_id = $2 and path = $3 order by version", [tenantId, spaceId, path])).map(toVersion),
    };
};
