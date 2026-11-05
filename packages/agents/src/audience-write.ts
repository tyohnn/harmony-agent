import { type MemoryScope } from "./audience";
import { sameChannel, type ChannelScope } from "./channel";
import { canWrite, channelOfSpace, type SpaceScope } from "./drive";
import { type Roster } from "./team";
import { channelVisibility, seesChannel, type Audience } from "./visibility";

/**
 * 에이전트는 지금 대화의 청중보다 넓은 자리에 쓰지 않는다(12b 의 쓰기 쪽). 읽기(`audience.ts`)는 「청중이 함께 볼 수 있는 것만 꺼낸다」이고,
 * 쓰기는 거꾸로 「그 자리를 보는 사람이 모두 지금 대화를 볼 수 있어야 쓴다」이다. 그래야 비공개 채널이나 DM 에서 들은 것이 더 넓은 자리로
 * 옮겨지지 않는다. 시스템 도구(`thread.open` · `thread.send` · `summary.update` · `drive.write`)와 드라이브 API 와 기억 쓰기가 이 판정을 지난다.
 *
 * | 청중 | 쓰는 채널 · 공간 | 쓰는 기억 |
 * |---|---|---|
 * | 채널(공개) · 조직(사람 없는 세션) | 어디든(조직의 누구나 보는 대화다) | 어디든 |
 * | 채널(비공개) | 그 채널과 그 채널의 공간뿐 | 그 채널 |
 * | 사람(DM · 최근 세션) | 없음 | 그 사람 |
 *
 * ⚠ **에이전트의 자격이 먼저다.** 청중은 상한일 뿐이고, 에이전트는 그 안에서도 구성원인 채널 · 쓸 수 있는 공간(`canWrite`)에만 쓴다.
 * ⚠ **비공개 채널의 대화는 다른 비공개 채널에도 쓰지 않는다.** 그 채널의 구성원이 지금은 모두 이 채널에 들어 있어도 그렇다. 구성원은 바뀐다.
 * ⚠ **DM 은 어느 채널 · 공간에도 쓰지 않는다.** 그 사람이 구성원인 채널이어도 다른 구성원이 함께 본다. DM 의 에이전트는 그 사람이 볼 수 있는
 *    비공개 채널을 읽으므로, 쓰게 하면 읽은 것이 그 채널 밖으로 옮겨진다.
 */

/** 청중이 조직의 누구나인가. 공개 채널의 대화와 사람 없는 세션이다 */
const everyone = (audience: Audience, roster: Roster): boolean =>
    audience.kind === "org" || (audience.kind === "channel" && channelVisibility(roster, audience.channel) === "public");

/** 그 채널을 보는 사람이 모두 지금 대화를 보는가. 없는 채널이면 아니다 */
export const audienceCoversChannel = (audience: Audience, channel: ChannelScope, roster: Roster): boolean =>
{
    if (channelVisibility(roster, channel) === undefined)
    {
        return false;
    }

    return everyone(audience, roster) || (audience.kind === "channel" && sameChannel(audience.channel, channel));
};

/** 그 드라이브 공간을 읽는 사람이 모두 지금 대화를 보는가. 공용 공간은 조직의 누구나 읽고, 팀 · 프로젝트 공간은 그 채널을 따른다 */
export const audienceCoversSpace = (audience: Audience, space: SpaceScope, roster: Roster): boolean =>
{
    const channel = channelOfSpace(space);

    return channel === undefined ? everyone(audience, roster) : audienceCoversChannel(audience, channel, roster);
};

/** 그 범위의 기억을 펼쳐 볼 대화가 모두 지금 대화 안인가. 조직 공개는 누구나, 비공개 채널은 그 채널, DM 은 그 사람이다 */
export const audienceCoversMemory = (audience: Audience, scope: MemoryScope, roster: Roster): boolean =>
{
    if (everyone(audience, roster))
    {
        return true;
    }

    switch (scope.kind)
    {
        case "org":
            return false;
        case "channel":
            return audience.kind === "channel" && sameChannel(audience.channel, scope.channel);
        case "person":
            return audience.kind === "person" && audience.userId === scope.userId;
    }
};

/** 그 배포가 그 대화에서 그 채널에 써도(스레드를 열고 말을 전해도) 되는가. 구성원인 채널 가운데 지금 청중보다 넓지 않은 것이다 */
export const agentWritesChannel = (roster: Roster, instanceId: string, audience: Audience, channel: ChannelScope): boolean =>
    seesChannel(roster, { type: "instance", instanceId }, channel) && audienceCoversChannel(audience, channel, roster);

/** 그 배포가 그 대화에서 그 공간에 써도 되는가. 배포가 쓸 수 있는 공간(`canWrite`) 가운데 지금 청중보다 넓지 않은 것이다 */
export const agentWritesSpace = (roster: Roster, instanceId: string, audience: Audience, space: SpaceScope): boolean =>
    canWrite(roster, { type: "instance", instanceId }, space) && audienceCoversSpace(audience, space, roster);
