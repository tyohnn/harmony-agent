import { canCallAgents, canJoinChannel, canSeeChannel, channelVisibility, type ChannelScope, type ChannelVisibility } from "@os-playground/agents";

import { rosterOf } from "./access";
import { ensureTenant, personOf, type KernelConfig } from "./config";

/**
 * 조직 안의 채널 접근(12b). 채널 화면이 보일 호출하는 쪽의 처지(공개 여부 · 구성원인지 · 들어올 수 있는지)와 공개 채널에 들어오기.
 *
 * ⚠ **판정은 도메인의 `canSeeChannel` · `canCallAgents` · `canJoinChannel` 이다.** 이 파일은 명부를 읽어 넘기고, 들어오기를 DB 의 팀원 ·
 *    초대로 옮긴다. 팀 채널에 들어오면 팀원이 되고, 프로젝트 채널에 들어오면 그 프로젝트에 따로 초대받은 이가 된다.
 * ⚠ 비공개 채널은 들어오는 경로가 없다. 구성원이 팀 설정이나 프로젝트의 사람에서 더해 준다.
 * ⚠ 볼 수 없는 채널은 없는 채널이다(`undefined` · `missing`).
 */
export interface ChannelStanding
{
    readonly visibility: ChannelVisibility;
    /** 호출하는 쪽이 그 채널의 구성원이다. 에이전트를 멘션할 수 있다 */
    readonly member: boolean;
    /** 공개 채널이고 아직 구성원이 아니라 한 번에 들어올 수 있다 */
    readonly canJoin: boolean;
}

export const channelStanding = async (channel: ChannelScope, config: KernelConfig): Promise<ChannelStanding | undefined> =>
{
    const roster = await rosterOf(config);
    const visibility = channelVisibility(roster, channel);

    if (visibility === undefined || !canSeeChannel(config.principal, channel, roster))
    {
        return undefined;
    }

    return { visibility, member: canCallAgents(config.principal, channel, roster), canJoin: canJoinChannel(config.principal, channel, roster) };
};

export type Joined =
    | { readonly kind: "joined"; readonly standing: ChannelStanding }
    /** 비공개 채널이라 들어오는 경로가 없다 */
    | { readonly kind: "closed" }
    | { readonly kind: "missing" };

/** 공개 채널에 호출하는 사람이 들어온다. 이미 구성원이면 그대로 `joined` 다 */
export const joinChannel = async (channel: ChannelScope, config: KernelConfig, now: Date = new Date()): Promise<Joined> =>
{
    const before = await channelStanding(channel, config);
    const person = personOf(config);

    if (before === undefined || person === undefined)
    {
        return { kind: "missing" };
    }

    if (before.member)
    {
        return { kind: "joined", standing: before };
    }

    if (!before.canJoin)
    {
        return { kind: "closed" };
    }

    await ensureTenant(config);

    const actor = { type: "user", userId: person.userId } as const;
    const added = channel.kind === "team"
        ? await config.store.addTeamMember(config.tenantId, channel.teamId, actor, now.toISOString())
        : await config.store.inviteToProject(config.tenantId, channel.projectId, actor, now.toISOString());
    const after = added === undefined ? undefined : await channelStanding(channel, config);

    return after === undefined ? { kind: "missing" } : { kind: "joined", standing: after };
};
