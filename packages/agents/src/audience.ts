import { sameChannel, type ChannelScope } from "./channel";
import { canRead, channelOfSpace, type SpaceScope } from "./drive";
import { type Roster } from "./roster";
import { channelVisibility, seesChannel, type Audience } from "./visibility";

/**
 * 에이전트는 그 대화를 보는 사람이 볼 수 없는 것을 꺼내지 않는다(12b, 사람의 결정). 대화를 보는 사람들(청중, `Audience`)이 함께 볼 수 있는
 * 채널 · 드라이브 공간을 셈한다. 시스템 도구(`project.read` · `project.search` · `drive.*` · `memory.*`)와 턴 앞에 싣는 메모리가 이 판정을 지난다
 * (`docs/decisions/2026-11-05-조직-안의-채널은-공개와-비공개로-나누고-DM-은-그-사람-것이며-에이전트는-보는-사람의-범위-안에서만-꺼낸다.md`).
 *
 * | 청중 | 읽는 채널 · 공간 |
 * |---|---|
 * | 채널(공개) | 그 채널과 공개 채널 |
 * | 채널(비공개) | 그 채널과 공개 채널 |
 * | 사람(DM · 최근 세션) | 그 사람이 볼 수 있는 채널 |
 * | 조직(사람 없는 세션) | 공개 채널 |
 *
 * ⚠ 기억의 범위(조직 공개 · 비공개 채널마다 · DM 의 사람마다)는 걷었다(2026-11-06). 메모리는 드라이브 공간의 `memory/` 라서 공간의 판정 그대로 읽고 쓴다
 *    (`memory-folder.ts`).
 *
 * ⚠ **에이전트의 자격이 먼저다.** 청중의 범위는 위의 상한일 뿐이고, 에이전트는 그 안에서도 자기가 구성원인 채널 · 읽을 수 있는 공간만 읽는다.
 * ⚠ **공용 공간과 에이전트 공간은 조직의 누구나 본다.** 그래서 어느 청중에게도 열린다. DM 공간은 그 사람의 DM 에서만 열린다.
 * ⚠ **비공개 채널의 청중은 그 채널 말고 다른 비공개 채널을 읽지 않는다.** 그 채널의 구성원이 모두 다른 비공개 채널에도 들어 있어도 그렇다.
 *    구성원은 바뀌고, 사람의 결정이 「그 채널과 공개 채널」이다.
 */
export const audienceSeesChannel = (audience: Audience, channel: ChannelScope, roster: Roster): boolean =>
{
    const visibility = channelVisibility(roster, channel);

    if (visibility === undefined)
    {
        return false;
    }

    switch (audience.kind)
    {
        case "channel":
            return visibility === "public" || sameChannel(audience.channel, channel);
        case "person":
            return seesChannel(roster, { type: "user", userId: audience.userId }, channel);
        case "org":
            return visibility === "public";
        case "nobody":
            return false;
    }
};

/**
 * 청중이 함께 볼 수 있는 드라이브 공간인가. 프로젝트 공간은 그 채널을 따른다. 공용 공간은 조직의 누구나 보고, DM 공간은
 * 그 사람의 DM 에서만 본다. 에이전트 공간은 그 에이전트의 기억이라 어느 대화의 청중과도 함께 꺼낸다.
 *
 * ⚠ 2026-11-20 부터 사람 가운데 에이전트 공간을 읽는 것은 고용한 사람뿐이다(`drive.ts` 의 `canRead`). 그 에이전트가 대화에서 제 기억을 꺼내는 범위는
 *    그대로 두었다(결정 노트 「아직 정하지 않은 것」).
 */
export const audienceSeesSpace = (audience: Audience, space: SpaceScope, roster: Roster): boolean =>
{
    // ⚠ 걷은 자리의 세션은 아무 공간도 보지 못한다(2026-11-20)
    if (audience.kind === "nobody")
    {
        return false;
    }

    if (space.kind === "dm")
    {
        return audience.kind === "person" && audience.userId === space.userId;
    }

    const channel = channelOfSpace(space);

    return channel === undefined || audienceSeesChannel(audience, channel, roster);
};

/** 그 고용한 에이전트가 그 대화에서 읽어도 되는 채널인가. 구성원인 채널 가운데 청중이 함께 볼 수 있는 것이다 */
export const agentReadsChannel = (roster: Roster, instanceId: string, audience: Audience, channel: ChannelScope): boolean =>
    seesChannel(roster, { type: "instance", instanceId }, channel) && audienceSeesChannel(audience, channel, roster);

/** 그 고용한 에이전트가 그 대화에서 읽어도 되는 드라이브 공간인가. 고용한 에이전트가 읽을 수 있는 공간(`canRead`) 가운데 청중이 함께 볼 수 있는 것이다 */
export const agentReadsSpace = (roster: Roster, instanceId: string, audience: Audience, space: SpaceScope): boolean =>
    canRead(roster, { type: "instance", instanceId }, space) && audienceSeesSpace(audience, space, roster);
