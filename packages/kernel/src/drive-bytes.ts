import { createHash, randomUUID } from "node:crypto";

import {
    bodyMediaType,
    bodySize,
    DRIVE_TEXT_LIMIT,
    driveObjectKey,
    frontmatterOf,
    isApprovalPath,
    isMemoryFile,
    isTextMedia,
    nextMeta,
    type DriveBlob,
    type DriveBody,
    type DriveEntry,
    type DriveFileMeta,
    type FileAuthor,
    type FileVersion,
    type InlineVersion,
} from "@os-playground/agents";
import { type KernelConfig } from "./config";

/**
 * 드라이브 파일의 바이트. 장부는 판마다 바이트의 자리(`DriveBlob`)를 들고, 바이트는 바이트 저장소(`config.bytes`)에 있다. 이 파일은 그 둘을
 * 잇기만 하고 판정하지 않는다. 판정은 드라이브 API(`drive.ts`)가 먼저 하고, 커널의 자격으로 채널 공간을 읽고 쓰는 자리(`channel-context.ts`)와
 * 팀 템플릿(`templates.ts`)이 그 뒤에 이 함수들을 부른다(`docs/decisions/2026-11-05-드라이브의-바이트는-바이트-저장소에-두고-장부는-자리만-든다.md`).
 *
 * ⚠ **쓰기는 바이트를 먼저 두고 장부에 자리를 적는다.** 장부가 받지 않으면(같은 내용 · 어긋난 기준 판 · 없는 공간) 둔 바이트를 지운다. 장부에
 *    적힌 판이 가리키는 바이트가 없는 일은 없고, 남는 것은 지우다 실패한 고아 객체뿐이다.
 * ⚠ **옮기기 전의 판(`inline`)은 읽을 때 옮긴다.** 그 글을 바이트 저장소에 두고 장부의 자리로 바꾼다. 옮기다 실패해도 읽기는 그 글로 돌려준다.
 *    옮기는 스크립트(`moveDriveBytes`)도 같은 길이다.
 * ⚠ 고칠 때 지금 판이 옮기기 전의 판이면 먼저 옮긴다. 그래야 장부가 해시로 「바뀐 것이 없음」을 가린다.
 */
export const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const encoder = new TextEncoder();

/** 바이트를 판 하나의 객체로 두고 그 자리를 돌려준다 */
export const storeBytes = async (spaceId: string, fileId: string, versionId: string, bytes: Uint8Array, mediaType: string, config: KernelConfig): Promise<DriveBlob> =>
{
    const key = driveObjectKey({ tenantId: config.tenantId, spaceId, fileId, versionId });

    await config.bytes.put(key, bytes, mediaType);

    return { key, size: bytes.length, sha256: sha256Hex(bytes), mediaType };
};

/** 옮기기 전의 판 하나를 바이트 저장소로 옮긴다. 옮겼으면 자리를, 실패하면(닫힌 저장소 · 이미 옮김) `undefined` 를 돌려주고 경고를 남긴다 */
export const moveInline = async (version: InlineVersion, mediaType: string, config: KernelConfig): Promise<DriveBlob | undefined> =>
{
    // ⚠ 옮기는 판의 객체는 그 판의 번호로 짓는다. 둘이 함께 옮겨도 같은 열쇠라 하나는 저장소가 거절하고, 장부도 한 번만 바꾼다
    const key = driveObjectKey({ tenantId: config.tenantId, spaceId: version.spaceId, fileId: version.fileId, versionId: version.id });
    const bytes = encoder.encode(version.text);
    const blob: DriveBlob = { key, size: bytes.length, sha256: sha256Hex(bytes), mediaType };

    try
    {
        const existing = await config.bytes.get(key);

        if (existing === undefined)
        {
            await config.bytes.put(key, bytes, mediaType);
        }
        else if (sha256Hex(existing) !== blob.sha256)
        {
            return undefined;
        }

        return await config.store.moveDriveVersion(config.tenantId, version.spaceId, version.id, blob) ? blob : undefined;
    }
    catch (error)
    {
        console.warn(`[kernel] 드라이브의 지난 판을 바이트 저장소로 옮기지 못했어요(${version.id}): ${error instanceof Error ? error.message : String(error)}`);

        return undefined;
    }
};

/** 판 하나의 바이트. 옮긴 판은 바이트 저장소에서 받고, 옮기기 전의 판은 그 글을 바이트로 돌려주며 옮겨 둔다. 저장소에 없으면 `undefined` 다 */
const bytesOf = async (version: { readonly id: string; readonly spaceId: string; readonly fileId: string; readonly path: string; readonly version: number }, body: DriveBody, config: KernelConfig): Promise<Uint8Array | undefined> =>
{
    if (body.kind === "inline")
    {
        await moveInline({ ...version, text: body.text }, bodyMediaType(body, version.path), config);

        return encoder.encode(body.text);
    }

    const bytes = await config.bytes.get(body.blob.key);

    if (bytes === undefined)
    {
        console.error(`[kernel] 장부의 판이 가리키는 바이트가 바이트 저장소에 없어요(${body.blob.key})`);
    }

    return bytes;
};

/** 공간의 파일 하나를 읽은 것. 목록의 한 줄과 그 판의 바이트 */
export interface SpaceFileRead
{
    readonly entry: DriveEntry;
    readonly bytes: Uint8Array;
}

/** 판의 줄을 목록의 한 줄로. 지운 판은 `undefined` 다 */
const entryOfVersion = (version: FileVersion): DriveEntry | undefined =>
    version.body === null
        ? undefined
        : { spaceId: version.spaceId, fileId: version.fileId, path: version.path, version: version.version, size: bodySize(version.body), mediaType: bodyMediaType(version.body, version.path), author: version.author, updatedAt: version.createdAt };

/**
 * 공간의 파일 하나의 바이트. 판을 주지 않으면 지금 판이다. 없는 파일 · 지운 판 · 바이트를 잃은 판은 `undefined` 다.
 *
 * ⚠ 판정하지 않는다. 드라이브 API 와 커널의 자격으로 읽는 자리만 부른다.
 */
export const readSpaceFile = async (spaceId: string, path: string, config: KernelConfig, version?: number): Promise<SpaceFileRead | undefined> =>
{
    if (version === undefined)
    {
        const file = await config.store.readDriveFile(config.tenantId, spaceId, path);

        if (file === undefined)
        {
            return undefined;
        }

        // ⚠ 옮기기 전의 지금 파일은 판의 번호를 들지 않아 내력에서 찾는다
        const id = file.body.kind === "inline" ? (await config.store.driveFileVersions(config.tenantId, spaceId, path)).find((row) => row.version === file.version)?.id ?? randomUUID() : "";
        const { body, ...entry } = file;
        const bytes = await bytesOf({ id, spaceId, fileId: file.fileId, path, version: file.version }, body, config);

        return bytes === undefined ? undefined : { entry, bytes };
    }

    const row = (await config.store.driveFileVersions(config.tenantId, spaceId, path)).find((each) => each.version === version);
    const entry = row === undefined ? undefined : entryOfVersion(row);
    const bytes = row?.body === null || row === undefined ? undefined : await bytesOf(row, row.body, config);

    return entry === undefined || bytes === undefined ? undefined : { entry, bytes };
};

/** 글로 넘길 수 있으면 그 글. 글의 형식이 아니거나 글로 주고받는 상한(1MB)을 넘으면 `null` 이다 */
export const textOf = (read: SpaceFileRead): string | null =>
    isTextMedia(read.entry.mediaType) && read.bytes.length <= DRIVE_TEXT_LIMIT ? new TextDecoder().decode(read.bytes) : null;

/**
 * 메모리 파일(`memory/*.md`)이면 frontmatter 의 name · description. 장부의 파일 줄에 적어 메모리의 목록이 바이트를 열지 않고 나온다(2026-11-06).
 * frontmatter 가 없는 메모리 파일은 빈 것(`{}`)이라 「읽었는데 없다」로 적고, 메모리 밖의 파일은 적지 않는다.
 * ⚠ 새 판을 쓸 때는 지난 줄의 장부 칸(읽은 때 · 충돌)을 옮긴다(`nextMeta`, 2026-11-06).
 */
export const memoryMetaOf = (path: string, bytes: Uint8Array | null): DriveFileMeta | undefined =>
    bytes === null || !isMemoryFile(path) ? undefined : (frontmatterOf(new TextDecoder().decode(bytes)) ?? {});

/** 쓸 것. 바이트가 `null` 이면 지운다 */
export interface SpaceFileChange
{
    readonly path: string;
    readonly bytes: Uint8Array | null;
    readonly mediaType: string;
    readonly baseVersion?: number;
}

/**
 * 공간에 파일 하나를 새 판으로 쓴다. 장부의 답을 그대로 돌려준다(새 판 · `unchanged` · `conflict` · 없는 공간은 `undefined`).
 *
 * ⚠ 판정하지 않는다. 경로와 크기도 부르는 쪽이 이미 쟀다.
 */
export const writeSpaceFile = async (spaceId: string, change: SpaceFileChange, author: FileAuthor, config: KernelConfig, now: Date): Promise<FileVersion | "unchanged" | "conflict" | undefined> =>
{
    const current = await config.store.readDriveFile(config.tenantId, spaceId, change.path);

    if (current?.body.kind === "inline")
    {
        await readSpaceFile(spaceId, change.path, config);
    }

    const versionId = randomUUID();
    const fileId = current?.fileId ?? (await config.store.driveFileVersions(config.tenantId, spaceId, change.path)).at(-1)?.fileId ?? randomUUID();
    const after = current?.body.kind === "inline" ? await config.store.readDriveFile(config.tenantId, spaceId, change.path) : current;
    const sha = change.bytes === null ? undefined : sha256Hex(change.bytes);

    // ⚠ 같은 바이트를 다시 쓰면 올리지 않고 장부의 답을 미리 낸다. 기준 판이 어긋났으면 장부가 `conflict` 로 답하게 그대로 보낸다
    if (sha !== undefined && after?.body.kind === "stored" && after.body.blob.sha256 === sha && after.body.blob.mediaType === change.mediaType && (change.baseVersion === undefined || change.baseVersion === after.version))
    {
        return "unchanged";
    }

    const blob = change.bytes === null ? null : await storeBytes(spaceId, fileId, versionId, change.bytes, change.mediaType, config);
    const written = memoryMetaOf(change.path, change.bytes);
    // ⚠ 승인을 기다리는 제안(`memory/.proposed/…`)은 소유자가 고쳐 저장해도 표시(`proposal`)가 이어져야 받아들일 수 있다
    const kept = change.bytes !== null && isApprovalPath(change.path) && current?.meta?.proposal !== undefined ? { proposal: current.meta.proposal } : undefined;
    const meta = written === undefined ? kept : nextMeta(current?.meta, written);
    const outcome = await config.store.writeDriveFile(config.tenantId, spaceId, {
        id: versionId,
        fileId,
        path: change.path,
        blob,
        author,
        now: now.toISOString(),
        ...(change.baseVersion === undefined ? {} : { baseVersion: change.baseVersion }),
        ...(meta === undefined ? {} : { meta }),
    });

    if (blob !== null && typeof outcome !== "object")
    {
        await config.bytes.remove(blob.key).catch((error: unknown) =>
            console.warn(`[kernel] 장부가 받지 않은 판의 바이트를 지우지 못했어요(${blob.key}): ${error instanceof Error ? error.message : String(error)}`));
    }

    return outcome;
};

/** 글 하나를 쓸 바이트로 */
export const textBytes = (text: string): Uint8Array => encoder.encode(text);

/**
 * 그 조직에서 아직 옮기지 않은 판을 `limit` 개까지 바이트 저장소로 옮긴다. 옮기는 스크립트(`scripts/move-drive-bytes.mjs`)가 조직마다 부른다.
 * 옮긴 수와 옮기지 못한 수를 돌려준다. 다시 불러도 안전하다(옮긴 판은 다시 고르지 않는다).
 */
export const moveDriveBytes = async (config: KernelConfig, limit: number = 500): Promise<{ readonly moved: number; readonly failed: number }> =>
{
    const pending = await config.store.listInlineDriveVersions(config.tenantId, limit);
    let moved = 0;

    for (const version of pending)
    {
        if (await moveInline(version, bodyMediaType({ kind: "inline", text: version.text }, version.path), config) !== undefined)
        {
            moved += 1;
        }
    }

    return { moved, failed: pending.length - moved };
};
