import { DRIVE_DOWNLOAD_KEEP_MS, type DriveDownload, type DriveDownloadStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 드라이브 다운로드하기 주소(`os.drive_download`, `20261106006000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 저장과 목록은 tenant_id 로 좁힌다. 찾는 읽기만 조직을 가리지 않는다. 토큰의 해시가 기본 키이고, 조직은 그 줄이 말해 준다.
 * ⚠ 받은 때는 끝나지 않은 줄의 첫 한 번만 적는다(`received_at is null`). 이미 받은 줄은 다시 쓰지 않는다.
 */
interface DownloadRow
{
    tenant_id: string;
    token_hash: string;
    app_id: string;
    space_id: string;
    path: string;
    version: number;
    expires_at: Date;
    created_at: Date;
    received_at: Date | null;
}

const toDownload = (row: DownloadRow): DriveDownload => ({
    tenantId: row.tenant_id,
    tokenHash: row.token_hash,
    appId: row.app_id,
    spaceId: row.space_id,
    path: row.path,
    version: row.version,
    expiresAt: iso(row.expires_at),
    createdAt: iso(row.created_at),
    ...(row.received_at === null ? {} : { receivedAt: iso(row.received_at) }),
});

export const postgresDriveDownloads = ({ rows }: Database): DriveDownloadStore => ({
    saveDriveDownload: async (tenantId, download) =>
    {
        await rows("delete from os.drive_download where expires_at < $1::timestamptz - make_interval(secs => $2)", [download.now, DRIVE_DOWNLOAD_KEEP_MS / 1000]);
        const saved = await rows<{ token_hash: string }>(
            `insert into os.drive_download (token_hash, tenant_id, app_id, space_id, path, version, expires_at, created_at)
             values ($1, $2, $3, $4, $5, $6, $7, $8)
             on conflict (token_hash) do nothing
             returning token_hash`,
            [download.tokenHash, tenantId, download.appId, download.spaceId, download.path, download.version, download.expiresAt, download.now],
        );

        return saved.length > 0;
    },
    findDriveDownload: async (tokenHash) =>
    {
        const [row] = await rows<DownloadRow>("select * from os.drive_download where token_hash = $1", [tokenHash]);

        return row === undefined ? undefined : toDownload(row);
    },
    markDriveDownloadReceived: async (tokenHash, now) =>
    {
        await rows("update os.drive_download set received_at = $2 where token_hash = $1 and received_at is null and expires_at > $2", [tokenHash, now]);
    },
    listDriveDownloads: async (tenantId, appId) =>
        (await rows<DownloadRow>("select * from os.drive_download where tenant_id = $1 and app_id = $2 order by created_at", [tenantId, appId])).map(toDownload),
});
