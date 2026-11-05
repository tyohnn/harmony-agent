import { randomUUID } from "node:crypto";

import { audienceCoversSpace, audienceOf, audienceSeesSpace, canRead, canWrite, fitsDrive, readableSpaces, validDrivePath, type Actor, type Audience, type DriveEntry, type DriveFile, type FileAuthor, type FileVersion, type Project, type Roster, type SpaceScope } from "@os-playground/agents";

import { seatOf } from "./access";
import { type KernelConfig } from "./config";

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
 */
export type { DriveEntry, DriveFile, FileVersion, SpaceScope } from "@os-playground/agents";

/**
 * 드라이브를 부른 이. 창의 사람이거나, 배포가 연 세션이거나, 그 세션에서 불린 앱이다.
 *
 * ⚠ 앱(`app_actor`)은 앱을 부른 세션의 배포 자격으로 판정받는다. 그 배포가 읽고 쓰지 못하는 공간은 앱도 읽고 쓰지 못하고, 판의 쓴
 *    이는 앱이다. `drive.read` · `drive.write` 의 동의는 그 앞에서 앱 API(`app-api.ts`)가 판정한다.
 */
export type DriveCaller =
    | { readonly type: "user_actor"; readonly userId: string }
    | { readonly type: "session_actor"; readonly sessionId: string }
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

/** 부른 이가 읽을 수 있는 공간 하나. 공용 공간의 이름은 「공용」이고, 팀과 프로젝트는 그 이름이다 */
export interface SpaceSummary
{
    readonly scope: SpaceScope;
    readonly name: string;
    readonly writable: boolean;
}

/**
 * 부른 이가 읽을 수 있는 공간을 공용 · 팀 · 프로젝트 차례로 돌려준다. 배포 없이 연 세션과 없는 세션은 `undefined` 다.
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

    const nameOf = (scope: SpaceScope): string =>
    {
        switch (scope.kind)
        {
            case "org":
                return "공용";
            case "team":
                return roster.teams.find((team) => team.id === scope.teamId)?.name ?? scope.teamId;
            case "project":
                return roster.rows.find((project) => project.id === scope.projectId)?.name ?? scope.projectId;
        }
    };

    return readableSpaces(roster, caller.actor)
        .filter(({ scope }) => reads(roster, caller, scope))
        .map(({ scope, writable }) => ({ scope, name: nameOf(scope), writable: writable && covers(roster, caller, scope) }));
};

/** 공간의 지금 파일. 경로 차례이고 내용은 싣지 않는다 */
export const listSpace = async (scope: SpaceScope, by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<DriveEntry> | undefined> =>
{
    if (await access(scope, by, config) === undefined)
    {
        return undefined;
    }

    const space = await config.store.getSpace(config.tenantId, scope);

    return space === undefined ? [] : config.store.listDriveFiles(config.tenantId, space.id);
};

export const readDriveFile = async (scope: SpaceScope, path: string, by: DriveCaller, config: KernelConfig): Promise<DriveFile | undefined> =>
{
    const space = await access(scope, by, config) === undefined ? undefined : await config.store.getSpace(config.tenantId, scope);

    return space === undefined ? undefined : config.store.readDriveFile(config.tenantId, space.id, path);
};

export const driveFileHistory = async (scope: SpaceScope, path: string, by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<FileVersion> | undefined> =>
{
    if (await access(scope, by, config) === undefined)
    {
        return undefined;
    }

    const space = await config.store.getSpace(config.tenantId, scope);

    return space === undefined ? [] : config.store.driveFileVersions(config.tenantId, space.id, path);
};

/** 쓸 것. 내용이 `null` 이면 지운다. 기준 판을 주면 그 사이 남이 고친 파일은 덮지 않는다(처음 쓰는 파일은 0) */
export interface DriveChange
{
    readonly path: string;
    readonly content: string | null;
    readonly baseVersion?: number;
}

/**
 * 파일 하나를 새 판으로 쓴다. 읽지 못하는 공간은 `undefined`, 읽기만 하는 공간은 `denied`, 지금 대화의 청중보다 넓은 공간은
 * `denied` · `wider`, 쓸 수 없는 경로나 1MB 를 넘는 내용은 `invalid` 다.
 */
export const writeDriveFile = async (scope: SpaceScope, change: DriveChange, by: DriveCaller, config: KernelConfig, now: Date = new Date()): Promise<DriveWrite | undefined> =>
{
    const granted = await access(scope, by, config);

    if (granted === undefined)
    {
        return undefined;
    }

    if (!granted.writable)
    {
        return { kind: "denied" };
    }

    // ⚠ 청중은 세션이 선 채널을 보므로, 그 채널이 다른 프로젝트여도 공개 여부를 알 수 있게 명부 전체로 잰다
    if (granted.caller.audience !== undefined && !covers(await fullRoster(config), granted.caller, scope))
    {
        return { kind: "denied", wider: true };
    }

    if (!validDrivePath(change.path) || (change.content !== null && !fitsDrive(change.content)))
    {
        return { kind: "invalid" };
    }

    const space = await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope, createdAt: now.toISOString() });

    if (space === undefined)
    {
        return undefined;
    }

    const outcome = await config.store.writeDriveFile(config.tenantId, space.id, {
        id: randomUUID(),
        path: change.path,
        content: change.content,
        author: granted.caller.author,
        now: now.toISOString(),
        ...(change.baseVersion === undefined ? {} : { baseVersion: change.baseVersion }),
    });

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
