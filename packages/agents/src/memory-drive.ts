import { bodyMediaType, bodySize, sameBody, sameScope, writtenBody, type DriveBody, type DriveFile, type DriveSpace, type FileVersion, type SpaceScope } from "./drive";
import { ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";

export type DriveLedger = Pick<Store, "ensureSpace" | "getSpace" | "getSpaceById" | "setIndexedCommit" | "listDriveFiles" | "readDriveFile" | "writeDriveFile" | "setDriveFileMeta" | "driveFileVersions" | "moveDriveVersion" | "listInlineDriveVersions">;

/**
 * 메모리 DB 의 조직 드라이브(10단계). 공간 · 지금 파일 · 쌓인 버전을 따로 둔다.
 *
 * ⚠ 버전 번호는 그 경로에 쌓인 버전의 수다. 삭제한 것도 버전 하나라서 삭제한 파일을 다시 쓰면 번호가 이어진다.
 * ⚠ 바이트는 들지 않고 그 자리(`stored`)만 든다. 옮기기 전의 버전(`inline`)은 지난 파일 DB 에서 읽어 들인 것뿐이다(`file-store.ts`).
 */
export const memoryDrive = (state: LedgerState, save: () => void): DriveLedger =>
{
    const spaceOf = (tenantId: string, scope: SpaceScope): DriveSpace | undefined =>
        Object.values(state.spaces).find((space) => space.tenantId === tenantId && sameScope(space.scope, scope));

    /** 그 범위가 가리키는 프로젝트 · 고용한 에이전트(DM 이면 사람도)가 그 테넌트에 있는가 */
    const scopeHere = (tenantId: string, scope: SpaceScope): boolean =>
    {
        switch (scope.kind)
        {
            case "org":
                return true;
            case "project":
                return ofTenant(state.projects, tenantId, scope.projectId) !== undefined;
            case "agent":
                return ofTenant(state.agentInstances, tenantId, scope.instanceId) !== undefined;
            case "dm":
                return ofTenant(state.agentInstances, tenantId, scope.instanceId) !== undefined && state.members[tenantId]?.[scope.userId] !== undefined;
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
        getSpaceById: async (tenantId, spaceId) =>
        {
            const found = ofTenant(state.spaces, tenantId, spaceId);

            return found === undefined ? undefined : structuredClone(found);
        },
        setIndexedCommit: async (tenantId, spaceId, expected, next) =>
        {
            const found = ofTenant(state.spaces, tenantId, spaceId);

            if (found === undefined || found.indexedCommit !== expected)
            {
                return false;
            }

            state.spaces[spaceId] = { ...found, indexedCommit: next };
            save();

            return true;
        },
        listDriveFiles: async (tenantId, spaceId) =>
            Object.values(filesOf(tenantId, spaceId))
                // ⚠ 글자 값의 차례로 늘어놓는다. Postgres DB 의 `collate "C"` 와 같은 차례다
                .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
                .map(({ body: _body, ...entry }) => structuredClone(entry)),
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
            const past = log.filter((version) => version.path === change.path);
            const current = past.length;
            const fileId = past.at(-1)?.fileId ?? change.fileId;
            const body: DriveBody | null = change.blob === null ? null : writtenBody(structuredClone(change.blob));

            if (change.baseVersion !== undefined && change.baseVersion !== current)
            {
                return "conflict";
            }

            if ((before === undefined && body === null) || (before !== undefined && body !== null && sameBody(before.body, body)))
            {
                return "unchanged";
            }

            const version: FileVersion = {
                id: change.id,
                spaceId,
                fileId,
                path: change.path,
                version: current + 1,
                operation: body === null ? "deleted" : before === undefined ? "created" : "modified",
                body,
                author: structuredClone(change.author),
                createdAt: change.now,
            };

            if (body === null)
            {
                delete files[change.path];

                // ⚠ 삭제한 파일의 공유도 거둔다. 같은 경로에 다시 쓰면 번호가 같아서, 남겨 두면 공유가 저절로 되살아난다
                for (const share of Object.values(state.driveShares).filter((row) => row.fileId === fileId))
                {
                    delete state.driveShares[share.id];
                }
            }
            else
            {
                files[change.path] = {
                    spaceId,
                    fileId,
                    path: change.path,
                    body,
                    version: version.version,
                    size: bodySize(body),
                    mediaType: bodyMediaType(body, change.path),
                    author: structuredClone(change.author),
                    updatedAt: change.now,
                    ...(change.meta === undefined ? {} : { meta: structuredClone(change.meta) }),
                };
            }

            state.driveLog[spaceId] = [...log, version];
            save();

            return structuredClone(version);
        },
        setDriveFileMeta: async (tenantId, spaceId, path, version, meta) =>
        {
            const file = filesOf(tenantId, spaceId)[path];

            if (file === undefined || file.version !== version)
            {
                return false;
            }

            (state.driveFiles[spaceId] ?? {})[path] = { ...file, meta: structuredClone(meta) };
            save();

            return true;
        },
        driveFileVersions: async (tenantId, spaceId, path) =>
            ofTenant(state.spaces, tenantId, spaceId) === undefined ? [] : (state.driveLog[spaceId] ?? []).filter((version) => version.path === path).map((version) => structuredClone(version)),
        moveDriveVersion: async (tenantId, spaceId, versionId, blob) =>
        {
            const log = ofTenant(state.spaces, tenantId, spaceId) === undefined ? undefined : state.driveLog[spaceId];
            const at = log?.findIndex((version) => version.id === versionId) ?? -1;
            const found = log?.[at];

            if (log === undefined || found === undefined || found.body?.kind !== "inline")
            {
                return false;
            }

            const body: DriveBody = { kind: "stored", blob: structuredClone(blob) };

            log[at] = { ...found, body };

            const file = state.driveFiles[spaceId]?.[found.path];

            if (file !== undefined && file.version === found.version && file.body.kind === "inline")
            {
                (state.driveFiles[spaceId] ?? {})[found.path] = { ...file, body, size: blob.size, mediaType: blob.mediaType };
            }

            save();

            return true;
        },
        listInlineDriveVersions: async (tenantId, limit) =>
            Object.values(state.spaces)
                .filter((space) => space.tenantId === tenantId)
                .flatMap((space) => state.driveLog[space.id] ?? [])
                .flatMap((version) => (version.body?.kind === "inline" ? [{ id: version.id, spaceId: version.spaceId, fileId: version.fileId, path: version.path, version: version.version, text: version.body.text, createdAt: version.createdAt }] : []))
                .sort((left, right) => (left.createdAt < right.createdAt ? -1 : left.createdAt > right.createdAt ? 1 : 0))
                .slice(0, Math.max(0, limit))
                .map(({ createdAt: _createdAt, ...version }) => version),
    };
};
