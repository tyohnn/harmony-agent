import { createHash, randomUUID } from "node:crypto";

import {
    bodyMediaType,
    bodySize,
    DRIVE_TEXT_LIMIT,
    driveObjectKey,
    frontmatterOf,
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
import { errorText } from "./failure";
import type { HiggsAccessLevel } from "./higgs";
import { higgsBytes, higgsPlaceOfSpace, reachable, writeHiggsFile } from "./higgs-drive";

/**
 * 드라이브 파일의 바이트. DB 는 버전마다 바이트의 자리(`DriveBlob`)를 들고, 바이트는 바이트 저장소(`config.bytes`)에 있다. 이 파일은 그 둘을
 * 잇기만 하고 판정하지 않는다. 판정은 드라이브 API(`drive.ts`)가 먼저 하고, 커널의 자격으로 채널 공간을 읽고 쓰는 자리(`channel-context.ts`)와
 * 팀 템플릿(`templates.ts`)이 그 뒤에 이 함수들을 호출한다(`docs/decisions/2026-11-05-드라이브의-바이트는-바이트-저장소에-두고-DB는-자리만-든다.md`).
 *
 * ⚠ **쓰기는 바이트를 먼저 두고 DB 에 자리를 적는다.** DB 가 받지 않으면(같은 내용 · 어긋난 기준 버전 · 없는 공간) 둔 바이트를 삭제한다. DB 에
 *    적힌 버전이 가리키는 바이트가 없는 일은 없고, 남는 것은 삭제하다 실패한 고아 객체뿐이다.
 * ⚠ **옮기기 전의 버전(`inline`)은 읽을 때 옮긴다.** 그 글을 바이트 저장소에 두고 DB 의 자리로 바꾼다. 옮기다 실패해도 읽기는 그 글로 돌려준다.
 *    옮기는 스크립트(`moveDriveBytes`)도 같은 길이다.
 * ⚠ 고칠 때 지금 버전이 옮기기 전의 버전이면 먼저 옮긴다. 그래야 DB 가 해시로 「바뀐 것이 없음」을 가린다.
 */
export const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const encoder = new TextEncoder();

/** 바이트를 버전 하나의 객체로 두고 그 자리를 돌려준다 */
export const storeBytes = async (spaceId: string, fileId: string, versionId: string, bytes: Uint8Array, mediaType: string, config: KernelConfig): Promise<DriveBlob> =>
{
    const key = driveObjectKey({ tenantId: config.tenantId, spaceId, fileId, versionId });

    await config.bytes.put(key, bytes, mediaType);

    return { key, size: bytes.length, sha256: sha256Hex(bytes), mediaType };
};

/** 옮기기 전의 버전 하나를 바이트 저장소로 옮긴다. 옮겼으면 자리를, 실패하면(닫힌 저장소 · 이미 옮김) `undefined` 를 돌려주고 경고를 남긴다 */
export const moveInline = async (version: InlineVersion, mediaType: string, config: KernelConfig): Promise<DriveBlob | undefined> =>
{
    // ⚠ 옮기는 버전의 객체는 그 버전의 번호로 짓는다. 둘이 함께 옮겨도 같은 키라 하나는 저장소가 거절하고, DB 도 한 번만 바꾼다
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
        console.warn(`[kernel] 드라이브의 지난 버전을 바이트 저장소로 옮기지 못했어요(${version.id}): ${errorText(error)}`);

        return undefined;
    }
};

/** 버전 하나의 바이트. 옮긴 버전은 바이트 저장소에서 받고, 옮기기 전의 버전은 그 글을 바이트로 돌려주며 옮겨 둔다. 저장소에 없으면 `undefined` 다 */
const bytesOf = async (version: { readonly id: string; readonly spaceId: string; readonly fileId: string; readonly path: string; readonly version: number }, body: DriveBody, config: KernelConfig): Promise<Uint8Array | undefined> =>
{
    if (body.kind === "inline")
    {
        await moveInline({ ...version, text: body.text }, bodyMediaType(body, version.path), config);

        return encoder.encode(body.text);
    }

    // ⚠ Higgs 에 둔 버전의 바이트는 바이트 저장소에 없다. 그 버전의 commit 에 연 Higgs 세션으로 읽는다(`higgs-drive.ts`).
    //    Higgs 에 닿지 않으면 바이트를 잃은 버전처럼 없는 것으로 답하고 서버 기록에 남긴다
    if (body.kind === "higgs")
    {
        return higgsBytes(version.spaceId, version.path, body, config).catch((error: unknown) =>
        {
            console.error(`[kernel] Higgs 에서 버전의 바이트를 읽지 못했어요(${version.spaceId} · ${version.path}): ${errorText(error)}`);

            return undefined;
        });
    }

    const bytes = await config.bytes.get(body.blob.key);

    if (bytes === undefined)
    {
        console.error(`[kernel] DB 의 버전이 가리키는 바이트가 바이트 저장소에 없어요(${body.blob.key})`);
    }

    return bytes;
};

/** 공간의 파일 하나를 읽은 것. 목록의 한 줄과 그 버전의 바이트 */
export interface SpaceFileRead
{
    readonly entry: DriveEntry;
    readonly bytes: Uint8Array;
}

/** 버전의 줄을 목록의 한 줄로. 삭제한 버전은 `undefined` 다 */
const entryOfVersion = (version: FileVersion): DriveEntry | undefined =>
    version.body === null
        ? undefined
        : { spaceId: version.spaceId, fileId: version.fileId, path: version.path, version: version.version, size: bodySize(version.body), mediaType: bodyMediaType(version.body, version.path), author: version.author, updatedAt: version.createdAt };

/**
 * 공간의 파일 하나의 바이트. 버전을 주지 않으면 지금 버전이다. 없는 파일 · 삭제한 버전 · 바이트를 잃은 버전은 `undefined` 다.
 *
 * ⚠ 판정하지 않는다. 드라이브 API 와 커널의 자격으로 읽는 자리만 호출한다.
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

        // ⚠ 옮기기 전의 지금 파일은 버전의 번호를 들지 않아 내력에서 찾는다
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
 * 메모리 파일(`memory/*.md`)이면 frontmatter 의 name · description. DB 의 파일 줄에 적어 메모리의 목록이 바이트를 열지 않고 나온다(2026-11-06).
 * frontmatter 가 없는 메모리 파일은 빈 것(`{}`)이라 「읽었는데 없다」로 적고, 메모리 밖의 파일은 적지 않는다.
 * ⚠ 새 버전을 쓸 때는 지난 줄의 DB 칸(읽은 때 · 충돌)을 옮긴다(`nextMeta`, 2026-11-06).
 */
export const memoryMetaOf = (path: string, bytes: Uint8Array | null): DriveFileMeta | undefined =>
    bytes === null || !isMemoryFile(path) ? undefined : (frontmatterOf(new TextDecoder().decode(bytes)) ?? {});

/** 쓸 것. 바이트가 `null` 이면 삭제한다 */
export interface SpaceFileChange
{
    readonly path: string;
    readonly bytes: Uint8Array | null;
    readonly mediaType: string;
    readonly baseVersion?: number;
}

/**
 * 공간에 파일 하나를 새 버전으로 쓴다. DB 의 답을 그대로 돌려준다(새 버전 · `unchanged` · `conflict` · 없는 공간은 `undefined`).
 *
 * ⚠ 판정하지 않는다. 경로와 크기도 호출하는 쪽이 이미 쟀다.
 * ⚠ Higgs 에 둔 공간이면 Higgs 에 commit 한다(`higgs-drive.ts`). 그 세션의 접근(`access`)은 드라이브 API 가 도메인의 `higgsAccess` 로 정해 넘기고,
 *    커널이 스스로 쓰는 길(채널의 문맥 · 옛 메모리 옮기기)은 쓰기다.
 */
export const writeSpaceFile = async (spaceId: string, change: SpaceFileChange, author: FileAuthor, config: KernelConfig, now: Date, access: HiggsAccessLevel = "read_write"): Promise<FileVersion | "unchanged" | "conflict" | undefined> =>
{
    // ⚠ Higgs 에 둔 공간은 Higgs 에 commit 하고 색인을 맞춘다. Higgs 를 걷은 배포면 멈춘다(native 로 쓰지 않는다)
    const higgs = reachable(await higgsPlaceOfSpace(spaceId, config));

    if (higgs !== undefined)
    {
        return writeHiggsFile(higgs, spaceId, change, author, access, config, now);
    }

    const current = await config.store.readDriveFile(config.tenantId, spaceId, change.path);

    if (current?.body.kind === "inline")
    {
        await readSpaceFile(spaceId, change.path, config);
    }

    const versionId = randomUUID();
    const fileId = current?.fileId ?? (await config.store.driveFileVersions(config.tenantId, spaceId, change.path)).at(-1)?.fileId ?? randomUUID();
    const after = current?.body.kind === "inline" ? await config.store.readDriveFile(config.tenantId, spaceId, change.path) : current;
    const sha = change.bytes === null ? undefined : sha256Hex(change.bytes);

    // ⚠ 같은 바이트를 다시 쓰면 올리지 않고 DB 의 답을 미리 낸다. 기준 버전이 어긋났으면 DB 가 `conflict` 로 답하게 그대로 보낸다
    if (sha !== undefined && after?.body.kind === "stored" && after.body.blob.sha256 === sha && after.body.blob.mediaType === change.mediaType && (change.baseVersion === undefined || change.baseVersion === after.version))
    {
        return "unchanged";
    }

    const blob = change.bytes === null ? null : await storeBytes(spaceId, fileId, versionId, change.bytes, change.mediaType, config);
    const written = memoryMetaOf(change.path, change.bytes);
    const meta = written === undefined ? undefined : nextMeta(current?.meta, written);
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
            console.warn(`[kernel] DB 가 받지 않은 버전의 바이트를 삭제하지 못했어요(${blob.key}): ${errorText(error)}`));
    }

    return outcome;
};

/** 글 하나를 쓸 바이트로 */
export const textBytes = (text: string): Uint8Array => encoder.encode(text);

/**
 * 그 조직에서 아직 옮기지 않은 버전을 `limit` 개까지 바이트 저장소로 옮긴다. 옮기는 스크립트(`scripts/move-drive-bytes.mjs`)가 조직마다 호출한다.
 * 옮긴 수와 옮기지 못한 수를 돌려준다. 다시 호출해도 안전하다(옮긴 버전은 다시 선택하지 않는다).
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
