import { byteSize, sameScope, type DriveFile, type DriveSpace, type FileVersion, type SpaceScope } from "./drive";
import { ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";

export type DriveLedger = Pick<Store, "ensureSpace" | "getSpace" | "listDriveFiles" | "readDriveFile" | "writeDriveFile" | "driveFileVersions">;

/**
 * 메모리 장부의 조직 드라이브(10단계). 공간 · 지금 파일 · 쌓인 판을 따로 둔다.
 *
 * ⚠ 판 번호는 그 경로에 쌓인 판의 수다. 지운 것도 판 하나라서 지운 파일을 다시 쓰면 번호가 이어진다.
 */
export const memoryDrive = (state: LedgerState, save: () => void): DriveLedger =>
{
    const spaceOf = (tenantId: string, scope: SpaceScope): DriveSpace | undefined =>
        Object.values(state.spaces).find((space) => space.tenantId === tenantId && sameScope(space.scope, scope));

    /** 그 범위가 가리키는 팀이나 프로젝트가 그 테넌트에 있는가 */
    const scopeHere = (tenantId: string, scope: SpaceScope): boolean =>
    {
        switch (scope.kind)
        {
            case "org":
                return true;
            case "team":
                return ofTenant(state.teams, tenantId, scope.teamId) !== undefined;
            case "project":
                return ofTenant(state.projects, tenantId, scope.projectId) !== undefined;
        }
    };

    const filesOf = (tenantId: string, spaceId: string): Record<string, DriveFile> =>
        ofTenant(state.spaces, tenantId, spaceId) === undefined ? {} : (state.driveFiles[spaceId] ?? {});

    return {
        ensureSpace: async (tenantId, space) =>
        {
            const existing = spaceOf(tenantId, space.scope);

            if (existing !== undefined || !scopeHere(tenantId, space.scope))
            {
                return existing === undefined ? undefined : structuredClone(existing);
            }

            const record: DriveSpace = { ...structuredClone(space), tenantId };

            state.spaces[record.id] = record;
            state.driveFiles[record.id] = {};
            state.driveLog[record.id] = [];
            save();

            return structuredClone(record);
        },
        getSpace: async (tenantId, scope) =>
        {
            const found = spaceOf(tenantId, scope);

            return found === undefined ? undefined : structuredClone(found);
        },
        listDriveFiles: async (tenantId, spaceId) =>
            Object.values(filesOf(tenantId, spaceId))
                // ⚠ 글자 값의 차례로 늘어놓는다. Postgres 장부의 `collate "C"` 와 같은 차례다
                .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
                .map(({ content: _content, ...entry }) => structuredClone(entry)),
        readDriveFile: async (tenantId, spaceId, path) =>
        {
            const found = filesOf(tenantId, spaceId)[path];

            return found === undefined ? undefined : structuredClone(found);
        },
        writeDriveFile: async (tenantId, spaceId, change) =>
        {
            const files = state.driveFiles[spaceId];

            if (ofTenant(state.spaces, tenantId, spaceId) === undefined || files === undefined)
            {
                return undefined;
            }

            const log = state.driveLog[spaceId] ?? [];
            const before = files[change.path];
            const current = log.filter((version) => version.path === change.path).length;

            if (change.baseVersion !== undefined && change.baseVersion !== current)
            {
                return "conflict";
            }

            if ((before === undefined && change.content === null) || before?.content === change.content)
            {
                return "unchanged";
            }

            const version: FileVersion = {
                id: change.id,
                spaceId,
                path: change.path,
                version: current + 1,
                operation: change.content === null ? "deleted" : before === undefined ? "created" : "modified",
                content: change.content,
                author: structuredClone(change.author),
                createdAt: change.now,
            };

            if (change.content === null)
            {
                delete files[change.path];
            }
            else
            {
                files[change.path] = { spaceId, path: change.path, content: change.content, version: version.version, size: byteSize(change.content), author: structuredClone(change.author), updatedAt: change.now };
            }

            state.driveLog[spaceId] = [...log, version];
            save();

            return structuredClone(version);
        },
        driveFileVersions: async (tenantId, spaceId, path) =>
            ofTenant(state.spaces, tenantId, spaceId) === undefined ? [] : (state.driveLog[spaceId] ?? []).filter((version) => version.path === path).map((version) => structuredClone(version)),
    };
};
