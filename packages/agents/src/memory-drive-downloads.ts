import { DRIVE_DOWNLOAD_KEEP_MS, type DriveDownloadStore } from "./store-drive-downloads";
import { type LedgerState } from "./ledger";

/** 메모리 DB 의 드라이브 다운로드하기 줄. 키는 토큰의 해시라 Postgres 의 기본 키와 같은 규칙이다 */
export const memoryDriveDownloads = (state: LedgerState, save: () => void): DriveDownloadStore => ({
    saveDriveDownload: async (tenantId, download) =>
    {
        // ⚠ Postgres 의 `on conflict do nothing` 과 같게, 같은 해시가 있으면 덮지 않는다
        if (state.driveDownloads[download.tokenHash] !== undefined)
        {
            return false;
        }

        const cutoff = Date.parse(download.now) - DRIVE_DOWNLOAD_KEEP_MS;

        for (const [hash, row] of Object.entries(state.driveDownloads))
        {
            if (Date.parse(row.expiresAt) < cutoff)
            {
                delete state.driveDownloads[hash];
            }
        }

        state.driveDownloads[download.tokenHash] = { tenantId, tokenHash: download.tokenHash, appId: download.appId, spaceId: download.spaceId, path: download.path, version: download.version, expiresAt: download.expiresAt, createdAt: download.now };
        save();

        return true;
    },
    findDriveDownload: async (tokenHash) =>
    {
        const found = state.driveDownloads[tokenHash];

        return found === undefined ? undefined : { ...found };
    },
    markDriveDownloadReceived: async (tokenHash, now) =>
    {
        const found = state.driveDownloads[tokenHash];

        if (found !== undefined && found.receivedAt === undefined && Date.parse(found.expiresAt) > Date.parse(now))
        {
            state.driveDownloads[tokenHash] = { ...found, receivedAt: now };
            save();
        }
    },
    listDriveDownloads: async (tenantId, appId) =>
        Object.values(state.driveDownloads)
            .filter((row) => row.tenantId === tenantId && row.appId === appId)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
            .map((row) => ({ ...row })),
});
