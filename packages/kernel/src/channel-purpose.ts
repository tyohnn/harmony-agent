import { canEditPurpose, canSeeChannel, LEGACY_CANVAS_PATH, purposeFromCanvas, purposeVerdict, type ChannelScope } from "@os-playground/agents";

import { rosterOf } from "./access";
import { readChannelFile } from "./channel-context";
import type { KernelConfig } from "./config";
import { channelRefusal } from "./project-control";

/**
 * 채널의 목적(2026-11-06). 팀 채널은 팀에, 프로젝트 채널은 프로젝트에 적은 짧은 글이다. 걷은 캔버스의 자리를 맡고, 브리핑의 「채널」이 싣는다.
 * 글의 규칙과 고치는 사람의 판정은 도메인의 `channel-purpose.ts` 다.
 *
 * ⚠ **목적을 적은 적이 없는 지난 채널은 처음 읽을 때 한 번 옮긴다**(`purposeOf`). 그 채널 공간에 `캔버스.md` 가 있으면 첫 단락을, 없으면 빈 글을
 *    DB 에 적는다. 다음부터는 적은 목적만 읽어서, 캔버스 파일을 고쳐도 목적은 따라가지 않는다. 캔버스 파일은 삭제하지 않고 공간에 그대로 둔다.
 * ⚠ 옮기기는 커널의 자격으로 채널 공간을 읽는다. 호출한 쪽이 그 채널을 볼 수 있는지는 호출하는 자리(`channelPurpose` · 브리핑)가 먼저 정한다.
 */
export type PurposeChange =
    | { readonly kind: "saved"; readonly purpose: string }
    | { readonly kind: "missing" }
    | { readonly kind: "not-member" }
    /** 다른 사람이 만든 프로젝트의 채널이다. 프로젝트는 만든 사람만 고친다(2026-11-18) */
    | { readonly kind: "view-only" }
    | { readonly kind: "too-long"; readonly limit: number };

/** DB 의 그 채널 줄. 없으면 `undefined` 다 */
const rowOf = async (scope: ChannelScope, config: KernelConfig): Promise<{ readonly purpose?: string } | undefined> =>
    scope.kind === "team" ? config.store.getTeam(config.tenantId, scope.teamId) : config.store.getProject(config.tenantId, scope.projectId);

const write = async (scope: ChannelScope, purpose: string, config: KernelConfig): Promise<boolean> =>
    (scope.kind === "team"
        ? await config.store.setTeamPurpose(config.tenantId, scope.teamId, purpose)
        : await config.store.updateProject(config.tenantId, scope.projectId, { purpose })) !== undefined;

/** 그 채널의 목적. 적은 적이 없으면 지난 캔버스에서 옮겨 적고 돌려준다. 없는 채널이면 `undefined` 다 */
export const purposeOf = async (scope: ChannelScope, config: KernelConfig): Promise<string | undefined> =>
{
    const row = await rowOf(scope, config);

    if (row === undefined)
    {
        return undefined;
    }

    if (row.purpose !== undefined)
    {
        return row.purpose;
    }

    const canvas = await readChannelFile(scope, LEGACY_CANVAS_PATH, config);
    const moved = canvas === undefined ? "" : purposeFromCanvas(canvas.content);

    return (await write(scope, moved, config)) ? moved : undefined;
};

/** 화면이 볼 목적과 호출한 사람이 고칠 수 있는지. 없거나 볼 수 없는 채널이면 `undefined` 다(부재) */
export const channelPurpose = async (scope: ChannelScope, config: KernelConfig): Promise<{ readonly purpose: string; readonly editable: boolean } | undefined> =>
{
    const roster = await rosterOf(config);

    if (!canSeeChannel(config.principal, scope, roster))
    {
        return undefined;
    }

    const purpose = await purposeOf(scope, config);

    return purpose === undefined ? undefined : { purpose, editable: canEditPurpose(config.principal, scope, roster) };
};

/**
 * 목적을 고친다. 빈 글이면 비운다. 볼 수 없는 채널은 `missing`, 고칠 수 없는 사람은 `not-member`(다른 사람이 만든 프로젝트면 `view-only`), 200자를
 * 넘으면 `too-long` 이다.
 */
export const setChannelPurpose = async (scope: ChannelScope, text: string, config: KernelConfig): Promise<PurposeChange> =>
{
    const roster = await rosterOf(config);

    if (!canSeeChannel(config.principal, scope, roster))
    {
        return { kind: "missing" };
    }

    if (!canEditPurpose(config.principal, scope, roster))
    {
        return { kind: channelRefusal(scope) };
    }

    const verdict = purposeVerdict(text);

    if (verdict.kind === "too_long")
    {
        return { kind: "too-long", limit: verdict.limit };
    }

    return (await write(scope, verdict.purpose, config)) ? { kind: "saved", purpose: verdict.purpose } : { kind: "missing" };
};
