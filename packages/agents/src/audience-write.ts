import { type MemoryScope } from "./audience";
import { sameChannel, type ChannelScope } from "./channel";
import { canWrite, channelOfSpace, type SpaceScope } from "./drive";
import { inOrg, type Roster } from "./team";
import { channelVisibility, isChannelMember, seesChannel, type Audience } from "./visibility";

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
 * ⚠ **DM 은 혼자서는 어느 채널 · 공간에도 쓰지 않는다.** 그 사람이 구성원인 채널이어도 다른 구성원이 함께 본다. DM 의 에이전트는 그 사람이
 *    볼 수 있는 비공개 채널을 읽으므로, 묻지 않고 쓰게 하면 읽은 것이 그 채널 밖으로 옮겨진다. 그래서 DM 을 연 사람이 그 자리에 쓸 수
 *    있으면 그 사람에게 묻고, 허락하면 쓴다(`*WriteVerdict`, 사람의 결정 2026-11-06). 공유를 넓히는 일은 사람만 한다.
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

/**
 * 그 드라이브 공간을 읽는 사람이 모두 지금 대화를 보는가. 공용 · 에이전트 공간은 조직의 누구나 읽고, 팀 · 프로젝트 공간은 그 채널을 따른다.
 * DM 공간은 그 사람 하나가 읽으므로 그 사람이 보는 대화(그 DM · 조직의 누구나 보는 대화 · 그 사람이 구성원인 비공개 채널)면 덮인다.
 */
export const audienceCoversSpace = (audience: Audience, space: SpaceScope, roster: Roster): boolean =>
{
    if (space.kind === "dm")
    {
        return everyone(audience, roster)
            || (audience.kind === "person" && audience.userId === space.userId)
            || (audience.kind === "channel" && isChannelMember(roster, audience.channel, { type: "user", userId: space.userId }));
    }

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

/**
 * 지금 대화의 청중보다 넓은 자리에 쓰려 할 때 어떻게 하는가(사람의 결정, 2026-11-06).
 *
 * - `covered`: 청중 안의 자리다. 묻지 않고 쓴다.
 * - `ask`: DM 의 대화이고 DM 을 연 사람이 그 자리에 쓸 수 있다. 그 사람에게 묻고, 허락하면 쓴다.
 * - `wider`: 묻지 않고 거절한다. 비공개 채널의 대화이거나, DM 을 연 사람도 쓸 수 없는 자리다.
 *
 * ⚠ **묻는 것은 DM 뿐이다.** 비공개 채널의 대화는 구성원이 여럿이라 한 사람의 허락으로 그 채널에서 들은 것을 밖으로 옮기지 않는다.
 * ⚠ 에이전트의 자격(구성원인 채널 · `canWrite`)은 이 판정 앞에서 따로 잰다. 에이전트가 쓸 수 없는 자리는 물을 것도 없다.
 */
export type WriteVerdict = "covered" | "ask" | "wider";

const verdict = (covered: boolean, audience: Audience, personWrites: (userId: string) => boolean): WriteVerdict =>
{
    if (covered)
    {
        return "covered";
    }

    return audience.kind === "person" && personWrites(audience.userId) ? "ask" : "wider";
};

/** 사람이 그 채널에 쓸 수 있는가. 채널에 말을 남기는 것과 같아서 그 채널의 구성원이어야 한다(`canCallAgents`) */
const personWritesChannel = (roster: Roster, userId: string, channel: ChannelScope): boolean =>
    inOrg(roster, { type: "user", userId }) && isChannelMember(roster, channel, { type: "user", userId });

export const channelWriteVerdict = (audience: Audience, channel: ChannelScope, roster: Roster): WriteVerdict =>
    verdict(audienceCoversChannel(audience, channel, roster), audience, (userId) => personWritesChannel(roster, userId, channel));

/**
 * 공간은 드라이브의 쓰기 판정(`canWrite`)을 그 사람에게 그대로 묻는다. 에이전트 공간만 다르다. 에이전트 공간에는 그 배포와 소유자만 쓰지만,
 * DM 에서 그 배포가 제 공간에 쓰려 할 때 묻는 까닭은 DM 의 것이 조직에 보이게 되는 것이라 조직의 사람이면 누구나 허락할 수 있다(2026-11-06).
 */
export const spaceWriteVerdict = (audience: Audience, space: SpaceScope, roster: Roster): WriteVerdict =>
    verdict(audienceCoversSpace(audience, space, roster), audience, (userId) => (space.kind === "agent" ? inOrg(roster, { type: "user", userId }) : canWrite(roster, { type: "user", userId }, space)));

/** 기억은 조직 공개면 조직의 사람이, 비공개 채널이면 그 채널의 구성원이, DM 이면 그 사람만 쓸 수 있는 자리로 본다 */
export const memoryWriteVerdict = (audience: Audience, scope: MemoryScope, roster: Roster): WriteVerdict =>
    verdict(audienceCoversMemory(audience, scope, roster), audience, (userId) =>
    {
        switch (scope.kind)
        {
            case "org":
                return inOrg(roster, { type: "user", userId });
            case "channel":
                return personWritesChannel(roster, userId, scope.channel);
            case "person":
                return scope.userId === userId;
        }
    });
