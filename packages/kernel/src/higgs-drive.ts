import { randomUUID } from "node:crypto";

import {
    bodyMediaType,
    frontmatterOf,
    higgsDriveName,
    indexPlan,
    isMemoryFile,
    mediaTypeOf,
    nextMeta,
    toHiggsPath,
    type DriveFileMeta,
    type FileAuthor,
    type HiggsBody,
    type SpaceScope,
} from "@os-playground/agents";

import { type KernelConfig } from "./config";
import { HiggsUnavailable, type HiggsAuthor, type HiggsFile, type HiggsSession, type HiggsSpaces } from "./higgs";

/**
 * Higgs 에 둔 프로젝트 공간(2026-11-25, `docs/research/higgs-연동-계획.md`). 바이트와 이력은 Higgs 가 갖고, 드라이브의 줄(`drive_file` ·
 * `drive_file_version`)은 Higgs main 에서 만든 색인이다. 이 파일은 공간을 그 Higgs 드라이브로 찾고(`higgsPlaceOf`), 색인을 main 에 맞추고
 * (`reconcileIndex`), 버전의 바이트를 그 commit 에서 읽는다(`higgsBytes`).
 *
 * ⚠ **드라이브 이름은 서버의 값으로만 짓는다**. 조직은 설정의 `tenantId`, 프로젝트는 그 조직의 DB 줄이다. 들어온 번호가 그 조직의 프로젝트가 아니면
 *    native 로 답하고, native 의 판정이 없는 것으로 막는다. 남의 조직의 드라이브 이름은 지을 길이 없다.
 * ⚠ **Higgs 프로젝트는 native 로 내려가지 않는다**. 배포에서 Higgs 를 걷었으면 그 공간은 `unreachable` 이고, 쓰기는 `HiggsUnavailable` 로 멈춘다.
 *    두 곳에 쓰이지 않게 한다.
 * ⚠ **색인은 head tree 와 색인을 견주어 맞춘다**. 경로로 upsert 해 `file_id` 를 지키고(공유가 cascade 로 지워지지 않는다), main 에 없는 경로만
 *    삭제 버전으로 뺀다. 두 번 불러도 같고, commit 뒤 색인 전에 멈췄어도 다음 맞추기가 따라잡는다. 커서(`indexedCommit`)는 비교 후 교체로 바꾼다.
 * ⚠ 판정하지 않는다. 판정은 드라이브 API(`drive.ts`)가 먼저 하고, 세션의 접근 수준은 도메인의 `higgsAccess` 가 정해 넘긴다(INV-AGENT-01).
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

// ⚠ 공간의 번호 → 그 공간의 프로젝트. 공간은 범위를 옮기지 않아 한 번 찾으면 바뀌지 않는다. 조직 번호를 함께 키로 둔다
const projectOfSpace = new Map<string, string>();

/**
 * 공간의 번호로 그 자리를 찾는다. 바이트 층(`drive-bytes.ts`)은 공간의 번호만 들고 있어 이 길을 쓴다. 조직의 Higgs 프로젝트 가운데 그 공간을 찾는다
 */
export const higgsPlaceOfSpace = async (spaceId: string, config: KernelConfig): Promise<HiggsPlace> =>
{
    const key = `${config.tenantId}:${spaceId}`;
    const known = projectOfSpace.get(key);

    if (known !== undefined)
    {
        return higgsPlaceOf({ kind: "project", projectId: known }, config);
    }

    for (const project of (await config.store.listProjects(config.tenantId)).filter((row) => row.driveBackend === "higgs"))
    {
        if ((await config.store.getSpace(config.tenantId, { kind: "project", projectId: project.id }))?.id === spaceId)
        {
            projectOfSpace.set(key, project.id);

            return higgsPlaceOf({ kind: "project", projectId: project.id }, config);
        }
    }

    return NATIVE;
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
            return { actor: "system" };
    }
};

const SYSTEM: HiggsAuthor = { actor: "system" };

/** 읽기 세션을 연다. 지난 commit 이 main 에서 닿지 않으면 `undefined` 다 */
export const readSession = async (place: HiggsReady, base?: string): Promise<HiggsSession | undefined> =>
    place.spaces.open({ drive: place.drive, access: "read", author: SYSTEM, ...(base === undefined ? {} : { base }) });

/** 메모리 파일이면 frontmatter 의 name · description. `drive-bytes.ts` 의 `memoryMetaOf` 와 같은 규칙이다 */
const memoryMeta = (path: string, bytes: Uint8Array): DriveFileMeta | undefined =>
    isMemoryFile(path) ? (frontmatterOf(new TextDecoder().decode(bytes)) ?? {}) : undefined;

/** 맞추기가 새 버전의 줄에 적을 것. 이 commit 을 쓴 이와, 쓴 쪽이 정한 형식(경로 → 형식)이다 */
export interface IndexHint
{
    readonly author: FileAuthor;
    readonly mediaTypes?: ReadonlyMap<string, string>;
}

/** 맞추기를 거듭하는 위 끝. 커서를 남이 먼저 바꿨으면 새 head 로 다시 맞춘다 */
const ROUNDS = 3;

/**
 * 공간의 색인을 Higgs main 에 맞추고 맞춘 commit 을 돌려준다. 공간이 서지 않았으면 `undefined` 다. Higgs 에 닿지 않으면 `HiggsUnavailable` 이다.
 *
 * ⚠ 새 버전의 쓴 이는 이 맞추기를 부른 쪽이다(`hint.author`). 서버만 Higgs 에 쓰므로 다른 쓴 이의 변경은 commit 뒤 색인 전에 멈춘 것뿐이고, 그것을 따라잡는
 *    다음 맞추기가 제 이름으로 적는다.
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
        const files = new Map(head.map((file) => [file.path, file]));

        for (const file of plan.upsert)
        {
            const full: HiggsFile | undefined = files.get(toHiggsPath(file.path));
            const before = current.get(file.path);
            const mediaType = hint.mediaTypes?.get(file.path) ?? (before === undefined ? mediaTypeOf(file.path, "application/octet-stream") : bodyMediaType(before.body, file.path));
            const written = full === undefined || !isMemoryFile(file.path) ? undefined : memoryMeta(file.path, await place.spaces.read(session, full));
            const meta = written === undefined ? undefined : nextMeta(before?.meta, written);
            const body: HiggsBody = { kind: "higgs", commit: session.base, hash: file.hash, size: file.size, mediaType };

            await config.store.writeDriveFile(config.tenantId, space.id, {
                id: randomUUID(),
                fileId: before?.fileId ?? randomUUID(),
                path: file.path,
                blob: body,
                author: hint.author,
                now: now.toISOString(),
                ...(meta === undefined ? {} : { meta }),
            });
        }

        for (const path of plan.remove)
        {
            await config.store.writeDriveFile(config.tenantId, space.id, { id: randomUUID(), fileId: current.get(path)?.fileId ?? randomUUID(), path, blob: null, author: hint.author, now: now.toISOString() });
        }

        if (await config.store.setIndexedCommit(config.tenantId, space.id, space.indexedCommit, session.base))
        {
            return session.base;
        }
    }

    throw new HiggsUnavailable("드라이브의 색인을 Higgs 에 맞추지 못했어요");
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
