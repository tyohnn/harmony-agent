import { randomUUID } from "node:crypto";

import {
    fileWriteVerdict,
    audienceCoversSpace,
    audienceOf,
    audienceSeesSpace,
    bodyMediaType,
    bodySize,
    canEditFile,
    canRead,
    canReadFile,
    canWrite,
    DRIVE_FILE_LIMIT,
    inlineSafe,
    isTextMedia,
    liveShares,
    mediaTypeOf,
    MEMORY_INDEX,
    readableSpaces,
    SIGNED_URL_SECONDS,
    spaceIndexWriter,
    validDrivePath,
    validMediaType,
    type Actor,
    type Audience,
    type DriveEntry,
    type FileAuthor,
    type FilePlacement,
    type FileVersion,
    type Project,
    type Roster,
    type ShareAccess,
    type SpaceScope,
} from "@os-playground/agents";
import { isLinkFile, LINK_MEDIA_TYPE, linkText, readLink } from "@os-playground/apps";

import { spaceName } from "./access";
import { access, covers, fileAccess, fullRoster, reads, resolve, type FileAccess } from "./drive-access";
import { type KernelConfig } from "./config";
import { readSpaceFile, textBytes, textOf, writeSpaceFile, type SpaceFileRead } from "./drive-bytes";
import { HiggsUnavailable } from "./higgs";
import { higgsPathOf } from "./higgs-drive";
import { captureUpload } from "./memory-capture";
import { type DriveCaller } from "./drive-access";

/**
 * 서버의 드라이브 API(10단계). 조직 드라이브의 공간(공용 · 팀 · 프로젝트)을 나열하고, 파일을 읽고, 새 버전을 쓰고, 내력을 본다
 * (`docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md` 3 · 4번).
 *
 * ⚠ **쓰기는 모두 여기를 지난다.** 에이전트의 샌드박스에는 공간이 읽기 전용으로 붙고, 결과는 이 API 로 쓴다. 그래서 누가 무엇을
 *    썼는지가 버전에 남는다.
 * ⚠ **판정은 도메인의 `canRead` · `canWrite` 하나다.** 이 파일은 호출한 이를 판정받는 쪽(사람 · 고용한 에이전트)으로 옮기고, 판정에 쓸 명부를
 *    DB 에서 읽어 넘길 뿐이다. 세션은 그 세션을 연 고용한 에이전트의 자격으로 호출하고, 고용한 에이전트 없이 연 세션은 아무 공간도 읽지 못한다.
 * ⚠ **읽지 못하는 공간은 없는 것으로 답한다(`undefined`).** 읽을 수 있지만 쓰지 못하는 공간에만 쓰기를 거절한다(`denied`).
 * ⚠ 공간은 처음 쓸 때 선다. 아직 아무도 쓰지 않은 공간은 빈 목록이다.
 * ⚠ **세션(과 그 세션에서 호출된 앱)은 그 대화를 보는 사람이 볼 수 없는 공간을 꺼내지 않는다(12b).** 고용한 에이전트가 읽을 수 있는 공간 가운데 그
 *    세션의 청중이 함께 볼 수 있는 공간만 읽고 쓴다(`audienceSeesSpace`). 범위 밖의 공간은 없는 것으로 답한다.
 * ⚠ **세션은 지금 대화의 청중보다 넓은 공간에 쓰지 않는다(12b 의 쓰기 쪽).** 비공개 채널의 대화는 제 채널의 공간에만, DM 은 어느 공간에도
 *    쓰지 않는다(`audienceCoversSpace`). 읽을 수 있는 공간이라 없는 것이 아니라 쓰기의 거절(`denied` · `wider`)로 답하고, 목록은 쓸 수 없다고 싣는다.
 * ⚠ **바이트는 바이트 저장소에 있고 DB 는 그 자리만 든다**(`drive-bytes.ts`). 바이트를 읽는 길(내용 · 바이트 · 서명한 주소)도 모두 이 파일의
 *    판정을 먼저 지난다. 버킷은 비공개이고 서명한 주소는 판정을 지난 바로 그 부름에 60초만 산다.
 * ⚠ **파일 하나를 읽고 쓰는 판정은 파일 단위다**(공유, `docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`).
 *    주인 공간을 읽지 못해도 그 파일을 공유받은 공간 하나를 읽으면 읽고, 「고치기」로 공유받은 공간에 쓸 수 있으면 고친다(도메인의
 *    `canReadFile` · `canEditFile`). 파일의 주소는 늘 (주인 공간, 경로)이고, 공간의 목록에는 공유받은 파일이 그 표시(`shared`)와 함께 선다.
 *    새 파일을 만들거나 삭제하는 것은 주인 공간에 쓸 수 있는 이만 한다. 세션이 고칠 때는 그 파일을 보는 공간 모두가 지금 세션보다 넓지 않아야 한다.
 */
export type { DriveEntry, SpaceScope } from "@os-playground/agents";
export { spaceName } from "./access";
export type { DriveCaller } from "./drive-access";

export type DriveWrite =
    | { readonly kind: "written"; readonly version: FileVersion }
    | { readonly kind: "unchanged" }
    | { readonly kind: "conflict" }
    /** 파일이 Higgs 에 있는 공간인데 Higgs 에 닿지 못했다. 쓴 것이 없으니 잠시 뒤 다시 쓰면 된다 */
    | { readonly kind: "unavailable" }
    /** 쓸 수 없는 경로 · 크기 · 형식이다. 링크 파일의 내용이 틀렸으면 그 이유(`reason`, 해요체)를 싣는다 */
    | { readonly kind: "invalid"; readonly reason?: string }
    /**
     * 쓸 수 없는 공간이다. `wider` 면 쓸 자격은 있어도 그 공간이 지금 대화의 청중보다 넓다(12b 의 쓰기 쪽). `index` 면 팀 · 프로젝트의 `memory/MEMORY.md` 를
     * 그 채널의 코디네이터가 아닌 에이전트가 고치려 했다(2026-11-06). `viewOnly` 면 다른 사람이 만든 프로젝트의 공간이라 사람은 읽기만 한다(2026-11-18)
     */
    | { readonly kind: "denied"; readonly wider?: true; readonly index?: true; readonly viewOnly?: true };

/** 호출한 이가 읽을 수 있는 공간 하나. 공용 공간의 이름은 「공용」이고, 팀과 프로젝트는 그 이름이다 */
export interface SpaceSummary
{
    readonly scope: SpaceScope;
    readonly name: string;
    readonly writable: boolean;
}

/**
 * 호출한 이가 읽을 수 있는 공간을 공용 · 팀 · 프로젝트 차례로 돌려준다. 고용한 에이전트 없이 연 세션과 없는 세션은 `undefined` 다.
 *
 * ⚠ 에이전트가 드라이브 도구로 공간의 번호를 알아내는 자리다. 목록에 서는 공간과 문의 판정은 도메인의 `readableSpaces` 하나로 같다.
 */
export const listSpaces = async (by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<SpaceSummary> | undefined> =>
{
    const [caller, roster] = await Promise.all([resolve(by, config), fullRoster(config)]);

    if (caller === undefined)
    {
        return undefined;
    }

    // ⚠ 정리기는 공간의 목록을 보지 않는다. 날것이 정한 자리만 연다
    if (caller.actor.type === "compiler")
    {
        return undefined;
    }

    const actor = caller.actor;

    return readableSpaces(roster, actor)
        .filter(({ scope }) => reads(roster, caller, scope))
        .map(({ scope, writable }) => ({ scope, name: spaceName({ projects: roster.rows }, scope), writable: writable && covers(roster, caller, scope) }));
};

/** 공유받은 파일의 표시. 주인 공간과 그 이름, 공유받은 권한이다. 그 파일의 주소는 (주인 공간, 경로)다 */
export interface SharedMark
{
    readonly owner: SpaceScope;
    readonly name: string;
    readonly access: ShareAccess;
}

/** 공간의 목록에 서는 한 줄. 공유받은 파일이면 `shared` 가 붙는다 */
export interface SpaceEntry extends DriveEntry
{
    readonly shared?: SharedMark;
}

/**
 * 공간의 지금 파일과 그 공간이 공유받은 파일. 그 공간의 파일이 경로 차례로 먼저 서고, 공유받은 파일이 경로 차례로 뒤에 선다. 내용은 싣지 않는다.
 *
 * ⚠ 공유받은 파일은 주인 공간이 사라졌으면 서지 않는다(`liveShares`). 경로가 그 공간의 파일과 겹쳐도 주소가 달라 함께 선다.
 */
export const listSpace = async (scope: SpaceScope, by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<SpaceEntry> | undefined> =>
{
    if (await access(scope, by, config) === undefined)
    {
        return undefined;
    }

    const space = await config.store.getSpace(config.tenantId, scope);

    if (space === undefined)
    {
        return [];
    }

    const [own, shared] = await Promise.all([config.store.listDriveFiles(config.tenantId, space.id), config.store.listSharedInto(config.tenantId, space.id)]);

    if (shared.length === 0)
    {
        return own;
    }

    const roster = await fullRoster(config);
    const live = new Set(liveShares(roster, shared.map((each) => each.share)).map((share) => share.id));
    const names = { projects: roster.rows };

    return [
        ...own,
        ...shared.filter((each) => live.has(each.share.id)).map(({ share, entry }) => ({ ...entry, shared: { owner: share.owner, name: spaceName(names, share.owner), access: share.access } })),
    ];
};

/**
 * 파일 하나를 읽은 것. 글 파일이면 그 글(`content`)을, 글이 아니거나 글로 주고받는 상한(1MB)을 넘으면 `null` 을 싣는다. 호출한 이가 그 파일의 새 버전을
 * 쓸 수 있는지(`writable`)도 싣는다.
 */
export interface DriveRead extends DriveEntry
{
    readonly content: string | null;
    readonly writable: boolean;
}

/** 판정을 지난 파일 하나의 바이트. 버전을 주지 않으면 지금 버전이다 */
const readGranted = async (granted: FileAccess | undefined, path: string, config: KernelConfig, version?: number): Promise<SpaceFileRead | undefined> =>
    granted?.spaceId === undefined ? undefined : readSpaceFile(granted.spaceId, path, config, version);

/** 파일 하나를 읽는다. 버전을 주면 그 버전이다. 없는 파일 · 삭제한 버전 · 읽지 못하는 파일은 `undefined` 다 */
export const readDriveFile = async (scope: SpaceScope, given: string, by: DriveCaller, config: KernelConfig, version?: number): Promise<DriveRead | undefined> =>
{
    const path = await higgsPathOf(scope, given, config);
    const granted = await fileAccess(scope, path, by, config);
    const read = await readGranted(granted, path, config, version);

    return read === undefined ? undefined : { ...read.entry, content: textOf(read), writable: granted?.writable ?? false };
};

/** 파일 하나의 바이트 그대로. 사람이 받는 창구(`/api/drive/raw`)가 쓴다 */
export const readDriveBytes = async (scope: SpaceScope, given: string, by: DriveCaller, config: KernelConfig, version?: number): Promise<SpaceFileRead | undefined> =>
{
    const path = await higgsPathOf(scope, given, config);

    return readGranted(await fileAccess(scope, path, by, config), path, config, version);
};

/**
 * 받는 길. 바이트 저장소가 서명한 주소를 주면(Supabase Storage) 그 주소로 보내고, 아니면(로컬) 바이트를 그대로 준다. 그림처럼 같은 출처에서
 * 보여 줘도 되는 형식만 그대로 보이고(`inline`), 나머지는 다운로드하게 한다.
 */
export type DriveDownload =
    | { readonly kind: "redirect"; readonly url: string }
    | { readonly kind: "bytes"; readonly bytes: Uint8Array; readonly entry: DriveEntry; readonly inline: boolean };

export const driveDownload = async (scope: SpaceScope, given: string, by: DriveCaller, config: KernelConfig, version?: number): Promise<DriveDownload | undefined> =>
{
    const path = await higgsPathOf(scope, given, config);
    const spaceId = (await fileAccess(scope, path, by, config))?.spaceId;

    if (spaceId === undefined)
    {
        return undefined;
    }

    const body = version === undefined
        ? (await config.store.readDriveFile(config.tenantId, spaceId, path))?.body
        : (await config.store.driveFileVersions(config.tenantId, spaceId, path)).find((row) => row.version === version)?.body ?? undefined;

    if (body?.kind === "stored")
    {
        const url = await config.bytes.signedUrl(body.blob.key, SIGNED_URL_SECONDS, inlineSafe(body.blob.mediaType) ? undefined : (path.split("/").at(-1) ?? path));

        if (url !== undefined)
        {
            return { kind: "redirect", url };
        }
    }

    const read = body === undefined ? undefined : await readSpaceFile(spaceId, path, config, version);

    return read === undefined ? undefined : { kind: "bytes", bytes: read.bytes, entry: read.entry, inline: inlineSafe(read.entry.mediaType) };
};

/** 내력의 버전 하나. 내용은 싣지 않고 크기와 형식을 싣는다. 삭제한 버전은 크기가 0 이고 형식이 없다 */
export interface DriveVersion
{
    readonly id: string;
    readonly spaceId: string;
    readonly fileId: string;
    readonly path: string;
    readonly version: number;
    readonly operation: FileVersion["operation"];
    readonly size: number;
    readonly mediaType: string | null;
    readonly author: FileAuthor;
    readonly createdAt: string;
}

export const driveFileHistory = async (scope: SpaceScope, given: string, by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<DriveVersion> | undefined> =>
{
    const path = await higgsPathOf(scope, given, config);
    const granted = await fileAccess(scope, path, by, config);

    if (granted === undefined)
    {
        return undefined;
    }

    const versions = granted.spaceId === undefined ? [] : await config.store.driveFileVersions(config.tenantId, granted.spaceId, path);

    return versions.map(({ body, ...version }) => ({ ...version, size: body === null ? 0 : bodySize(body), mediaType: body === null ? null : bodyMediaType(body, path) }));
};

/**
 * 쓸 것. 내용이 `null` 이면 삭제한다. 글(`string`)이면 UTF-8 로, 바이트(`Uint8Array`)면 그대로 둔다. 형식을 주지 않으면 경로의 확장자로 선택한다.
 * 기준 버전을 주면 그 사이 남이 고친 파일은 덮지 않는다(처음 쓰는 파일은 0).
 */
export interface DriveChange
{
    readonly path: string;
    readonly content: string | Uint8Array | null;
    readonly mediaType?: string;
    readonly baseVersion?: number;
}

/**
 * 형식을 주지 않은 쓰기의 형식. 바이트는 확장자로(모르면 `application/octet-stream`), 글은 확장자가 글의 형식(과 SVG)일 때만 그 형식이고
 * 아니면 `text/plain` 이다. 에이전트가 `.png` 경로에 글을 써도 그림으로 적히지 않는다.
 */
const guessMediaType = (change: DriveChange): string =>
{
    if (change.content instanceof Uint8Array)
    {
        return mediaTypeOf(change.path, "application/octet-stream");
    }

    const guessed = mediaTypeOf(change.path);

    return isTextMedia(guessed) || guessed === "image/svg+xml" ? guessed : "text/plain";
};

/** 링크 파일에 쓰는 내용을 읽는다. 링크 파일이 아니거나 삭제하는 쓰기면 `undefined` 다 */
const linkChange = (change: DriveChange): ReturnType<typeof readLink> | undefined =>
{
    if (change.content === null || !isLinkFile(change.path, change.mediaType))
    {
        return undefined;
    }

    return readLink(typeof change.content === "string" ? change.content : new TextDecoder("utf-8", { fatal: false }).decode(change.content));
};

/** 판정을 지난 쓰기 하나. 바이트 · 형식은 정준 꼴로 바꾼 것이고, 주인 공간은 이미 섰다 */
export interface JudgedWrite
{
    readonly scope: SpaceScope;
    readonly spaceId: string;
    readonly path: string;
    readonly bytes: Uint8Array | null;
    readonly mediaType: string;
    readonly baseVersion?: number;
    readonly granted: FileAccess;
}

/**
 * 파일 하나의 쓰기를 판정한다. 지나면 쓸 것(`judged`)을, 아니면 쓰기의 답(`denied` · `invalid`)이나 읽지 못하는 파일(`undefined`)을 돌려준다.
 * 판정은 `writeDriveFile` 과 같고, 자리의 드라이브(`seat-drive.ts`)가 턴의 파일을 하나씩 판정한 뒤 한꺼번에 쓸 때도 이 함수를 지난다.
 *
 * ⚠ **링크 파일(`.link` 이거나 링크의 형식)은 내용이 `{ url, title? }` 이고 http · https 주소일 때만 쓴다**(2026-11-06). 사람 · 세션 · 앱이 모두 이 함수를
 *    지나므로 세 길이 같은 검사를 받는다. 형식은 늘 링크의 형식이고, 내용은 정준 꼴(`linkText`)로 다시 써 둔다.
 * ⚠ 「고치기」로 공유받은 이는 있는 파일의 새 버전만 쓴다. 삭제하기는 주인 공간에 쓸 수 있는 이만 하고, 공유받은 이가 주인 공간에 새 파일을 만들려 하면
 *    그 경로에 지금 파일이 없어 공유가 없으므로 읽지 못하는 파일(`undefined`)이 된다.
 */
export const judgeDriveWrite = async (scope: SpaceScope, asked: DriveChange, by: DriveCaller, config: KernelConfig, now: Date = new Date()): Promise<{ readonly kind: "judged"; readonly write: JudgedWrite } | Extract<DriveWrite, { readonly kind: "denied" | "invalid" }> | undefined> =>
{
    // ⚠ Higgs 에 둔 공간이면 경로를 NFC 로 맞춘 뒤 판정하고 쓴다(`higgsPathOf`). 같아 보이는 두 파일이 서지 않는다
    const change: DriveChange = { ...asked, path: await higgsPathOf(scope, asked.path, config) };
    const granted = await fileAccess(scope, change.path, by, config);

    if (granted === undefined)
    {
        return undefined;
    }

    if (!(change.content === null ? granted.owned : granted.writable))
    {
        // ⚠ 프로젝트 공간에는 만든 사람만 쓴다(2026-11-18, 도메인의 `canWrite`). 창구가 그 이유로 「보기만」을 답하게 표시한다
        return scope.kind === "project" && granted.caller.actor.type === "user" ? { kind: "denied", viewOnly: true } : { kind: "denied" };
    }

    // ⚠ 팀 · 프로젝트의 핵심 메모리는 그 채널의 코디네이터만 고친다. 메모리 도구와 drive.write 가 함께 지난다. 사람은 드라이브 화면에서 고친다
    if (change.path === MEMORY_INDEX && granted.caller.actor.type === "instance" && !spaceIndexWriter(scope, granted.roster, granted.caller.actor.instanceId))
    {
        return { kind: "denied", index: true };
    }

    // ⚠ 청중은 세션이 선 채널을 보므로, 그 채널이 다른 프로젝트여도 공개 여부를 알 수 있게 명부 전체로 잰다. 파일을 보는 공간은 주인 공간과 공유받은
    //    공간 모두다. 도메인의 「묻기」(`ask`)는 물을 길이 없어 거절과 같다(DM 과 함께 걷었다, 2026-11-17)
    const verdict = granted.caller.audience === undefined ? "covered" : fileWriteVerdict(granted.caller.audience, granted.file, granted.roster);

    if (verdict !== "covered")
    {
        return { kind: "denied", wider: true };
    }

    const link = linkChange(change);

    if (link !== undefined && !link.ok)
    {
        return { kind: "invalid", reason: link.reason };
    }

    const bytes = link?.ok === true ? textBytes(linkText(link.link)) : typeof change.content === "string" ? textBytes(change.content) : change.content;
    const mediaType = link === undefined ? change.mediaType ?? guessMediaType(change) : LINK_MEDIA_TYPE;

    if (!validDrivePath(change.path) || (bytes !== null && bytes.length > DRIVE_FILE_LIMIT) || !validMediaType(mediaType))
    {
        return { kind: "invalid" };
    }

    const space = await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope, createdAt: now.toISOString() });

    if (space === undefined)
    {
        return undefined;
    }

    return { kind: "judged", write: { scope, spaceId: space.id, path: change.path, bytes, mediaType, ...(change.baseVersion === undefined ? {} : { baseVersion: change.baseVersion }), granted } };
};

/**
 * 파일 하나를 새 버전으로 쓴다. 읽지 못하는 파일은 `undefined`, 읽기만 하는 파일은 `denied`, 그 파일을 보는 공간 가운데 지금 대화의 청중보다 넓은
 * 공간이 있으면 `denied` · `wider`, 쓸 수 없는 경로 · 4MB 를 넘는 내용 · 모양이 아닌 형식은 `invalid` 다. 판정은 `judgeDriveWrite` 다.
 * Higgs 에 둔 공간인데 Higgs 에 닿지 않으면 `unavailable` 이다(쓴 것이 없다).
 */
export const writeDriveFile = async (scope: SpaceScope, change: DriveChange, by: DriveCaller, config: KernelConfig, now: Date = new Date()): Promise<DriveWrite | undefined> =>
{
    const judged = await judgeDriveWrite(scope, change, by, config, now);

    if (judged?.kind !== "judged")
    {
        return judged;
    }

    const { write } = judged;
    // ⚠ Higgs 에 둔 공간이어도 판정은 위의 파일 단위 판정 하나다. 바이트 층이 판정을 지난 이 파일만 Higgs 에 넣는다(INV-AGENT-01, `higgs-drive.ts` 의 `JUDGED_WRITE`)
    // ⚠ Higgs 에 닿지 않으면 던지지 않고 `unavailable` 로 답한다. 부르는 쪽(창구 · 도구 · 정리기)이 그 답을 알리거나 다음에 다시 쓴다
    const outcome = await writeSpaceFile(write.spaceId, { path: write.path, bytes: write.bytes, mediaType: write.mediaType, ...(write.baseVersion === undefined ? {} : { baseVersion: write.baseVersion }) }, write.granted.caller.author, config, now)
        .catch((error: unknown) =>
        {
            if (error instanceof HiggsUnavailable)
            {
                console.error(`[kernel] 드라이브에 쓰지 못했어요. Higgs 에 닿지 않아요(${write.path})`, error.message);

                return "unavailable" as const;
            }

            throw error;
        });

    switch (outcome)
    {
        case undefined:
            return undefined;
        case "unavailable":
            return { kind: "unavailable" };
        case "unchanged":
        case "conflict":
            return { kind: outcome };
        default:
            // ⚠ 사람이 팀 · 프로젝트 공간에 올린 글 파일은 메모리의 날것으로 쌓는다(2026-11-06). 쌓지 못해도 쓰기는 끝난 것이다
            await captureUpload(scope, outcome, write.mediaType, config, now).catch((error: unknown) => console.error(`[kernel] 올린 파일을 메모리의 날것으로 쌓지 못했어요(${write.path})`, error));

            return { kind: "written", version: outcome };
    }
};
