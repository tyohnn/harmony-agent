import type { DriveFileMeta, FileAuthor, FileShare,ShareAccess, SpaceScope, Store } from "@os-playground/agents";

import { toEntry, toScope } from "./postgres-drive";
import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 드라이브 파일 공유(`os.drive_share`, `20261105990000`).
 *
 * ⚠ 공유는 주인 공간의 지금 파일을 외래 키 (file_id, tenant_id, space_id)로 가리킨다. 파일을 삭제하면 공유가 함께 빠지므로 읽는 질의는 지금 파일과
 *    두 공간을 늘 함께 잇는다.
 * ⚠ 파일 하나 · 공유받는 공간 하나에 한 줄이라 다시 공유하면 유일 제약에 걸려 번호와 처음 공유한 때를 두고 권한 · 공유한 사람 · 바꾼 때만 바꾼다.
 * ⚠ 모든 질의가 `tenant_id` 로 좁힌다. 다른 테넌트의 파일 · 공간 · 사람은 쓰는 질의의 조건이 막는다.
 */
interface ShareRow
{
    id: string;
    file_id: string;
    space_id: string;
    target_space_id: string;
    access: ShareAccess;
    shared_by: string;
    created_at: Date;
    updated_at: Date;
    path: string;
    owner_kind: SpaceScope["kind"];
    owner_team_id: string | null;
    owner_project_id: string | null;
    owner_agent_instance_id: string | null;
    owner_user_id: string | null;
    target_kind: SpaceScope["kind"];
    target_team_id: string | null;
    target_project_id: string | null;
    target_agent_instance_id: string | null;
    target_user_id: string | null;
}

interface SharedRow extends ShareRow
{
    version: number;
    entry_size: number;
    media_type: string | null;
    author: FileAuthor;
    file_updated_at: Date;
    meta: DriveFileMeta | null;
}

const SHARE_COLUMNS = `s.id, s.file_id, s.space_id, s.target_space_id, s.access, s.shared_by, s.created_at, s.updated_at, f.path,
    o.kind as owner_kind, o.team_id as owner_team_id, o.project_id as owner_project_id, o.agent_instance_id as owner_agent_instance_id, o.user_id as owner_user_id,
    t.kind as target_kind, t.team_id as target_team_id, t.project_id as target_project_id, t.agent_instance_id as target_agent_instance_id, t.user_id as target_user_id`;

const ENTRY_COLUMNS = "f.version, coalesce(f.size, octet_length(f.content))::integer as entry_size, f.media_type, f.author, f.updated_at as file_updated_at, f.meta";

const JOINED = `os.drive_share s
    join os.drive_file f on f.tenant_id = s.tenant_id and f.space_id = s.space_id and f.file_id = s.file_id
    join os.drive_space o on o.tenant_id = s.tenant_id and o.id = s.space_id and o.kind <> 'team'
    join os.drive_space t on t.tenant_id = s.tenant_id and t.id = s.target_space_id and t.kind <> 'team'`;

const toShare = (row: ShareRow): FileShare => ({
    id: row.id,
    fileId: row.file_id,
    spaceId: row.space_id,
    owner: toScope({ kind: row.owner_kind, team_id: row.owner_team_id, project_id: row.owner_project_id, agent_instance_id: row.owner_agent_instance_id, user_id: row.owner_user_id }),
    path: row.path,
    targetSpaceId: row.target_space_id,
    target: toScope({ kind: row.target_kind, team_id: row.target_team_id, project_id: row.target_project_id, agent_instance_id: row.target_agent_instance_id, user_id: row.target_user_id }),
    access: row.access,
    sharedBy: row.shared_by,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

export type DriveShareLedger = Pick<Store, "shareDriveFile" | "unshareDriveFile" | "listFileShares" | "listSharedInto">;

export const postgresDriveShares = ({ rows }: Database): DriveShareLedger => ({
    shareDriveFile: async (tenantId, share) =>
    {
        const [saved] = await rows<{ id: string }>(
            `insert into os.drive_share (id, tenant_id, file_id, space_id, target_space_id, access, shared_by, created_at, updated_at)
             select $1, $2, $3, $4, $5, $6, $7, $8, $8
             where $4::uuid <> $5::uuid
               and exists (select 1 from os.drive_file where tenant_id = $2 and space_id = $4 and file_id = $3)
               and exists (select 1 from os.drive_space where tenant_id = $2 and id = $5)
               and exists (select 1 from os.member where tenant_id = $2 and user_id = $7 and removed_at is null)
             on conflict (file_id, target_space_id) do update set access = excluded.access, shared_by = excluded.shared_by, updated_at = excluded.updated_at
             returning id`,
            [share.id, tenantId, share.fileId, share.spaceId, share.targetSpaceId, share.access, share.sharedBy, share.now],
        );

        if (saved === undefined)
        {
            return undefined;
        }

        const [row] = await rows<ShareRow>(`select ${SHARE_COLUMNS} from ${JOINED} where s.tenant_id = $1 and s.id = $2`, [tenantId, saved.id]);

        return row === undefined ? undefined : toShare(row);
    },
    unshareDriveFile: async (tenantId, fileId, targetSpaceId) =>
        (await rows<{ id: string }>("delete from os.drive_share where tenant_id = $1 and file_id = $2 and target_space_id = $3 returning id", [tenantId, fileId, targetSpaceId])).length > 0,
    listFileShares: async (tenantId, fileId) =>
        (await rows<ShareRow>(`select ${SHARE_COLUMNS} from ${JOINED} where s.tenant_id = $1 and s.file_id = $2 order by s.created_at, s.id`, [tenantId, fileId])).map(toShare),
    listSharedInto: async (tenantId, targetSpaceId) =>
        (await rows<SharedRow>(
            `select ${SHARE_COLUMNS}, ${ENTRY_COLUMNS} from ${JOINED} where s.tenant_id = $1 and s.target_space_id = $2 order by f.path collate "C", s.created_at, s.id`,
            [tenantId, targetSpaceId],
        )).map((row) => ({
            share: toShare(row),
            entry: toEntry({ space_id: row.space_id, file_id: row.file_id, path: row.path, version: row.version, size: row.entry_size, media_type: row.media_type, author: row.author, updated_at: row.file_updated_at, meta: row.meta }),
        })),
});
