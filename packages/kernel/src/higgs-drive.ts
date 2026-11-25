import { randomUUID } from "node:crypto";

import {
    bodyMediaType,
    DRIVE_FILE_LIMIT,
    frontmatterOf,
    fromHiggsPath,
    higgsAccess,
    higgsDriveName,
    indexPlan,
    isMemoryFile,
    mediaTypeOf,
    nextMeta,
    toHiggsPath,
    validDrivePath,
    type DriveFileMeta,
    type FileAuthor,
    type FileVersion,
    type HiggsBody,
    type SpaceScope,
} from "@os-playground/agents";

import { type KernelConfig } from "./config";
import { fullRoster, resolve, type DriveCaller } from "./drive-access";
import type { SpaceFileChange } from "./drive-bytes";
import { HiggsUnavailable, sha256, type HiggsAccessLevel, type HiggsAuthor, type HiggsFile, type HiggsSession, type HiggsSpaces } from "./higgs";

/**
 * Higgs 에 둔 프로젝트 공간(2026-11-25, `docs/decisions/2026-11-25-프로젝트-공간을-Higgs-에-둔다.md`). 바이트와 이력은 Higgs 가 갖고, 드라이브의 줄(`drive_file` ·
 * `drive_file_version`)은 Higgs main 에서 만든 색인이다. 이 파일은 공간을 그 Higgs 드라이브로 찾고(`higgsPlaceOf`), 색인을 main 에 맞추고
 * (`reconcileIndex`), 버전의 바이트를 그 commit 에서 읽는다(`higgsBytes`).
 *
 * ⚠ **드라이브 이름은 서버의 값으로만 짓는다**. 조직은 설정의 `tenantId`, 프로젝트는 그 조직의 DB 줄이다. 들어온 번호가 그 조직의 프로젝트가 아니면
 *    native 로 답하고, native 의 판정이 없는 것으로 막는다. 남의 조직의 드라이브 이름은 지을 길이 없다.
 * ⚠ **Higgs 프로젝트는 native 로 내려가지 않는다**. 배포에서 Higgs 를 걷었으면 그 공간은 `unreachable` 이고, 쓰기는 `HiggsUnavailable` 로 멈춘다.
 *    두 곳에 쓰이지 않게 한다.
 * ⚠ **색인은 head tree 와 색인을 견주어 맞춘다**. 경로로 upsert 해 `file_id` 를 지키고(공유가 cascade 로 지워지지 않는다), main 에 없는 경로만
 *    삭제 버전으로 뺀다. 두 번 불러도 같고, commit 뒤 색인 전에 멈췄어도 다음 맞추기가 따라잡는다. 커서(`indexedCommit`)는 비교 후 교체로 바꾼다.
 * ⚠ 판정하지 않는다. 판정은 드라이브 API(`drive.ts`)가 파일마다 먼저 하고, 그 판정을 지난 쓰기만 쓰기 세션(`JUDGED_WRITE`)으로 넣는다(INV-AGENT-01).
 */

/** 공간이 사는 자리. `unreachable` 은 Higgs 에 선 프로젝트인데 배포에 Higgs 가 없거나 이름을 짓지 못한 때다 */
export type HiggsPlace =
    | { readonly kind: "native" }
    | HiggsReady
    | { readonly kind: "unreachable"; readonly projectId: string };

export interface HiggsReady
{
    readonly kind: "higgs";
    readonly scope: SpaceScope;
    readonly drive: string;
    readonly spaces: HiggsSpaces;
}

const NATIVE: HiggsPlace = { kind: "native" };

/** 공간 하나가 사는 자리. 그 조직의 프로젝트이고 그 줄이 `higgs` 일 때만 Higgs 다 */
export const higgsPlaceOf = async (scope: SpaceScope, config: KernelConfig): Promise<HiggsPlace> =>
{
    if (scope.kind !== "project")
    {
        return NATIVE;
    }

    const project = await config.store.getProject(config.tenantId, scope.projectId);

    if (project?.driveBackend !== "higgs")
    {
        return NATIVE;
    }

    const drive = config.higgs === undefined ? undefined : higgsDriveName({ prefix: config.higgs.prefix, tenantId: config.tenantId, projectId: project.id });

    return config.higgs === undefined || drive === undefined ? { kind: "unreachable", projectId: project.id } : { kind: "higgs", scope: { kind: "project", projectId: project.id }, drive, spaces: config.higgs.spaces };
};

/**
 * 드라이브 API 가 그 공간에서 쓸 경로. Higgs 에 둔 공간이면 NFC 로 맞춘다. Higgs 는 정규화하지 않으므로, 색인 · Higgs 의 경로를 늘 NFC 로 두어 NFD 로 쓴
 * 이름과 NFC 로 읽는 이름이 같은 색인 줄 · 같은 Higgs 파일을 가리키게 한다. native 공간은 받은 그대로다(옛 파일의 경로를 바꾸지 않는다).
 */
export const higgsPathOf = async (scope: SpaceScope, path: string, config: KernelConfig): Promise<string> =>
{
    const nfc = path.normalize("NFC");

    return nfc === path || (await higgsPlaceOf(scope, config)).kind === "native" ? path : nfc;
};

/**
 * 공간의 번호로 그 자리를 찾는다. 바이트 층(`drive-bytes.ts`)은 공간의 번호만 들고 있어 이 길을 쓴다. 그 조직의 공간 줄을 번호로 읽어 그 범위로 찾는다.
 *
 * ⚠ 모듈 스코프에 공간 → 프로젝트를 담아 두지 않는다. 서버의 상태가 요청 사이에 남지 않게 늘 DB 에서 읽는다(`.claude/rules/next-react.md`).
 */
export const higgsPlaceOfSpace = async (spaceId: string, config: KernelConfig): Promise<HiggsPlace> =>
{
    const space = await config.store.getSpaceById(config.tenantId, spaceId);

    return space === undefined ? NATIVE : higgsPlaceOf(space.scope, config);
};

/** Higgs 에 닿을 수 있는 자리. 걷은 배포의 Higgs 프로젝트면 멈춘다(native 로 내려가지 않는다) */
export const reachable = (place: HiggsPlace): HiggsReady | undefined =>
{
    if (place.kind === "unreachable")
    {
        throw new HiggsUnavailable(`이 프로젝트의 드라이브는 Higgs 에 있는데 배포에 Higgs 가 없어요(${place.projectId})`);
    }

    return place.kind === "higgs" ? place : undefined;
};

/**
 * 판정을 지난 쓰기가 여는 Higgs 세션의 접근(INV-AGENT-01). 늘 `read_write` 다.
 *
 * ⚠ 쓰기의 판정은 파일마다 드라이브 API 가 이미 했다(`fileAccess` 의 `canEditFile` · 청중). 「고치기」로 공유받아 그 파일 하나만 고칠 수 있는 이도 공간에는
 *    `read` 지만, 그 파일을 쓰려면 쓰기 세션이 있어야 한다. 그래도 넓어지지 않는 까닭은 둘이다. 세션의 토큰은 서버만 쥐고 실행기 · 모델에 가지 않으며,
 *    커널은 그 세션에 판정을 지난 파일만 넣는다. 공간 전체의 접근(목록 · 받기)은 도메인의 `higgsAccess` 하나가 정한다.
 */
export const JUDGED_WRITE: HiggsAccessLevel = "read_write";

/** 버전의 쓴 이를 Higgs commit 의 쓴 이로. 에이전트 · 사람이 아니면 시스템이다 */
export const higgsAuthorOf = (author: FileAuthor): HiggsAuthor =>
{
    switch (author.type)
    {
        case "session_actor":
            return { actor: `agent:${author.instanceId}` };
        case "user_actor":
            return { actor: `person:${author.userId}` };
        case "compiler_actor":
            return { actor: author.instanceId === undefined ? "system" : `agent:${author.instanceId}` };
        case "app_actor":
        case "system_actor":
            return { actor: "system" };
    }
};

/** 이 서버가 쓰지 않은 변경의 쓴 이. 맞추기를 부른 이의 이름으로 적지 않는다 */
export const SYSTEM_AUTHOR: FileAuthor = { type: "system_actor" };

const SYSTEM: HiggsAuthor = { actor: "system" };

/** 읽기 세션을 연다. 지난 commit 이 main 에서 닿지 않으면 `undefined` 다 */
export const readSession = async (place: HiggsReady, base?: string): Promise<HiggsSession | undefined> =>
    place.spaces.open({ drive: place.drive, access: "read", author: SYSTEM, ...(base === undefined ? {} : { base }) });

/** 메모리 파일이면 frontmatter 의 name · description. `drive-bytes.ts` 의 `memoryMetaOf` 와 같은 규칙이다 */
const memoryMeta = (path: string, bytes: Uint8Array): DriveFileMeta | undefined =>
    isMemoryFile(path) ? (frontmatterOf(new TextDecoder().decode(bytes)) ?? {}) : undefined;

/** 맞추기가 새 버전의 줄에 적을 것. 이 부름이 Higgs 에 쓴 파일(`written`)이 있으면 그 쓴 이와 쓴 쪽이 정한 형식(경로 → 형식)이다 */
export interface IndexHint
{
    readonly written?: { readonly author: FileAuthor; readonly mediaTypes: ReadonlyMap<string, string> };
}

/** 맞추기를 거듭하는 위 끝. 커서를 남이 먼저 바꿨으면 새 head 로 다시 맞춘다 */
const ROUNDS = 3;

/**
 * 공간의 색인을 Higgs main 에 맞추고 맞춘 commit 을 돌려준다. 공간이 서지 않았으면 `undefined` 다. Higgs 에 닿지 않으면 `HiggsUnavailable` 이다.
 *
 * ⚠ 새 버전의 쓴 이는 이 부름이 쓴 파일(`hint.written`)만 그 쓴 이고, 나머지는 시스템(`SYSTEM_AUTHOR`)이다. 바깥에서 Higgs 에 쓴 변경을 맞추기를 부른
 *    이의 이름으로 적지 않는다. 메모리를 실을 때 그 버전을 가려내는 표지다(`memory-context.ts` 의 `memoryIndex`).
 * ⚠ 드라이브의 판정을 지나지 않은 파일이라 경로(`validDrivePath`)와 크기(`DRIVE_FILE_LIMIT`)는 여기서 다시 본다. 어긋난 파일은 색인에 넣지 않고 서버 기록에만
 *    남긴다. 넣다가 던지면 맞추기가 영영 멈추기 때문이다.
 * ⚠ 형식은 쓴 쪽이 정한 것, 없으면 지금 줄의 형식, 그것도 없으면 경로의 확장자다.
 */
export const reconcileIndex = async (place: HiggsReady, hint: IndexHint, config: KernelConfig, now: Date = new Date()): Promise<string | undefined> =>
{
    for (let round = 0; round < ROUNDS; round += 1)
    {
        const space = await config.store.getSpace(config.tenantId, place.scope);

        if (space === undefined)
        {
            return undefined;
        }

        const session = await readSession(place);

        if (session === undefined)
        {
            throw new HiggsUnavailable("Higgs 가 세션을 열지 않았어요");
        }

        if (space.indexedCommit === session.base)
        {
            return session.base;
        }

        const head = await place.spaces.tree(session);
        const rows = await Promise.all((await config.store.listDriveFiles(config.tenantId, space.id)).map((entry) => config.store.readDriveFile(config.tenantId, space.id, entry.path)));
        const current = new Map(rows.flatMap((row) => (row === undefined ? [] : [[row.path, row] as const])));
        const plan = indexPlan([...current.values()].map((row) => ({ path: row.path, hash: row.body.kind === "higgs" ? row.body.hash : undefined })), head);
        // ⚠ 경로는 색인의 경로(NFC)로 찾는다. 같은 이름이 NFC 와 NFD 로 함께 있으면 NFC 로 쓴 파일이다(`indexPlan` 과 같다)
        const files = new Map<string, HiggsFile>();

        for (const file of head)
        {
            const path = fromHiggsPath(file.path);

            if (path !== undefined && (!files.has(path) || file.path === file.path.normalize("NFC")))
            {
                files.set(path, file);
            }
        }

        const authorOf = (path: string): FileAuthor => (hint.written?.mediaTypes.has(path) === true ? hint.written.author : SYSTEM_AUTHOR);

        for (const file of plan.upsert)
        {
            if (!validDrivePath(file.path) || file.size > DRIVE_FILE_LIMIT)
            {
                console.error(`[kernel] 드라이브의 규칙에 맞지 않는 Higgs 파일을 색인에 넣지 않았어요(${place.drive}: ${file.path}, ${file.size}바이트)`);
                continue;
            }

            const full: HiggsFile | undefined = files.get(file.path);
            const before = current.get(file.path);
            const mediaType = hint.written?.mediaTypes.get(file.path) ?? (before === undefined ? mediaTypeOf(file.path, "application/octet-stream") : bodyMediaType(before.body, file.path));
            const written = full === undefined || !isMemoryFile(file.path) ? undefined : memoryMeta(file.path, await place.spaces.read(session, full));
            const meta = written === undefined ? undefined : nextMeta(before?.meta, written);
            const body: HiggsBody = { kind: "higgs", commit: session.base, hash: file.hash, size: file.size, mediaType };

            await config.store.writeDriveFile(config.tenantId, space.id, {
                id: randomUUID(),
                fileId: before?.fileId ?? randomUUID(),
                path: file.path,
                blob: body,
                author: authorOf(file.path),
                now: now.toISOString(),
                ...(meta === undefined ? {} : { meta }),
            });
        }

        for (const path of plan.remove)
        {
            await config.store.writeDriveFile(config.tenantId, space.id, { id: randomUUID(), fileId: current.get(path)?.fileId ?? randomUUID(), path, blob: null, author: authorOf(path), now: now.toISOString() });
        }

        if (await config.store.setIndexedCommit(config.tenantId, space.id, space.indexedCommit, session.base))
        {
            return session.base;
        }
    }

    throw new HiggsUnavailable("드라이브의 색인을 Higgs 에 맞추지 못했어요");
};

/**
 * 받기 전에 그 공간의 색인을 Higgs main 에 맞춘다. 다른 곳에서 Higgs 에 쓴 변경도 목록에 서게 한다. 색인이 이미 main 이면 tree 를 읽지 않고, 뒤처졌으면
 * tree 를 한 번 읽는다.
 *
 * ⚠ 공간 전체의 접근은 도메인의 `higgsAccess` 하나로 판정한다. 부른 쪽이 그 공간에 닿지 않으면(`none`) 맞추지 않는다(INV-AGENT-01).
 * ⚠ 이 부름은 쓰지 않으므로 따라잡은 버전의 쓴 이는 시스템이다(`reconcileIndex`). Higgs 에 닿지 않으면 맞추지 않고 지금의 색인으로 답한다.
 */
export const catchUpSpace = async (scope: SpaceScope, by: DriveCaller, config: KernelConfig): Promise<void> =>
{
    const place = await higgsPlaceOf(scope, config);

    if (place.kind !== "higgs")
    {
        return;
    }

    const [caller, roster] = await Promise.all([resolve(by, config), fullRoster(config)]);

    if (caller === undefined || caller.actor.type === "compiler" || higgsAccess(roster, caller.actor, scope, caller.audience) === "none")
    {
        return;
    }

    await reconcileIndex(place, {}, config).catch((error: unknown) =>
        console.error(`[kernel] 받기 전에 드라이브의 색인을 Higgs 에 맞추지 못했어요(${place.drive})`, error instanceof Error ? error.message : error));
};

/**
 * Higgs 에 둔 버전 하나의 바이트. 그 버전의 commit 에 읽기 세션을 열어 같은 해시의 파일을 읽는다. 옛 버전도 이 길로 읽는다.
 * 그 commit 이 main 에서 닿지 않거나 그 해시의 파일이 없으면 `undefined` 다. Higgs 에 닿지 않으면 `HiggsUnavailable` 이다.
 */
export const higgsBytes = async (spaceId: string, path: string, body: HiggsBody, config: KernelConfig): Promise<Uint8Array | undefined> =>
{
    const place = reachable(await higgsPlaceOfSpace(spaceId, config));
    const session = place === undefined ? undefined : await readSession(place, body.commit);

    if (place === undefined || session === undefined)
    {
        return undefined;
    }

    const tree = await place.spaces.tree(session);
    const file = tree.find((each) => each.path === toHiggsPath(path) && each.hash === body.hash) ?? tree.find((each) => each.hash === body.hash);

    return file === undefined ? undefined : place.spaces.read(session, file);
};

/** 드라이브 쓰기 하나의 commit 글 */
const WRITE_MESSAGE = "드라이브 쓰기";

/**
 * 기준 버전이 가리키는 Higgs commit. 기준 버전을 주지 않았으면 main(`undefined`)이고, 처음 쓰는 파일(0)인데 이미 있거나 기준 버전이 지금 파일의
 * 내력에 없으면 `conflict` 다.
 */
const baseOf = async (spaceId: string, change: SpaceFileChange, config: KernelConfig): Promise<{ readonly base?: string } | "conflict"> =>
{
    if (change.baseVersion === undefined)
    {
        return {};
    }

    const current = await config.store.readDriveFile(config.tenantId, spaceId, change.path);

    if (change.baseVersion === 0)
    {
        return current === undefined ? {} : "conflict";
    }

    const row = current === undefined ? undefined : (await config.store.driveFileVersions(config.tenantId, spaceId, change.path)).find((each) => each.version === change.baseVersion);

    if (row?.body === null || row === undefined || current === undefined)
    {
        return "conflict";
    }

    // ⚠ Higgs 로 옮기기 전의 몸이면 지난 commit 이 없다. native 처럼 지금 버전과 견준다
    if (row.body.kind !== "higgs")
    {
        return current.version === change.baseVersion ? {} : "conflict";
    }

    return { base: row.body.commit };
};

/**
 * Higgs 에 둔 공간에 파일 하나를 쓴다(commit 하나). 드라이브 쓰기(`writeSpaceFile`)와 같은 답이다: 색인의 새 버전 · `unchanged` · `conflict`.
 *
 * ⚠ 세션은 기준 버전의 commit 에 연다. 그사이 다른 파일의 변경은 Higgs 가 합치고, 같은 파일이 바뀌었으면 `conflict` 다.
 * ⚠ commit 한 뒤 색인을 맞추고 그 경로의 마지막 버전을 돌려준다. 맞추기 전에 멈췄어도 다음 맞추기가 따라잡는다.
 * ⚠ 세션은 쓰기(`JUDGED_WRITE`)로 연다. 드라이브 API 가 그 파일의 쓰기를 판정했고, 커널이 스스로 쓰는 길은 판정 없이 쓴다(INV-AGENT-01).
 */
export const writeHiggsFile = async (
    place: HiggsReady,
    spaceId: string,
    change: SpaceFileChange,
    author: FileAuthor,
    config: KernelConfig,
    now: Date,
): Promise<FileVersion | "unchanged" | "conflict" | undefined> =>
{
    const based = await baseOf(spaceId, change, config);

    if (based === "conflict")
    {
        return "conflict";
    }

    const current = await config.store.readDriveFile(config.tenantId, spaceId, change.path);

    if (change.bytes === null ? current === undefined : current?.body.kind === "higgs" && current.body.hash === sha256(change.bytes) && current.mediaType === change.mediaType && (change.baseVersion === undefined || change.baseVersion === current.version))
    {
        return "unchanged";
    }

    const session = await place.spaces.open({ drive: place.drive, access: JUDGED_WRITE, author: higgsAuthorOf(author), ...based });

    if (session === undefined)
    {
        return "conflict";
    }

    // ⚠ 처음 쓰는 파일인데 main 에 이미 있으면(색인이 뒤처졌다) 덮지 않는다. 색인을 맞추고 어긋났다고 답한다
    if (change.baseVersion === 0 && (await place.spaces.tree(session)).some((file) => file.path === toHiggsPath(change.path)))
    {
        await reconcileIndex(place, {}, config, now);

        return "conflict";
    }

    const put = change.bytes === null ? { op: "delete" as const, path: toHiggsPath(change.path) } : await place.spaces.put(session, toHiggsPath(change.path), change.bytes);
    const outcome = await place.spaces.commit(session, [put], WRITE_MESSAGE);

    switch (outcome.outcome)
    {
        case "unchanged":
            return "unchanged";
        case "conflicted":
        case "requested":
            return "conflict";
        case "committed":
            await reconcileIndex(place, { written: { author, mediaTypes: new Map([[change.path, change.mediaType]]) } }, config, now);

            return (await config.store.driveFileVersions(config.tenantId, spaceId, change.path)).at(-1);
    }
};
