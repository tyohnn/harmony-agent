import { randomUUID } from "node:crypto";

import {
    canManageShares,
    canReadFile,
    readableSpaces,
    sameScope,
    sharesFor,
    shareVerdict,
    type Actor,
    type FileShare,
    type ShareAccess,
    type SpaceScope,
} from "@os-playground/agents";

import { rosterOf, spaceName } from "./access";
import { type KernelConfig } from "./config";
import { type DriveCaller } from "./drive";

/**
 * 드라이브 파일의 공유 창구. 파일 하나를 다른 공간에 「보기」나 「고치기」로 공유하고, 권한을 바꾸고, 거두고, 공유 목록을 본다
 * (`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`).
 *
 * ⚠ **공유는 사람만 한다.** 세션과 그 세션에서 호출된 앱(`session_actor` · `app_actor`)의 이름으로 호출하면 판정 전에 거절한다(`agent`). 그래서 시스템 도구와
 *    앱 API 에는 공유하는 경로를 두지 않는다. 에이전트가 공유로 그 파일을 보는 사람을 넓히면 「쓰기 쪽으로 새지 않기」(12b)를 우회하게 된다.
 * ⚠ 누가 공유할 수 있는지는 도메인의 `shareVerdict` 하나가 정한다. 주인 공간에 쓸 수 있는 사람이고, 공유받은 공간에서는 다시 공유하지 못한다.
 * ⚠ 그 파일을 읽지 못하는 사람에게는 파일이 없는 것으로 답한다(`missing`). 공유받는 공간은 처음 공유할 때 선다(공간은 처음 쓸 때 서는 것과 같다).
 * ⚠ 파일은 (주인 공간, 경로)로 받아 그 파일의 번호로 DB 에 적는다. 그래서 공유는 파일을 따라가고, 파일을 삭제하면 DB 가 공유도 함께 삭제한다.
 */
export type ShareOutcome =
    | { readonly kind: "shared"; readonly share: FileShare }
    | { readonly kind: "missing" }
    | { readonly kind: "denied"; readonly reason: "agent" | "not-writer" }
    | { readonly kind: "invalid"; readonly reason: "same-space" | "missing-target" };

export type UnshareOutcome =
    | { readonly kind: "removed" }
    | { readonly kind: "missing" }
    | { readonly kind: "denied"; readonly reason: "agent" | "not-writer" };

/**
 * 공유 목록의 한 줄. 공유의 번호, 권한, 공유한 사람, 바꾼 때와, 보는 사람이 볼 수 있는 대상 공간이면 그 공간과 이름이다. 볼 수 없는 대상 공간이면
 * (`visible: false`) 공간도 이름도 담지 않고, 거둘 때는 공유의 번호로 가리킨다.
 */
export type ShareLine = {
    readonly id: string;
    readonly access: ShareAccess;
    readonly sharedBy: string;
    readonly updatedAt: string;
} & ({ readonly visible: true; readonly target: SpaceScope; readonly name: string } | { readonly visible: false });

/** 거둘 공유. 공유받은 공간으로 가리키거나, 볼 수 없는 대상 공간이면 공유 목록의 번호로 가리킨다 */
export type ShareTarget = SpaceScope | { readonly share: string };

/**
 * 파일 하나의 공유 화면. 공유할 수 있는지, 지금 공유, 선택할 수 있는 공간이다.
 *
 * ⚠ **공유의 관리는 파일을 가진 쪽을 기준으로 한다(2026-11-06, 사람의 결정, 도메인의 `sharesFor`).** 그 파일을 관리할 수 있는 사람(주인 공간에 쓸 수
 *    있는 사람)에게는 공유를 모두 담는다. 공유한 사람이 나중에 대상 공간을 볼 수 없게 되어도 거둘 수 있게 하려는 것이다. 그 사람이 볼 수 없는 대상
 *    공간은 이름도 공간도 담지 않고(`visible: false`) 권한과 공유의 번호만 담는다. 주인 공간을 읽기만 하는 사람에게는 볼 수 있는 공간의 공유만 담고,
 *    공유받은 공간에서 그 파일을 보는 사람은 다른 공간에 무엇이 걸려 있는지 보지 않는다.
 */
export interface ShareView
{
    readonly canShare: boolean;
    readonly shares: ReadonlyArray<ShareLine>;
    readonly targets: ReadonlyArray<{ readonly scope: SpaceScope; readonly name: string }>;
}

/** 주인 공간의 지금 파일 하나. 공간이 아직 없거나 그 경로에 지금 파일이 없으면 `undefined` 다 */
const fileOf = async (owner: SpaceScope, path: string, config: KernelConfig): Promise<{ readonly spaceId: string; readonly fileId: string; readonly shares: ReadonlyArray<FileShare> } | undefined> =>
{
    const space = await config.store.getSpace(config.tenantId, owner);
    const file = space === undefined ? undefined : await config.store.readDriveFile(config.tenantId, space.id, path);

    return space === undefined || file === undefined ? undefined : { spaceId: space.id, fileId: file.fileId, shares: await config.store.listFileShares(config.tenantId, file.fileId) };
};

/** 사람이면 판정받는 쪽으로 옮긴다. 세션과 앱은 `undefined` 다 */
const personOf = (by: DriveCaller): Extract<Actor, { readonly type: "user" }> | undefined => (by.type === "user_actor" ? { type: "user", userId: by.userId } : undefined);

/** 파일 하나를 그 공간에 공유하거나, 이미 공유했으면 권한을 바꾼다 */
export const shareDriveFile = async (owner: SpaceScope, path: string, target: SpaceScope, access: ShareAccess, by: DriveCaller, config: KernelConfig, now: Date = new Date()): Promise<ShareOutcome> =>
{
    const actor = personOf(by);

    if (actor === undefined)
    {
        return { kind: "denied", reason: "agent" };
    }

    const [roster, file] = await Promise.all([rosterOf(config), fileOf(owner, path, config)]);

    if (file === undefined || !canReadFile(roster, actor, { owner, shares: file.shares }))
    {
        return { kind: "missing" };
    }

    const verdict = shareVerdict(roster, actor, owner, target);

    switch (verdict)
    {
        case "agent":
        case "not-writer":
            return { kind: "denied", reason: verdict };
        case "same-space":
        case "missing-target":
            return { kind: "invalid", reason: verdict };
        case "ok":
            break;
    }

    const space = await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: target, createdAt: now.toISOString() });

    if (space === undefined)
    {
        return { kind: "invalid", reason: "missing-target" };
    }

    const share = await config.store.shareDriveFile(config.tenantId, { id: randomUUID(), spaceId: file.spaceId, fileId: file.fileId, targetSpaceId: space.id, access, sharedBy: actor.userId, now: now.toISOString() });

    return share === undefined ? { kind: "missing" } : { kind: "shared", share };
};

/** 그 공간에 건 공유를 거둔다. 그 파일을 관리할 수 있으면 자기가 볼 수 없는 대상 공간의 공유도 공유의 번호로 거둔다 */
export const unshareDriveFile = async (owner: SpaceScope, path: string, target: ShareTarget, by: DriveCaller, config: KernelConfig): Promise<UnshareOutcome> =>
{
    const actor = personOf(by);

    if (actor === undefined)
    {
        return { kind: "denied", reason: "agent" };
    }

    const [roster, file] = await Promise.all([rosterOf(config), fileOf(owner, path, config)]);

    if (file === undefined || !canReadFile(roster, actor, { owner, shares: file.shares }))
    {
        return { kind: "missing" };
    }

    if (!canManageShares(roster, actor, owner))
    {
        return { kind: "denied", reason: "not-writer" };
    }

    const found = file.shares.find((share) => ("share" in target ? share.id === target.share : sameScope(share.target, target)));

    return found !== undefined && await config.store.unshareDriveFile(config.tenantId, file.fileId, found.targetSpaceId) ? { kind: "removed" } : { kind: "missing" };
};

/** 파일 하나의 공유 화면. 그 파일을 읽지 못하면 `undefined` 다 */
export const driveShares = async (owner: SpaceScope, path: string, by: DriveCaller, config: KernelConfig): Promise<ShareView | undefined> =>
{
    const actor = personOf(by);
    const [roster, file] = await Promise.all([rosterOf(config), fileOf(owner, path, config)]);

    if (actor === undefined || file === undefined || !canReadFile(roster, actor, { owner, shares: file.shares }))
    {
        return undefined;
    }

    const canShare = canManageShares(roster, actor, owner);

    return {
        canShare,
        shares: sharesFor(roster, actor, owner, file.shares).map(({ share, visible }): ShareLine =>
        {
            const line = { id: share.id, access: share.access, sharedBy: share.sharedBy, updatedAt: share.updatedAt };

            return visible ? { ...line, visible: true, target: share.target, name: spaceName(roster, share.target) } : { ...line, visible: false };
        }),
        targets: canShare
            ? readableSpaces(roster, actor).filter(({ scope }) => !sameScope(scope, owner)).map(({ scope }) => ({ scope, name: spaceName(roster, scope) }))
            : [],
    };
};
