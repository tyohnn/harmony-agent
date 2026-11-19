import { Schema } from "effect";

import { audienceSeesSpace } from "./audience";
import { audienceCoversSpace, type WriteVerdict } from "./audience-write";
import { canRead, canWrite, isManagedSpace, sameScope, type DriveEntry, type SpaceScope } from "./drive";
import { inOrg, type Actor, type Roster } from "./team";
import { type Audience } from "./visibility";

/**
 * 드라이브 파일의 공유. 파일은 공간 하나가 소유하고, 주인 공간에 쓸 수 있는 사람이 그 파일을 다른 공간에 「보기」나 「고치기」로 공유한다
 * (`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`).
 *
 * - 읽기: 주인 공간을 읽을 수 있거나, 그 파일을 공유받은 공간 가운데 하나라도 읽을 수 있으면 읽는다.
 * - 고치기: 주인 공간에 쓸 수 있거나, 「고치기」로 공유받은 공간에 쓸 수 있으면 고친다. 버전은 공유와 상관없이 그 파일 하나에 쌓인다.
 *
 * ⚠ **공간 단위의 규칙은 그대로다.** 「채널을 볼 수 있는 사람 = 그 공간을 읽는 사람」(12b)을 바꾸지 않고, 사람 하나하나에게 공유하는 길은
 *    두지 않는다. 그래서 판정은 공간의 판정(`canRead` · `canWrite`)을 공간마다 다시 호출하는 것뿐이다.
 * ⚠ **공유를 넓히는 것은 사람만 한다.** 에이전트는 주인 공간에 쓸 수 있어도 공유하지 못한다. 공유는 그 파일을 보는 사람을 넓히는 일이라
 *    「쓰기 쪽으로 새지 않기」(12b)를 에이전트가 우회하는 길이 되기 때문이다.
 * ⚠ **공유받은 공간은 다시 공유하지 못한다.** 공유는 주인 공간에 쓸 수 있는 사람만 하므로, 파일이 어디에 걸려 있는지는 주인 공간의 공유
 *    목록 하나만 보면 된다.
 * ⚠ **주인 공간이 사라지면 공유도 함께 사라진다.** 명부에 주인 공간의 팀 · 프로젝트가 없으면 공유받은 공간에서도 읽지 못한다. 주인을 다른
 *    공간으로 옮기지 않는다.
 * ⚠ 공유받은 파일의 주소는 늘 (주인 공간, 경로)다. 공유받은 공간에 같은 경로의 파일이 있어도 주소가 달라 서로 덮지 않는다.
 */
export const ShareAccess = Schema.Literals(["view", "edit"]);

export type ShareAccess = typeof ShareAccess.Type;

/**
 * 공유 한 줄. 파일 하나 · 공유받은 공간 하나에 한 줄이다. 파일은 변하지 않는 번호(`fileId`)로 가리키고, 경로는 DB 가 그 파일의 지금 줄에서
 * 읽어 싣는다.
 */
export interface FileShare
{
    readonly id: string;
    readonly fileId: string;
    /** 주인 공간의 번호 */
    readonly spaceId: string;
    readonly owner: SpaceScope;
    readonly path: string;
    readonly targetSpaceId: string;
    readonly target: SpaceScope;
    readonly access: ShareAccess;
    /** 마지막으로 공유하거나 권한을 바꾼 사람 */
    readonly sharedBy: string;
    readonly createdAt: string;
    readonly updatedAt: string;
}

/** 공유받은 공간의 목록에 서는 한 줄. 공유와 주인 공간의 지금 파일이다 */
export interface SharedEntry
{
    readonly share: FileShare;
    readonly entry: DriveEntry;
}

/** 판정에 쓰는 파일 하나의 자리. 주인 공간과 그 파일을 공유받은 공간들이다. 아직 없는 파일은 공유가 없다 */
export interface FilePlacement
{
    readonly owner: SpaceScope;
    readonly shares: ReadonlyArray<{ readonly target: SpaceScope; readonly access: ShareAccess }>;
}

/** 그 공간의 팀 · 프로젝트 · 배포된 에이전트(DM 이면 사람도)가 명부에 있는가. 공용 공간은 늘 있다 */
const spaceExists = (roster: Roster, scope: SpaceScope): boolean =>
{
    switch (scope.kind)
    {
        case "org":
            return true;
        case "agent":
            return roster.instanceIds.includes(scope.instanceId);
        case "dm":
            return roster.instanceIds.includes(scope.instanceId) && roster.members.some((member) => member.userId === scope.userId);
        case "team":
            return roster.teams.some((team) => team.id === scope.teamId);
        case "project":
            return roster.projects.some((project) => project.id === scope.projectId);
    }
};

/** 그 공간을 거쳐 파일을 보는가. 세션의 이름으로 호출하면 그 대화를 보는 사람이 그 공간을 함께 볼 수 있어야 한다(12b) */
const readsVia = (roster: Roster, actor: Actor, space: SpaceScope, audience: Audience | undefined): boolean =>
    canRead(roster, actor, space) && (audience === undefined || audienceSeesSpace(audience, space, roster));

/**
 * 그 파일을 읽을 수 있는가. 주인 공간이나 공유받은 공간 가운데 하나라도 읽으면 읽는다. 주인 공간이 명부에 없으면 아무도 읽지 못한다.
 * 청중(`audience`)을 주면 에이전트가 그 대화에서 꺼내도 되는지까지 잰다.
 */
export const canReadFile = (roster: Roster, actor: Actor, file: FilePlacement, audience?: Audience): boolean =>
    spaceExists(roster, file.owner) && [file.owner, ...file.shares.map((share) => share.target)].some((space) => readsVia(roster, actor, space, audience));

/**
 * 그 파일을 고칠 수 있는가. 주인 공간에 쓸 수 있거나, 「고치기」로 공유받은 공간에 쓸 수 있으면 고친다.
 *
 * ⚠ 파일을 새로 만들거나 삭제하는 일은 주인 공간의 몫이다. 호출하는 쪽은 그때 공유를 빼고(`shares: []`) 묻는다.
 */
export const canEditFile = (roster: Roster, actor: Actor, file: FilePlacement, audience?: Audience): boolean =>
    spaceExists(roster, file.owner)
    && ((readsVia(roster, actor, file.owner, audience) && canWrite(roster, actor, file.owner))
        || file.shares.some((share) => share.access === "edit" && readsVia(roster, actor, share.target, audience) && canWrite(roster, actor, share.target)));

/**
 * 그 파일을 보는 사람이 모두 지금 대화를 보는가(12b 의 쓰기 쪽). 파일을 보는 자리는 주인 공간과 공유받은 공간 모두라서, 그 가운데 하나라도
 * 지금 세션보다 넓으면 이 세션의 것을 그 파일에 옮겨 적지 않는다.
 */
export const audienceCoversFile = (audience: Audience, file: FilePlacement, roster: Roster): boolean =>
    [file.owner, ...file.shares.map((share) => share.target)].every((space) => audienceCoversSpace(audience, space, roster));

/**
 * 그 파일을 고치려 할 때 어떻게 하는가(DM 에서 더 넓은 자리에 쓰기, 2026-11-06). 공간의 `spaceWriteVerdict` 를 파일로 넓힌 것이다.
 *
 * - `covered`: 파일을 보는 공간이 모두 지금 대화 안이다.
 * - `ask`: DM 의 대화이고 DM 을 연 사람이 그 파일을 고칠 수 있다(주인 공간에 쓰거나 고치기로 공유받은 공간에 쓴다). 그 사람에게 묻는다.
 * - `wider`: 묻지 않고 거절한다. 비공개 채널의 대화이거나, DM 을 연 사람도 그 파일을 고칠 수 없다.
 *
 * ⚠ 공유하지 않은 파일이면 `spaceWriteVerdict` 와 같은 답이다. 그래서 에이전트 공간의 파일은 조직의 사람이면 누구나 허락할 수 있다(2026-11-06).
 */
export const fileWriteVerdict = (audience: Audience, file: FilePlacement, roster: Roster): WriteVerdict =>
{
    // ⚠ 에이전트 공간의 파일은 대화에서 고치지 않는다(보안 리뷰 2026-11-06). 공유받아 고치는 길도 같다
    if (file.owner.kind === "agent")
    {
        return "wider";
    }

    if (audienceCoversFile(audience, file, roster))
    {
        return "covered";
    }

    if (audience.kind !== "person")
    {
        return "wider";
    }

    const person: Actor = { type: "user", userId: audience.userId };
    const allows = canEditFile(roster, person, file);

    return allows ? "ask" : "wider";
};

/** 그 공간에 둔 파일의 공유를 만들고 바꾸고 거둘 수 있는가. 주인 공간에 쓸 수 있는 사람이다. 에이전트는 늘 아니다 */
export const canManageShares = (roster: Roster, actor: Actor, owner: SpaceScope): boolean => actor.type === "user" && canWrite(roster, actor, owner);

/**
 * 공유를 만들거나 바꿀 수 있는가.
 *
 * - `agent`: 에이전트는 공유하지 못한다.
 * - `not-writer`: 주인 공간에 쓸 수 없다. 공유받은 공간에서 다시 공유하려는 사람도 여기에 걸린다.
 * - `same-space`: 주인 공간 자신에게는 공유하지 않는다.
 * - `missing-target`: 없는 공간이거나 공유하는 사람이 볼 수 없는 공간이다. 볼 수 없는 공간은 없는 것으로 답한다. 하모니의 에이전트 공간도 그렇다(2026-11-19).
 *   공유는 그 공간에 파일을 더하는 일이라 읽기만 열린 공간을 대상으로 삼지 않는다.
 */
export type ShareVerdict = "ok" | "agent" | "not-writer" | "same-space" | "missing-target";

export const shareVerdict = (roster: Roster, actor: Actor, owner: SpaceScope, target: SpaceScope): ShareVerdict =>
{
    if (actor.type !== "user")
    {
        return "agent";
    }

    if (!canManageShares(roster, actor, owner))
    {
        return "not-writer";
    }

    if (sameScope(owner, target))
    {
        return "same-space";
    }

    return canRead(roster, actor, target) && !isManagedSpace(roster, target) ? "ok" : "missing-target";
};

/** 공유 목록의 한 줄과, 보는 사람이 그 대상 공간을 볼 수 있는지. 볼 수 없으면 대상 공간의 이름과 번호를 싣지 않는다 */
export interface ShareListing<T>
{
    readonly share: T;
    readonly visible: boolean;
}

/**
 * 파일 하나의 공유 목록에 무엇을 싣는가. **공유의 관리는 파일을 가진 쪽을 기준으로 한다(사람의 결정, 2026-11-06).**
 *
 * - 그 파일을 관리할 수 있는 사람(`canManageShares`: 주인 공간에 쓸 수 있는 사람)에게는 그 파일의 공유를 모두 싣는다. 공유한 사람이 나중에 대상 공간을
 *   볼 수 없게 되어도 자기가 건 공유를 거둘 수 있어야 하기 때문이다. 그 사람이 볼 수 없는 대상 공간은 `visible: false` 로 싣고, 호출하는 쪽은 이름과
 *   번호 대신 「볼 수 없는 공간」으로 적는다. 비공개 공간의 이름이 새지 않게 하려는 것이다.
 * - 주인 공간을 읽기만 하는 사람에게는 볼 수 있는 대상 공간의 공유만 싣는다. 거두지 못하는 사람에게 숨은 공유가 있다는 것까지 알릴 이유가 없다.
 * - 주인 공간을 읽지 못하는 사람(공유받은 공간에서 그 파일을 보는 사람)에게는 싣지 않는다.
 *
 * ⚠ 새로 공유를 거는 대상은 지금처럼 그 사람이 볼 수 있는 공간뿐이다(`shareVerdict`).
 */
export const sharesFor = <T extends { readonly target: SpaceScope }>(roster: Roster, actor: Actor, owner: SpaceScope, shares: ReadonlyArray<T>): ReadonlyArray<ShareListing<T>> =>
{
    if (!canRead(roster, actor, owner))
    {
        return [];
    }

    const listed = shares.map((share) => ({ share, visible: canRead(roster, actor, share.target) }));

    return canManageShares(roster, actor, owner) ? listed : listed.filter((each) => each.visible);
};

/** 주인 공간과 공유받은 공간이 모두 명부에 있는 공유만 남긴다. 한쪽이 사라진 공유는 없는 것이다 */
export const liveShares = <T extends { readonly owner: SpaceScope; readonly target: SpaceScope }>(roster: Roster, shares: ReadonlyArray<T>): ReadonlyArray<T> =>
    shares.filter((share) => spaceExists(roster, share.owner) && spaceExists(roster, share.target));
