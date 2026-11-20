import {
    audienceOf,
    audienceSeesSpace,
    audienceCoversFile,
    audienceCoversSpace,
    canEditFile,
    canRead,
    canReadFile,
    canWrite,
    compilerReads,
    compilerWrites,
    hirersOf,
    managedInstanceIds,
    MEMORY_PROFILE,
    type Actor,
    type Audience,
    type CompilerScope,
    type FileAuthor,
    type FilePlacement,
    type Project,
    type Roster,
    type SpaceScope,
} from "@os-playground/agents";

import { seatOf } from "./access";
import { type KernelConfig } from "./config";

/**
 * 드라이브 API 의 문(`drive.ts` 가 쓴다). 호출한 이를 판정받는 쪽(사람 · 고용한 에이전트)과 버전에 적을 쓴 이로 옮기고, 판정에 쓸 명부를 DB 에서 읽어
 * 공간 하나(`access`) · 파일 하나(`fileAccess`)를 판정한다. 판정 자체는 도메인의 `canRead` · `canWrite` · `canReadFile` · `canEditFile` 이다.
 *
 * ⚠ 파일 하나를 읽고 쓰는 길은 `fileAccess` 를 지난다. 공유받은 공간 · 그 대화의 청중 · 주인 공간인지가 여기서 함께 걸린다.
 */
/**
 * 드라이브를 호출한 이. 창의 사람이거나, 고용한 에이전트가 연 세션이거나, 그 세션에서 호출된 앱이다.
 *
 * ⚠ 앱(`app_actor`)은 앱을 호출한 세션의 고용한 에이전트 자격으로 판정받는다. 그 고용한 에이전트가 읽고 쓰지 못하는 공간은 앱도 읽고 쓰지 못하고, 버전의 쓴
 *    이는 앱이다. `drive.read` · `drive.write` 의 동의는 그 앞에서 앱 API(`app-api.ts`)가 판정한다.
 */
export type DriveCaller =
    | { readonly type: "user_actor"; readonly userId: string }
    | { readonly type: "session_actor"; readonly sessionId: string }
    | { readonly type: "app_actor"; readonly appId: string; readonly sessionId: string }
    /**
     * 백그라운드 정리기(2026-11-06). 날것 하나를 정리하는 동안만 그 날것의 고용한 에이전트와 청중으로 호출한다. 메모리 폴더만 읽고 쓰고, 판정은 도메인의
     * `compilerReads` · `compilerWrites` 하나다. 공유받은 파일은 보지 않는다
     */
    | { readonly type: "compiler_actor"; readonly captureId: string; readonly alsoCaptureIds?: ReadonlyArray<string>; readonly compiler: CompilerScope };

export interface Caller
{
    /** 판정받는 쪽. 정리기는 명부의 사람 · 고용한 에이전트가 아니라 날것의 고용한 에이전트와 청중(`compiler`)으로 판정받는다 */
    readonly actor: Actor | { readonly type: "compiler"; readonly compiler: CompilerScope };
    readonly author: FileAuthor;
    /** 세션의 이름으로 호출했으면 그 세션의 청중. 사람이 창에서 호출하면 없다 */
    readonly audience?: Audience;
}

/** 호출한 이를 판정받는 쪽과 버전에 적을 쓴 이로 옮긴다. 고용한 에이전트 없이 연 세션과 없는 세션(과 그 세션에서 호출된 앱)은 `undefined` 다 */
export const resolve = async (by: DriveCaller, config: KernelConfig): Promise<Caller | undefined> =>
{
    if (by.type === "user_actor")
    {
        return { actor: { type: "user", userId: by.userId }, author: by };
    }

    if (by.type === "compiler_actor")
    {
        return { actor: { type: "compiler", compiler: by.compiler }, author: { type: "compiler_actor", captureId: by.captureId, ...(by.compiler.instanceId === undefined ? {} : { instanceId: by.compiler.instanceId }), ...(by.alsoCaptureIds === undefined || by.alsoCaptureIds.length === 0 ? {} : { alsoCaptureIds: by.alsoCaptureIds }) } };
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
    };
};

/** 호출한 이가 그 공간을 읽는가. 세션이면 그 세션의 청중이 함께 볼 수 있어야 한다 */
export const reads = (roster: Roster, caller: Caller, scope: SpaceScope): boolean =>
    caller.actor.type === "compiler"
        ? compilerReads(roster, caller.actor.compiler, scope, "memory/MEMORY.md")
        : canRead(roster, caller.actor, scope) && (caller.audience === undefined || audienceSeesSpace(caller.audience, scope, roster));

/** 세션이 호출하면 그 공간이 지금 대화의 청중보다 넓지 않은가. 사람이 창에서 호출하면 늘 그렇다 */
export const covers = (roster: Roster, caller: Caller, scope: SpaceScope): boolean => caller.audience === undefined || audienceCoversSpace(caller.audience, scope, roster);

/**
 * 판정에 쓸 조직의 명부. 프로젝트 공간이면 그 프로젝트 하나만 싣는다. 하모니의 내부 줄(`managedInstanceIds`)은 늘 싣는다. 하모니에게는 에이전트 공간이 없어
 * 그 공간을 주인으로 삼거나 공유받은 파일이 어느 공간의 판정에서도 읽히지 않아야 한다(2026-11-19).
 */
const rosterFor = async (scope: SpaceScope, config: KernelConfig): Promise<Roster> =>
{
    const [members, instances, teams, project, agents] = await Promise.all([
        config.store.listMembers(config.tenantId),
        config.store.listAgentInstances(config.tenantId),
        config.store.listTeams(config.tenantId),
        scope.kind === "project" ? config.store.getProject(config.tenantId, scope.projectId) : Promise.resolve(undefined),
        config.store.listAgents(config.tenantId),
    ]);

    return { members, instanceIds: instances.map((instance) => instance.id), managedInstanceIds: managedInstanceIds(instances, agents), hirers: hirersOf(instances), teams, projects: project === undefined ? [] : [project] };
};

/** 조직의 명부 전체. 팀과 프로젝트를 모두 싣고, 이름을 읽을 수 있게 프로젝트의 행을 그대로 든다 */
export const fullRoster = async (config: KernelConfig): Promise<Roster & { readonly rows: ReadonlyArray<Project> }> =>
{
    const [members, instances, teams, projects, agents] = await Promise.all([
        config.store.listMembers(config.tenantId),
        config.store.listAgentInstances(config.tenantId),
        config.store.listTeams(config.tenantId),
        config.store.listProjects(config.tenantId),
        config.store.listAgents(config.tenantId),
    ]);

    return { members, instanceIds: instances.map((instance) => instance.id), managedInstanceIds: managedInstanceIds(instances, agents), hirers: hirersOf(instances), teams, projects, rows: projects };
};

interface Access
{
    readonly caller: Caller;
    readonly writable: boolean;
}

/** 읽을 수 있으면 호출한 이와 쓸 수 있는지를, 읽지 못하면 `undefined` 를 돌려준다 */
export const access = async (scope: SpaceScope, by: DriveCaller, config: KernelConfig): Promise<Access | undefined> =>
{
    const [caller, roster] = await Promise.all([resolve(by, config), rosterFor(scope, config)]);

    if (caller === undefined || !reads(roster, caller, scope))
    {
        return undefined;
    }

    // ⚠ 정리기의 쓰기는 파일마다 판정한다(`fileAccess`). 공간 하나로는 쓸 수 있다고 싣지 않는다
    return { caller, writable: caller.actor.type === "compiler" ? false : canWrite(roster, caller.actor, scope) };
};

/** 판정에 쓸 파일 하나의 자리. 주인 공간이 아직 서지 않았거나 지금 파일이 없으면(새 파일 · 삭제한 파일) 공유가 없다 */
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

export interface FileAccess
{
    readonly caller: Caller;
    readonly roster: Roster & { readonly rows: ReadonlyArray<Project> };
    readonly spaceId: string | undefined;
    readonly file: FilePlacement;
    /** 그 파일의 새 버전을 쓸 수 있는가. 주인 공간이나 「고치기」로 공유받은 공간에 쓸 수 있다 */
    readonly writable: boolean;
    /** 주인 공간에 쓸 수 있는가. 새 파일을 만들고 삭제하는 것은 주인 공간의 몫이다 */
    readonly owned: boolean;
}

/** 그 파일을 읽을 수 있으면 호출한 이와 판정의 재료를, 읽지 못하면 `undefined` 를 돌려준다 */
export const fileAccess = async (scope: SpaceScope, path: string, by: DriveCaller, config: KernelConfig): Promise<FileAccess | undefined> =>
{
    const [caller, roster, placed] = await Promise.all([resolve(by, config), fullRoster(config), placementOf(scope, path, config)]);

    if (caller?.actor.type === "compiler")
    {
        // ⚠ 공유한 파일이면 공유받은 공간도 그 날것의 청중이 덮어야 쓴다. 비공개 채널의 메모리를 넓은 공간에 공유했으면 정리기가 그 파일을 고치지 않는다
        const writes = compilerWrites(roster, caller.actor.compiler, scope, path) && audienceCoversFile(caller.actor.compiler.audience, placed.file, roster);

        return compilerReads(roster, caller.actor.compiler, scope, path) ? { caller, roster, spaceId: placed.spaceId, file: { owner: scope, shares: [] }, writable: writes, owned: writes } : undefined;
    }

    if (caller === undefined || !canReadFile(roster, caller.actor, placed.file, caller.audience))
    {
        return undefined;
    }

    // ⚠ 메모리의 프로필(`memory/PROFILE.md`)은 정리기가 늘 따르는 지시라 사람만 쓴다. 에이전트 · 앱이 쓰면 대화의 글이 정리기를 거쳐 다른 자리로 번진다
    const person = caller.actor.type === "user" || path !== MEMORY_PROFILE;

    return {
        caller,
        roster,
        spaceId: placed.spaceId,
        file: placed.file,
        writable: person && canEditFile(roster, caller.actor, placed.file, caller.audience),
        owned: person && canEditFile(roster, caller.actor, { owner: scope, shares: [] }, caller.audience),
    };
};
