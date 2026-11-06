import { randomUUID } from "node:crypto";

import {
    audienceCoversFile,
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
    readableSpaces,
    SIGNED_URL_SECONDS,
    spaceWriteVerdict,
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

import { seatOf, spaceName } from "./access";
import { type KernelConfig } from "./config";
import { readSpaceFile, textBytes, textOf, writeSpaceFile, type SpaceFileRead } from "./drive-bytes";

/**
 * 서버의 드라이브 API(10단계). 조직 드라이브의 공간(공용 · 팀 · 프로젝트)을 나열하고, 파일을 읽고, 새 판을 쓰고, 내력을 본다
 * (`docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md` 3 · 4번).
 *
 * ⚠ **쓰기는 모두 여기를 지난다.** 에이전트의 샌드박스에는 공간이 읽기 전용으로 붙고, 결과는 이 API 로 쓴다. 그래서 누가 무엇을
 *    썼는지가 판에 남는다.
 * ⚠ **판정은 도메인의 `canRead` · `canWrite` 하나다.** 이 파일은 부른 이를 판정받는 쪽(사람 · 배포)으로 옮기고, 판정에 쓸 명부를
 *    장부에서 읽어 넘길 뿐이다. 세션은 그 세션을 연 배포의 자격으로 부르고, 배포 없이 연 세션은 아무 공간도 읽지 못한다.
 * ⚠ **읽지 못하는 공간은 없는 것으로 답한다(`undefined`).** 읽을 수 있지만 쓰지 못하는 공간에만 쓰기를 거절한다(`denied`).
 * ⚠ 공간은 처음 쓸 때 선다. 아직 아무도 쓰지 않은 공간은 빈 목록이다.
 * ⚠ **세션(과 그 세션에서 불린 앱)은 그 대화를 보는 사람이 볼 수 없는 공간을 꺼내지 않는다(12b).** 배포가 읽을 수 있는 공간 가운데 그
 *    세션의 청중이 함께 볼 수 있는 공간만 읽고 쓴다(`audienceSeesSpace`). 범위 밖의 공간은 없는 것으로 답한다.
 * ⚠ **세션은 지금 대화의 청중보다 넓은 공간에 쓰지 않는다(12b 의 쓰기 쪽).** 비공개 채널의 대화는 제 채널의 공간에만, DM 은 어느 공간에도
 *    쓰지 않는다(`audienceCoversSpace`). 읽을 수 있는 공간이라 없는 것이 아니라 쓰기의 거절(`denied` · `wider`)로 답하고, 목록은 쓸 수 없다고 싣는다.
 *    다만 DM 의 세션은 DM 을 연 사람이 쓸 수 있는 공간이면 그 사람이 승인 카드로 허락한 호출(`approved`)만 쓴다(2026-11-06, `spaceWriteVerdict`).
 * ⚠ **바이트는 바이트 저장소에 있고 장부는 그 자리만 든다**(`drive-bytes.ts`). 바이트를 읽는 길(내용 · 바이트 · 서명한 주소)도 모두 이 파일의
 *    판정을 먼저 지난다. 버킷은 비공개이고 서명한 주소는 판정을 지난 바로 그 부름에 60초만 산다.
 * ⚠ **파일 하나를 읽고 쓰는 판정은 파일 단위다**(공유, `docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`).
 *    주인 공간을 읽지 못해도 그 파일을 공유받은 공간 하나를 읽으면 읽고, 「고치기」로 공유받은 공간에 쓸 수 있으면 고친다(도메인의
 *    `canReadFile` · `canEditFile`). 파일의 주소는 늘 (주인 공간, 경로)이고, 공간의 목록에는 공유받은 파일이 그 표시(`shared`)와 함께 선다.
 *    새 파일을 만들거나 지우는 것은 주인 공간에 쓸 수 있는 이만 한다. 세션이 고칠 때는 그 파일을 보는 공간 모두가 지금 대화보다 넓지 않아야 한다.
 */
export type { DriveEntry, SpaceScope } from "@os-playground/agents";
export { spaceName } from "./access";

/**
 * 드라이브를 부른 이. 창의 사람이거나, 배포가 연 세션이거나, 그 세션에서 불린 앱이다.
 *
 * ⚠ 앱(`app_actor`)은 앱을 부른 세션의 배포 자격으로 판정받는다. 그 배포가 읽고 쓰지 못하는 공간은 앱도 읽고 쓰지 못하고, 판의 쓴
 *    이는 앱이다. `drive.read` · `drive.write` 의 동의는 그 앞에서 앱 API(`app-api.ts`)가 판정한다.
 */
export type DriveCaller =
    | { readonly type: "user_actor"; readonly userId: string }
    | { readonly type: "session_actor"; readonly sessionId: string; readonly approved?: true }
    | { readonly type: "app_actor"; readonly appId: string; readonly sessionId: string };

export type DriveWrite =
    | { readonly kind: "written"; readonly version: FileVersion }
    | { readonly kind: "unchanged" }
    | { readonly kind: "conflict" }
    | { readonly kind: "invalid" }
    /** 쓸 수 없는 공간이다. `wider` 면 쓸 자격은 있어도 그 공간이 지금 대화의 청중보다 넓다(12b 의 쓰기 쪽) */
    | { readonly kind: "denied"; readonly wider?: true };

interface Caller
{
    readonly actor: Actor;
    readonly author: FileAuthor;
    /** 세션의 이름으로 불렀으면 그 세션의 청중. 사람이 창에서 부르면 없다 */
    readonly audience?: Audience;
    /** DM 을 연 사람이 이 쓰기를 허락했다. 시스템 도구의 처리기가 허락의 장부에서 꺼내 싣는다. 앱의 쓰기에는 서지 않는다 */
    readonly approved?: true;
}

/** 부른 이를 판정받는 쪽과 판에 적을 쓴 이로 옮긴다. 배포 없이 연 세션과 없는 세션(과 그 세션에서 불린 앱)은 `undefined` 다 */
const resolve = async (by: DriveCaller, config: KernelConfig): Promise<Caller | undefined> =>
{
    if (by.type === "user_actor")
    {
        return { actor: { type: "user", userId: by.userId }, author: by };
    }

    const session = await config.store.getSession(config.tenantId, by.sessionId);

    if (session?.instanceId === undefined)
    {
        return undefined;
    }

    return {
        actor: { type: "instance", instanceId: session.instanceId },
        author: by.type === "app_actor" ? { type: "app_actor", appId: by.appId } : { type: "session_actor", sessionId: by.sessionId, instanceId: session.instanceId },
        audience: audienceOf(await seatOf(session, config)),
        ...(by.type === "session_actor" && by.approved === true ? { approved: true } : {}),
    };
};

/** 부른 이가 그 공간을 읽는가. 세션이면 그 세션의 청중이 함께 볼 수 있어야 한다 */
const reads = (roster: Roster, caller: Caller, scope: SpaceScope): boolean =>
    canRead(roster, caller.actor, scope) && (caller.audience === undefined || audienceSeesSpace(caller.audience, scope, roster));

/** 세션이 부르면 그 공간이 지금 대화의 청중보다 넓지 않은가. 사람이 창에서 부르면 늘 그렇다 */
const covers = (roster: Roster, caller: Caller, scope: SpaceScope): boolean => caller.audience === undefined || audienceCoversSpace(caller.audience, scope, roster);

/** 판정에 쓸 조직의 명부. 프로젝트 공간이면 그 프로젝트 하나만 싣는다 */
const rosterFor = async (scope: SpaceScope, config: KernelConfig): Promise<Roster> =>
{
    const [members, instances, teams, project] = await Promise.all([
        config.store.listMembers(config.tenantId),
        config.store.listInstances(config.tenantId),
        config.store.listTeams(config.tenantId),
        scope.kind === "project" ? config.store.getProject(config.tenantId, scope.projectId) : Promise.resolve(undefined),
    ]);

    return { members, instanceIds: instances.map((instance) => instance.id), teams, projects: project === undefined ? [] : [project] };
};

/** 조직의 명부 전체. 팀과 프로젝트를 모두 싣고, 이름을 읽을 수 있게 프로젝트의 행을 그대로 든다 */
const fullRoster = async (config: KernelConfig): Promise<Roster & { readonly rows: ReadonlyArray<Project> }> =>
{
    const [members, instances, teams, projects] = await Promise.all([
        config.store.listMembers(config.tenantId),
        config.store.listInstances(config.tenantId),
        config.store.listTeams(config.tenantId),
        config.store.listProjects(config.tenantId),
    ]);

    return { members, instanceIds: instances.map((instance) => instance.id), teams, projects, rows: projects };
};

interface Access
{
    readonly caller: Caller;
    readonly writable: boolean;
}

/** 읽을 수 있으면 부른 이와 쓸 수 있는지를, 읽지 못하면 `undefined` 를 돌려준다 */
const access = async (scope: SpaceScope, by: DriveCaller, config: KernelConfig): Promise<Access | undefined> =>
{
    const [caller, roster] = await Promise.all([resolve(by, config), rosterFor(scope, config)]);

    return caller === undefined || !reads(roster, caller, scope) ? undefined : { caller, writable: canWrite(roster, caller.actor, scope) };
};

/** 판정에 쓸 파일 하나의 자리. 주인 공간이 아직 서지 않았거나 지금 파일이 없으면(새 파일 · 지운 파일) 공유가 없다 */
interface Placed
{
    readonly spaceId: string | undefined;
    readonly file: FilePlacement;
}

const placementOf = async (scope: SpaceScope, path: string, config: KernelConfig): Promise<Placed> =>
{
    const space = await config.store.getSpace(config.tenantId, scope);
    const file = space === undefined ? undefined : await config.store.readDriveFile(config.tenantId, space.id, path);
    const shares = file === undefined ? [] : await config.store.listFileShares(config.tenantId, file.fileId);

    return { spaceId: space?.id, file: { owner: scope, shares } };
};

interface FileAccess
{
    readonly caller: Caller;
    readonly roster: Roster;
    readonly spaceId: string | undefined;
    readonly file: FilePlacement;
    /** 그 파일의 새 판을 쓸 수 있는가. 주인 공간이나 「고치기」로 공유받은 공간에 쓸 수 있다 */
    readonly writable: boolean;
    /** 주인 공간에 쓸 수 있는가. 새 파일을 만들고 지우는 것은 주인 공간의 몫이다 */
    readonly owned: boolean;
}

/** 그 파일을 읽을 수 있으면 부른 이와 판정의 재료를, 읽지 못하면 `undefined` 를 돌려준다 */
const fileAccess = async (scope: SpaceScope, path: string, by: DriveCaller, config: KernelConfig): Promise<FileAccess | undefined> =>
{
    const [caller, roster, placed] = await Promise.all([resolve(by, config), fullRoster(config), placementOf(scope, path, config)]);

    if (caller === undefined || !canReadFile(roster, caller.actor, placed.file, caller.audience))
    {
        return undefined;
    }

    return {
        caller,
        roster,
        spaceId: placed.spaceId,
        file: placed.file,
        writable: canEditFile(roster, caller.actor, placed.file, caller.audience),
        owned: canEditFile(roster, caller.actor, { owner: scope, shares: [] }, caller.audience),
    };
};

/** 부른 이가 읽을 수 있는 공간 하나. 공용 공간의 이름은 「공용」이고, 팀과 프로젝트는 그 이름이다 */
export interface SpaceSummary
{
    readonly scope: SpaceScope;
    readonly name: string;
    readonly writable: boolean;
    /** DM 의 세션이 쓰려면 DM 을 연 사람에게 먼저 묻는 공간이다(2026-11-06). 쓸 수 있는 공간으로 싣고 이 표시를 단다 */
    readonly asks?: true;
}

/**
 * 부른 이가 읽을 수 있는 공간을 공용 · 팀 · 프로젝트 차례로 돌려준다. 배포 없이 연 세션과 없는 세션은 `undefined` 다.
 *
 * ⚠ 에이전트가 드라이브 도구로 공간의 번호를 알아내는 자리다. 목록에 서는 공간과 문의 판정은 도메인의 `readableSpaces` 하나로 같다.
 * ⚠ DM 의 세션이 물으면 쓸 수 있는 공간(`asks`)도 쓸 수 있다고 싣는다. 그 세션에서 불린 앱은 승인 카드를 세우지 못하므로 쓸 수 없다고 싣는다.
 */
export const listSpaces = async (by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<SpaceSummary> | undefined> =>
{
    const [caller, roster] = await Promise.all([resolve(by, config), fullRoster(config)]);

    if (caller === undefined)
    {
        return undefined;
    }

    const asks = (scope: SpaceScope): boolean => by.type === "session_actor" && caller.audience !== undefined && spaceWriteVerdict(caller.audience, scope, roster) === "ask";

    return readableSpaces(roster, caller.actor)
        .filter(({ scope }) => reads(roster, caller, scope))
        .map(({ scope, writable }) =>
        {
            const asked = writable && asks(scope);

            return { scope, name: spaceName({ teams: roster.teams, projects: roster.rows }, scope), writable: writable && (covers(roster, caller, scope) || asked), ...(asked ? { asks: true as const } : {}) };
        });
};

/**
 * 그 세션이 그 공간에 쓰려면 DM 을 연 사람에게 물어야 하는가(2026-11-06). 세션의 배포가 쓸 수 있고, 지금 대화보다 넓으며, DM 을 연 사람이 쓸 수 있는
 * 공간이면 그 공간의 이름을, 아니면 `undefined` 를 돌려준다. 시스템 도구 `drive.write` 가 승인 카드를 세우기 전에 부른다.
 */
export const spaceToWiden = async (scope: SpaceScope, by: DriveCaller, config: KernelConfig): Promise<string | undefined> =>
{
    const granted = await access(scope, by, config);

    if (granted?.writable !== true || granted.caller.audience === undefined)
    {
        return undefined;
    }

    const roster = await fullRoster(config);

    return spaceWriteVerdict(granted.caller.audience, scope, roster) === "ask" ? spaceName({ teams: roster.teams, projects: roster.rows }, scope) : undefined;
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
    const names = { teams: roster.teams, projects: roster.rows };

    return [
        ...own,
        ...shared.filter((each) => live.has(each.share.id)).map(({ share, entry }) => ({ ...entry, shared: { owner: share.owner, name: spaceName(names, share.owner), access: share.access } })),
    ];
};

/**
 * 파일 하나를 읽은 것. 글 파일이면 그 글(`content`)을, 글이 아니거나 글로 주고받는 상한(1MB)을 넘으면 `null` 을 싣는다. 부른 이가 그 파일의 새 판을
 * 쓸 수 있는지(`writable`)도 싣는다.
 */
export interface DriveRead extends DriveEntry
{
    readonly content: string | null;
    readonly writable: boolean;
}

/** 판정을 지난 파일 하나의 바이트. 판을 주지 않으면 지금 판이다 */
const readGranted = async (granted: FileAccess | undefined, path: string, config: KernelConfig, version?: number): Promise<SpaceFileRead | undefined> =>
    granted?.spaceId === undefined ? undefined : readSpaceFile(granted.spaceId, path, config, version);

/** 파일 하나를 읽는다. 판을 주면 그 판이다. 없는 파일 · 지운 판 · 읽지 못하는 파일은 `undefined` 다 */
export const readDriveFile = async (scope: SpaceScope, path: string, by: DriveCaller, config: KernelConfig, version?: number): Promise<DriveRead | undefined> =>
{
    const granted = await fileAccess(scope, path, by, config);
    const read = await readGranted(granted, path, config, version);

    return read === undefined ? undefined : { ...read.entry, content: textOf(read), writable: granted?.writable ?? false };
};

/** 파일 하나의 바이트 그대로. 사람이 받는 창구(`/api/drive/raw`)가 쓴다 */
export const readDriveBytes = async (scope: SpaceScope, path: string, by: DriveCaller, config: KernelConfig, version?: number): Promise<SpaceFileRead | undefined> =>
    readGranted(await fileAccess(scope, path, by, config), path, config, version);

/**
 * 받는 길. 바이트 저장소가 서명한 주소를 주면(Supabase Storage) 그 주소로 보내고, 아니면(로컬) 바이트를 그대로 준다. 그림처럼 같은 출처에서
 * 보여 줘도 되는 형식만 그대로 보이고(`inline`), 나머지는 내려받게 한다.
 */
export type DriveDownload =
    | { readonly kind: "redirect"; readonly url: string }
    | { readonly kind: "bytes"; readonly bytes: Uint8Array; readonly entry: DriveEntry; readonly inline: boolean };

export const driveDownload = async (scope: SpaceScope, path: string, by: DriveCaller, config: KernelConfig, version?: number): Promise<DriveDownload | undefined> =>
{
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

/** 내력의 판 하나. 내용은 싣지 않고 크기와 형식을 싣는다. 지운 판은 크기가 0 이고 형식이 없다 */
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

export const driveFileHistory = async (scope: SpaceScope, path: string, by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<DriveVersion> | undefined> =>
{
    const granted = await fileAccess(scope, path, by, config);

    if (granted === undefined)
    {
        return undefined;
    }

    const versions = granted.spaceId === undefined ? [] : await config.store.driveFileVersions(config.tenantId, granted.spaceId, path);

    return versions.map(({ body, ...version }) => ({ ...version, size: body === null ? 0 : bodySize(body), mediaType: body === null ? null : bodyMediaType(body, path) }));
};

/**
 * 쓸 것. 내용이 `null` 이면 지운다. 글(`string`)이면 UTF-8 로, 바이트(`Uint8Array`)면 그대로 둔다. 형식을 주지 않으면 경로의 확장자로 고른다.
 * 기준 판을 주면 그 사이 남이 고친 파일은 덮지 않는다(처음 쓰는 파일은 0).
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

/**
 * 파일 하나를 새 판으로 쓴다. 읽지 못하는 파일은 `undefined`, 읽기만 하는 파일은 `denied`, 그 파일을 보는 공간 가운데 지금 대화의 청중보다 넓은
 * 공간이 있으면 `denied` · `wider`, 쓸 수 없는 경로 · 4MB 를 넘는 내용 · 모양이 아닌 형식은 `invalid` 다.
 *
 * ⚠ 「고치기」로 공유받은 이는 있는 파일의 새 판만 쓴다. 지우기는 주인 공간에 쓸 수 있는 이만 하고, 공유받은 이가 주인 공간에 새 파일을 만들려 하면
 *    그 경로에 지금 파일이 없어 공유가 없으므로 읽지 못하는 파일(`undefined`)이 된다.
 */
export const writeDriveFile = async (scope: SpaceScope, change: DriveChange, by: DriveCaller, config: KernelConfig, now: Date = new Date()): Promise<DriveWrite | undefined> =>
{
    const granted = await fileAccess(scope, change.path, by, config);

    if (granted === undefined)
    {
        return undefined;
    }

    if (!(change.content === null ? granted.owned : granted.writable))
    {
        return { kind: "denied" };
    }

    // ⚠ 청중은 세션이 선 채널을 보므로, 그 채널이 다른 프로젝트여도 공개 여부를 알 수 있게 명부 전체로 잰다. DM 은 묻는 자리에서 허락받은 호출만 쓴다.
    //    공유한 파일은 그 파일을 보는 공간(주인 공간과 공유받은 공간) 모두가 지금 대화보다 넓지 않아야 쓴다
    const verdict = granted.caller.audience === undefined
        ? "covered"
        : granted.file.shares.length === 0
            ? spaceWriteVerdict(granted.caller.audience, scope, granted.roster)
            : audienceCoversFile(granted.caller.audience, granted.file, granted.roster) ? "covered" : "wider";

    if (verdict === "wider" || (verdict === "ask" && granted.caller.approved !== true))
    {
        return { kind: "denied", wider: true };
    }

    const bytes = typeof change.content === "string" ? textBytes(change.content) : change.content;
    const mediaType = change.mediaType ?? guessMediaType(change);

    if (!validDrivePath(change.path) || (bytes !== null && bytes.length > DRIVE_FILE_LIMIT) || !validMediaType(mediaType))
    {
        return { kind: "invalid" };
    }

    const space = await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope, createdAt: now.toISOString() });

    if (space === undefined)
    {
        return undefined;
    }

    const outcome = await writeSpaceFile(space.id, { path: change.path, bytes, mediaType, ...(change.baseVersion === undefined ? {} : { baseVersion: change.baseVersion }) }, granted.caller.author, config, now);

    switch (outcome)
    {
        case undefined:
            return undefined;
        case "unchanged":
        case "conflict":
            return { kind: outcome };
        default:
            return { kind: "written", version: outcome };
    }
};
