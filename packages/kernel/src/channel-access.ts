import { canCallAgents, canSeeChannel, channelVisibility, type ChannelScope, type ChannelVisibility } from "@os-playground/agents";

import { rosterOf } from "./access";
import type { KernelConfig } from "./config";

/**
 * 조직 안의 채널 접근(12b). 채널 화면이 보일 호출하는 쪽의 처지(공개 여부 · 구성원인지).
 *
 * ⚠ **판정은 도메인의 `canSeeChannel` · `canCallAgents` 이다.** 이 파일은 명부를 읽어 넘긴다.
 * ⚠ 채널은 프로젝트 채널뿐이고 들어오는 길이 없다(2026-11-19). 다른 조직원은 공개 프로젝트를 보기만 한다. 공개 팀 채널에 들어오기는 팀과 함께 걷었다(2026-11-20).
 * ⚠ 볼 수 없는 채널은 없는 채널이다(`undefined`).
 */
export interface ChannelStanding
{
    readonly visibility: ChannelVisibility;
    /** 호출하는 쪽이 그 채널의 구성원이다. 에이전트를 멘션할 수 있다 */
    readonly member: boolean;
}

export const channelStanding = async (channel: ChannelScope, config: KernelConfig): Promise<ChannelStanding | undefined> =>
{
    const roster = await rosterOf(config);
    const visibility = channelVisibility(roster, channel);

    if (visibility === undefined || !canSeeChannel(config.principal, channel, roster))
    {
        return undefined;
    }

    return { visibility, member: canCallAgents(config.principal, channel, roster) };
};
