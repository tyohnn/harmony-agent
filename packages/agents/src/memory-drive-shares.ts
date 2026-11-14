import type { DriveFile } from "./drive";
import type { FileShare } from "./drive-share";
import { inTenant, ofTenant, type LedgerState, type StoredDriveShare } from "./ledger";
import type { Store } from "./store";

export type DriveShareLedger = Pick<Store, "shareDriveFile" | "unshareDriveFile" | "listFileShares" | "listSharedInto">;

/**
 * 메모리 DB 의 드라이브 파일 공유. 파일 하나 · 공유받는 공간 하나에 한 줄이다.
 *
 * ⚠ 공유는 파일의 번호(`fileId`)를 가리킨다. 경로는 읽을 때마다 주인 공간의 지금 파일에서 찾는다. 지금 파일이 없는 공유는 읽히지 않고,
 *    파일을 삭제하면 공유도 함께 삭제한다(`memory-drive.ts`).
 */
export const memoryDriveShares = (state: LedgerState, save: () => void): DriveShareLedger =>
{
    /** 그 공간의 지금 파일 가운데 그 번호를 든 것 */
    const fileOf = (spaceId: string, fileId: string): DriveFile | undefined => Object.values(state.driveFiles[spaceId] ?? {}).find((file) => file.fileId === fileId);

    const toShare = (row: StoredDriveShare): FileShare | undefined =>
    {
        const owner = ofTenant(state.spaces, row.tenantId, row.spaceId);
        const target = ofTenant(state.spaces, row.tenantId, row.targetSpaceId);
        const file = fileOf(row.spaceId, row.fileId);

        if (owner === undefined || target === undefined || file === undefined)
        {
            return undefined;
        }

        const { tenantId: _tenantId, ...rest } = row;

        return structuredClone({ ...rest, owner: owner.scope, path: file.path, target: target.scope });
    };

    const sharesOf = (tenantId: string, keep: (row: StoredDriveShare) => boolean): ReadonlyArray<FileShare> =>
        Object.values(state.driveShares)
            .filter((row) => row.tenantId === tenantId && keep(row))
            .sort((left, right) => (left.createdAt < right.createdAt ? -1 : left.createdAt > right.createdAt ? 1 : left.id < right.id ? -1 : 1))
            .flatMap((row) => toShare(row) ?? []);

    return {
        shareDriveFile: async (tenantId, share) =>
        {
            const valid = share.spaceId !== share.targetSpaceId
                && ofTenant(state.spaces, tenantId, share.spaceId) !== undefined
                && ofTenant(state.spaces, tenantId, share.targetSpaceId) !== undefined
                && fileOf(share.spaceId, share.fileId) !== undefined
                && inTenant(state, tenantId, { type: "user", userId: share.sharedBy });

            if (!valid)
            {
                return undefined;
            }

            const existing = Object.values(state.driveShares).find((row) => row.fileId === share.fileId && row.targetSpaceId === share.targetSpaceId);
            const row: StoredDriveShare = existing === undefined
                ? { id: share.id, tenantId, fileId: share.fileId, spaceId: share.spaceId, targetSpaceId: share.targetSpaceId, access: share.access, sharedBy: share.sharedBy, createdAt: share.now, updatedAt: share.now }
                : { ...existing, access: share.access, sharedBy: share.sharedBy, updatedAt: share.now };

            state.driveShares[row.id] = row;
            save();

            return toShare(row);
        },
        unshareDriveFile: async (tenantId, fileId, targetSpaceId) =>
        {
            const found = Object.values(state.driveShares).find((row) => row.tenantId === tenantId && row.fileId === fileId && row.targetSpaceId === targetSpaceId);

            if (found === undefined)
            {
                return false;
            }

            delete state.driveShares[found.id];
            save();

            return true;
        },
        listFileShares: async (tenantId, fileId) => sharesOf(tenantId, (row) => row.fileId === fileId),
        listSharedInto: async (tenantId, targetSpaceId) =>
            sharesOf(tenantId, (row) => row.targetSpaceId === targetSpaceId)
                .flatMap((share) =>
                {
                    const file = fileOf(share.spaceId, share.fileId);

                    if (file === undefined)
                    {
                        return [];
                    }

                    const { body: _body, ...entry } = file;

                    return [{ share, entry: structuredClone(entry) }];
                })
                // ⚠ 글자 값의 차례로 늘어놓는다. Postgres DB 의 `collate "C"` 와 같은 차례다
                .sort((left, right) => (left.entry.path < right.entry.path ? -1 : left.entry.path > right.entry.path ? 1 : 0)),
    };
};
