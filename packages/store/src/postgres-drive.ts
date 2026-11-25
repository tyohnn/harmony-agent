import { mediaTypeOf, sameBody, writtenBody, type DriveBlob, type DriveBody, type HiggsBody, type DriveEntry, type DriveFile, type DriveFileMeta, type DriveSpace, type FileAuthor, type FileVersion, type SpaceScope, type Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 조직 드라이브(`os.drive_space` · `os.drive_file` · `os.drive_file_version`, 10단계).
 *
 * ⚠ 쓰기는 한 트랜잭션이고 공간 행을 `for update` 로 잡는다. 같은 공간에 동시에 쓰는 둘이 같은 버전 번호를 받지 않는다.
 * ⚠ 버전 번호는 그 경로에 쌓인 버전의 가장 큰 번호 다음이다. 삭제한 것도 버전 하나라서 다시 쓰면 번호가 이어진다.
 * ⚠ 줄은 바이트 대신 그 자리(`blob_key` · `size` · `sha256` · `media_type`)를 든다. 옮기기 전의 줄은 글(`content`)을 들고 있고, 그 글로 읽힌다
 *    (`20261105970000_drive_bytes.sql`). 같은 내용인지는 해시와 형식으로 잰다.
 * ⚠ Higgs 에 둔 공간의 줄은 Higgs 의 자리(`higgs_commit` · `higgs_hash` · `size` · `media_type`)를 든다(`20261125000000_higgs_drive.sql`). 같은 내용인지는 Higgs 의 해시와 형식으로 잰다.
 * ⚠ 공간의 색인 커서(`indexed_commit`)는 비교 후 교체 한 문장으로만 바꾼다.
 */
interface SpaceRow
{
    id: string;
    tenant_id: string;
    kind: SpaceScope["kind"];
    project_id: string | null;
    agent_instance_id: string | null;
    user_id: string | null;
    created_at: Date;
    indexed_commit: string | null;
}

/** 몸의 칸. 옮긴 줄은 자리의 넷을, 옮기기 전의 줄은 글을, Higgs 의 줄은 commit · 해시 · 크기 · 형식을, 삭제한 버전은 아무것도 들지 않는다 */
interface BodyRow
{
    content: string | null;
    blob_key: string | null;
    size: number | null;
    sha256: string | null;
    media_type: string | null;
    higgs_commit: string | null;
    higgs_hash: string | null;
}

export interface EntryRow
{
    space_id: string;
    file_id: string;
    path: string;
    version: number;
    size: number;
    media_type: string | null;
    author: FileAuthor;
    updated_at: Date;
    /** 메모리 파일의 frontmatter(`20261106002000`). null 은 아직 읽지 않은 것이다 */
    meta?: DriveFileMeta | null;
}

type FileRow = Omit<EntryRow, "size" | "media_type"> & BodyRow & { entry_size: number };

interface VersionRow extends BodyRow
{
    id: string;
    space_id: string;
    file_id: string;
    path: string;
    version: number;
    operation: FileVersion["operation"];
    author: FileAuthor;
    created_at: Date;
}

const toBody = (row: BodyRow): DriveBody | null =>
{
    if (row.blob_key !== null)
    {
        return { kind: "stored", blob: { key: row.blob_key, size: row.size ?? 0, sha256: row.sha256 ?? "", mediaType: row.media_type ?? "application/octet-stream" } };
    }

    if (row.higgs_commit !== null)
    {
        return { kind: "higgs", commit: row.higgs_commit, hash: row.higgs_hash ?? "", size: row.size ?? 0, mediaType: row.media_type ?? "application/octet-stream" };
    }

    return row.content === null ? null : { kind: "inline", text: row.content };
};

/** 자리를 질의의 칸 넷으로. 삭제할 때는 모두 비운다 */
const blobValues = (blob: DriveBlob | null): readonly [string | null, number | null, string | null, string | null] =>
    blob === null ? [null, null, null, null] : [blob.key, blob.size, blob.sha256, blob.mediaType];

/** 쓰기가 받은 자리를 질의의 칸 여섯(`blob_key` · `size` · `sha256` · `media_type` · `higgs_commit` · `higgs_hash`)으로. 삭제할 때는 모두 비운다 */
const writeValues = (blob: DriveBlob | HiggsBody | null): readonly [string | null, number | null, string | null, string | null, string | null, string | null] =>
{
    if (blob === null)
    {
        return [null, null, null, null, null, null];
    }

    return "kind" in blob ? [null, blob.size, null, blob.mediaType, blob.commit, blob.hash] : [...blobValues(blob), null, null];
};

/** 공간의 칸을 범위로. 공유의 질의(`postgres-drive-shares.ts`)도 함께 쓴다 */
export const toScope = (row: Pick<SpaceRow, "kind" | "project_id" | "agent_instance_id" | "user_id">): SpaceScope =>
{
    switch (row.kind)
    {
        case "org":
            return { kind: "org" };
        case "project":
            return { kind: "project", projectId: row.project_id ?? "" };
        case "agent":
            return { kind: "agent", instanceId: row.agent_instance_id ?? "" };
        case "dm":
            return { kind: "dm", instanceId: row.agent_instance_id ?? "", userId: row.user_id ?? "" };
    }
};

const toSpace = (row: SpaceRow): DriveSpace =>
    ({ id: row.id, tenantId: row.tenant_id, scope: toScope(row), createdAt: iso(row.created_at), ...(row.indexed_commit === null ? {} : { indexedCommit: row.indexed_commit }) });

export const toEntry = (row: EntryRow): DriveEntry =>
    ({
        spaceId: row.space_id,
        fileId: row.file_id,
        path: row.path,
        version: row.version,
        size: row.size,
        mediaType: row.media_type ?? mediaTypeOf(row.path),
        author: row.author,
        updatedAt: iso(row.updated_at),
        ...(row.meta === undefined || row.meta === null ? {} : { meta: row.meta }),
    });

const toVersion = (row: VersionRow): FileVersion =>
    ({ id: row.id, spaceId: row.space_id, fileId: row.file_id, path: row.path, version: row.version, operation: row.operation, body: toBody(row), author: row.author, createdAt: iso(row.created_at) });

/** 범위를 질의의 칸 넷(`kind` · `project_id` · `agent_instance_id` · `user_id`)으로 */
const scopeValues = (scope: SpaceScope): readonly [string, string | null, string | null, string | null] =>
{
    switch (scope.kind)
    {
        case "org":
            return ["org", null, null, null];
        case "project":
            return ["project", scope.projectId, null, null];
        case "agent":
            return ["agent", null, scope.instanceId, null];
        case "dm":
            return ["dm", null, scope.instanceId, scope.userId];
    }
};

/** uuid 꼴이 아닌 번호는 묻지 않는다. 물으면 Postgres 가 형 변환에서 던진다 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const askable = (values: ReadonlyArray<string | null>): boolean => values.slice(1).every((value) => value === null || UUID.test(value));

const SPACE_COLUMNS = "id, tenant_id, kind, project_id, agent_instance_id, user_id, created_at, indexed_commit";

const SPACE_BY_SCOPE = `select ${SPACE_COLUMNS} from os.drive_space
    where tenant_id = $1 and kind = $2 and project_id is not distinct from $3::uuid and agent_instance_id is not distinct from $4::uuid and user_id is not distinct from $5::uuid`;

const ENTRY_COLUMNS = "space_id, file_id, path, version, coalesce(size, octet_length(content))::integer as size, media_type, author, updated_at, meta";

const FILE_COLUMNS = "space_id, file_id, path, version, coalesce(size, octet_length(content))::integer as entry_size, content, blob_key, size, sha256, media_type, higgs_commit, higgs_hash, author, updated_at, meta";

export type DriveLedger = Pick<Store, "ensureSpace" | "getSpace" | "getSpaceById" | "setIndexedCommit" | "listDriveFiles" | "readDriveFile" | "writeDriveFile" | "setDriveFileMeta" | "driveFileVersions" | "moveDriveVersion" | "listInlineDriveVersions">;

export const postgresDrive = ({ rows, transaction }: Database): DriveLedger =>
{
    const spaceOf = async (tenantId: string, scope: SpaceScope): Promise<DriveSpace | undefined> =>
    {
        const values = scopeValues(scope);

        if (!askable(values))
        {
            return undefined;
        }

        const [row] = await rows<SpaceRow>(SPACE_BY_SCOPE, [tenantId, ...values]);

        return row === undefined ? undefined : toSpace(row);
    };

    return {
        ensureSpace: async (tenantId, space) =>
        {
            const values = scopeValues(space.scope);
            const [kind, projectId, instanceId, userId] = values;

            if (!askable(values))
            {
                return undefined;
            }

            // ⚠ 겹치는 공간은 부분 고유 색인이 막고 `do nothing` 이 조용히 넘긴다. 그 뒤에 있던 공간을 다시 읽는다
            await rows(
                `insert into os.drive_space (id, tenant_id, kind, project_id, agent_instance_id, user_id, created_at)
                 select $1, $2, $3, $4, $5, $6, $7
                 where ($4::uuid is null or exists (select 1 from os.project where tenant_id = $2 and id = $4))
                   and ($5::uuid is null or exists (select 1 from os.agent_instance where tenant_id = $2 and id = $5))
                   and ($6::uuid is null or exists (select 1 from os.member where tenant_id = $2 and user_id = $6 and removed_at is null))
                 on conflict do nothing`,
                [space.id, tenantId, kind, projectId, instanceId, userId, space.createdAt],
            );

            return spaceOf(tenantId, space.scope);
        },
        getSpace: spaceOf,
        getSpaceById: async (tenantId, spaceId) =>
        {
            const [row] = UUID.test(spaceId) ? await rows<SpaceRow>(`select ${SPACE_COLUMNS} from os.drive_space where tenant_id = $1 and id = $2`, [tenantId, spaceId]) : [];

            return row === undefined ? undefined : toSpace(row);
        },
        setIndexedCommit: async (tenantId, spaceId, expected, next) =>
            UUID.test(spaceId)
            && (await rows<{ id: string }>(
                "update os.drive_space set indexed_commit = $4 where tenant_id = $1 and id = $2 and indexed_commit is not distinct from $3 returning id",
                [tenantId, spaceId, expected ?? null, next],
            )).length > 0,
        listDriveFiles: async (tenantId, spaceId) =>
            (await rows<EntryRow>(`select ${ENTRY_COLUMNS} from os.drive_file where tenant_id = $1 and space_id = $2 order by path collate "C"`, [tenantId, spaceId])).map(toEntry),
        readDriveFile: async (tenantId, spaceId, path) =>
        {
            const [row] = await rows<FileRow>(`select ${FILE_COLUMNS} from os.drive_file where tenant_id = $1 and space_id = $2 and path = $3`, [tenantId, spaceId, path]);
            const body = row === undefined ? null : toBody(row);

            return row === undefined || body === null
                ? undefined
                : ({ ...toEntry({ ...row, size: row.entry_size }), body } satisfies DriveFile);
        },
        writeDriveFile: async (tenantId, spaceId, change) => transaction(async (client) =>
        {
            const owned = (await client.query<{ id: string }>("select id from os.drive_space where tenant_id = $1 and id = $2 for update", [tenantId, spaceId])).rows[0];

            if (owned === undefined)
            {
                return undefined;
            }

            const before = (await client.query<BodyRow>("select content, blob_key, size, sha256, media_type, higgs_commit, higgs_hash from os.drive_file where space_id = $1 and path = $2", [spaceId, change.path])).rows[0];
            const last = (await client.query<{ version: number; file_id: string | null }>(
                "select coalesce(max(version), 0)::integer as version, (array_agg(file_id order by version desc))[1] as file_id from os.drive_file_version where space_id = $1 and path = $2",
                [spaceId, change.path],
            )).rows[0];
            const current = last?.version ?? 0;
            const fileId = last?.file_id ?? change.fileId;

            if (change.baseVersion !== undefined && change.baseVersion !== current)
            {
                return "conflict" as const;
            }

            const beforeBody = before === undefined ? null : toBody(before);
            const same = beforeBody !== null && change.blob !== null && sameBody(beforeBody, writtenBody(change.blob));

            if ((before === undefined && change.blob === null) || same)
            {
                return "unchanged" as const;
            }

            const version = current + 1;
            const author = JSON.stringify(change.author);
            const blob = writeValues(change.blob);

            if (change.blob === null)
            {
                await client.query("delete from os.drive_file where space_id = $1 and path = $2", [spaceId, change.path]);
            }
            else
            {
                await client.query(
                    `insert into os.drive_file (space_id, tenant_id, file_id, path, content, blob_key, size, sha256, media_type, higgs_commit, higgs_hash, version, author, updated_at, meta)
                     values ($1, $2, $3, $4, null, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
                     on conflict (space_id, path) do update set content = null, blob_key = excluded.blob_key, size = excluded.size, sha256 = excluded.sha256, media_type = excluded.media_type,
                         higgs_commit = excluded.higgs_commit, higgs_hash = excluded.higgs_hash, version = excluded.version, author = excluded.author, updated_at = excluded.updated_at, meta = excluded.meta`,
                    [spaceId, tenantId, fileId, change.path, ...blob, version, author, change.now, change.meta === undefined ? null : JSON.stringify(change.meta)],
                );
            }

            const operation: FileVersion["operation"] = change.blob === null ? "deleted" : before === undefined ? "created" : "modified";
            const row = (await client.query<VersionRow>(
                `insert into os.drive_file_version (id, space_id, tenant_id, file_id, path, version, operation, content, blob_key, size, sha256, media_type, higgs_commit, higgs_hash, author, created_at)
                 values ($1, $2, $3, $4, $5, $6, $7, null, $8, $9, $10, $11, $12, $13, $14, $15) returning *`,
                [change.id, spaceId, tenantId, fileId, change.path, version, operation, ...blob, author, change.now],
            )).rows[0];

            return row === undefined ? undefined : toVersion(row);
        }),
        setDriveFileMeta: async (tenantId, spaceId, path, version, meta) =>
            (await rows<{ path: string }>(
                "update os.drive_file set meta = $5 where tenant_id = $1 and space_id = $2 and path = $3 and version = $4 returning path",
                [tenantId, spaceId, path, version, JSON.stringify(meta)],
            )).length > 0,
        driveFileVersions: async (tenantId, spaceId, path) =>
            (await rows<VersionRow>("select * from os.drive_file_version where tenant_id = $1 and space_id = $2 and path = $3 order by version", [tenantId, spaceId, path])).map(toVersion),
        moveDriveVersion: async (tenantId, spaceId, versionId, blob) => transaction(async (client) =>
        {
            // ⚠ 버전의 줄을 바꾸는 것은 트리거(os.drive_version_move_only)가 받는 「글 → 자리」 하나뿐이다. 이미 옮긴 줄은 선택하지 않는다
            const moved = (await client.query<{ path: string; version: number }>(
                `update os.drive_file_version set content = null, blob_key = $4, size = $5, sha256 = $6, media_type = $7
                 where tenant_id = $1 and space_id = $2 and id = $3 and content is not null and blob_key is null returning path, version`,
                [tenantId, spaceId, versionId, ...blobValues(blob)],
            )).rows[0];

            if (moved === undefined)
            {
                return false;
            }

            await client.query(
                `update os.drive_file set content = null, blob_key = $5, size = $6, sha256 = $7, media_type = $8
                 where tenant_id = $1 and space_id = $2 and path = $3 and version = $4 and content is not null`,
                [tenantId, spaceId, moved.path, moved.version, ...blobValues(blob)],
            );

            return true;
        }),
        listInlineDriveVersions: async (tenantId, limit) =>
            (await rows<VersionRow>(
                "select * from os.drive_file_version where tenant_id = $1 and content is not null order by created_at, id limit $2",
                [tenantId, Math.max(0, Math.floor(limit))],
            )).map((row) => ({ id: row.id, spaceId: row.space_id, fileId: row.file_id, path: row.path, version: row.version, text: row.content ?? "" })),
    };
};
