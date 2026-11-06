import { channelKey, channelOfKey } from "./channel-memory";
import { sameChannel, type ChannelScope } from "./channel";
import { canRead, channelOfSpace, type SpaceScope } from "./drive";
import { ORG_MEMORY } from "./memory";
import { visibilityOf, type Roster } from "./team";
import { channelVisibility, seesChannel, type Audience } from "./visibility";

/**
 * 에이전트는 그 대화를 보는 사람이 볼 수 없는 것을 꺼내지 않는다(12b, 사람의 결정). 대화를 보는 사람들(청중, `Audience`)이 함께 볼 수 있는
 * 채널 · 드라이브 공간 · 기억의 범위를 셈한다. 시스템 도구(`channel.read` · `channel.search` · `drive.*`)와 차례 앞에 펼치는 기억이 이 판정을 지난다
 * (`docs/decisions/2026-11-05-조직-안의-채널은-공개와-비공개로-나누고-DM-은-그-사람-것이며-에이전트는-보는-사람의-범위-안에서만-꺼낸다.md`).
 *
 * | 청중 | 읽는 채널 · 공간 | 펼치는 기억 | 적는 기억 |
 * |---|---|---|---|
 * | 채널(공개) | 그 채널과 공개 채널 | 조직 공개 | 조직 공개 |
 * | 채널(비공개) | 그 채널과 공개 채널 | 그 채널 · 조직 공개 | 그 채널 |
 * | 사람(DM · 최근 세션) | 그 사람이 볼 수 있는 채널 | 그 사람 · 조직 공개 · 그 사람이 볼 수 있는 비공개 채널 | 그 사람 |
 * | 조직(사람 없는 세션) | 공개 채널 | 조직 공개 | 조직 공개 |
 *
 * ⚠ **에이전트의 자격이 먼저다.** 청중의 범위는 위의 상한일 뿐이고, 에이전트는 그 안에서도 자기가 구성원인 채널 · 읽을 수 있는 공간만 읽는다.
 * ⚠ **공용 공간은 조직의 누구나 본다.** 그래서 어느 청중에게도 열린다.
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
    }
};

/**
 * 청중이 함께 볼 수 있는 드라이브 공간인가. 팀 · 프로젝트 공간은 그 채널을 따른다. 공용 · 에이전트 공간은 조직의 누구나 보고, DM 공간은
 * 그 사람의 DM 에서만 본다.
 */
export const audienceSeesSpace = (audience: Audience, space: SpaceScope, roster: Roster): boolean =>
{
    if (space.kind === "dm")
    {
        return audience.kind === "person" && audience.userId === space.userId;
    }

    const channel = channelOfSpace(space);

    return channel === undefined || audienceSeesChannel(audience, channel, roster);
};

/** 그 배포가 그 대화에서 읽어도 되는 채널인가. 구성원인 채널 가운데 청중이 함께 볼 수 있는 것이다 */
export const agentReadsChannel = (roster: Roster, instanceId: string, audience: Audience, channel: ChannelScope): boolean =>
    seesChannel(roster, { type: "instance", instanceId }, channel) && audienceSeesChannel(audience, channel, roster);

/** 그 배포가 그 대화에서 읽어도 되는 드라이브 공간인가. 배포가 읽을 수 있는 공간(`canRead`) 가운데 청중이 함께 볼 수 있는 것이다 */
export const agentReadsSpace = (roster: Roster, instanceId: string, audience: Audience, space: SpaceScope): boolean =>
    canRead(roster, { type: "instance", instanceId }, space) && audienceSeesSpace(audience, space, roster);

/**
 * 에이전트의 기억의 범위. 조직 공개 하나, 비공개 채널마다 하나, DM 의 사람마다 하나다. 배포의 메모리 저장소 안에서 범위가 갈린다.
 *
 * ⚠ 범위가 없던 지난 기억(12b 전)은 조직 공개다(`ORG_MEMORY`).
 */
export type MemoryScope =
    | { readonly kind: "org" }
    | { readonly kind: "channel"; readonly channel: ChannelScope }
    | { readonly kind: "person"; readonly userId: string };

export { ORG_MEMORY } from "./memory";

const PERSON = /^person:([^\s:]+)$/;

/** 범위의 열쇠: `org` · `team:<팀 번호>` · `project:<프로젝트 번호>` · `person:<사람 번호>` */
export const memoryScopeKey = (scope: MemoryScope): string =>
{
    switch (scope.kind)
    {
        case "org":
            return ORG_MEMORY;
        case "channel":
            return channelKey(scope.channel);
        case "person":
            return `person:${scope.userId}`;
    }
};

export const memoryScopeOfKey = (key: string): MemoryScope | undefined =>
{
    if (key === ORG_MEMORY)
    {
        return { kind: "org" };
    }

    const person = PERSON.exec(key)?.[1];

    if (person !== undefined)
    {
        return { kind: "person", userId: person };
    }

    const channel = channelOfKey(key);

    return channel === undefined ? undefined : { kind: "channel", channel };
};

/** 지금 대화의 기억을 적는 범위. 비공개 채널은 그 채널, DM 은 그 사람, 나머지는 조직 공개다 */
export const memoryWriteScope = (audience: Audience, roster: Roster): MemoryScope =>
{
    switch (audience.kind)
    {
        case "channel":
            return channelVisibility(roster, audience.channel) === "private" ? { kind: "channel", channel: audience.channel } : { kind: "org" };
        case "person":
            return { kind: "person", userId: audience.userId };
        case "org":
            return { kind: "org" };
    }
};

/** 그 사람이 볼 수 있는 비공개 채널. 팀 차례, 그다음 프로젝트 차례다 */
const privateChannelsOf = (roster: Roster, userId: string): ReadonlyArray<ChannelScope> =>
    [
        ...roster.teams.filter((team) => visibilityOf(team) === "private").map((team): ChannelScope => ({ kind: "team", teamId: team.id })),
        ...roster.projects.filter((project) => visibilityOf(project) === "private").map((project): ChannelScope => ({ kind: "project", projectId: project.id })),
    ].filter((channel) => seesChannel(roster, { type: "user", userId }, channel));

/**
 * 지금 대화에 펼칠 기억의 범위. 쓰는 범위가 맨 앞이고, 나머지는 읽기만 한다. 지금 대화를 보는 사람이 모두 볼 수 있는 범위뿐이다.
 *
 * ⚠ 비공개 채널에서 쓴 기억은 공개 채널 · 다른 비공개 채널 · 그 채널을 보지 못하는 사람의 DM 에 펼쳐지지 않는다.
 */
export const memoryReadScopes = (audience: Audience, roster: Roster): ReadonlyArray<MemoryScope> =>
{
    const write = memoryWriteScope(audience, roster);
    const rest: ReadonlyArray<MemoryScope> = audience.kind === "person"
        ? [{ kind: "org" }, ...privateChannelsOf(roster, audience.userId).map((channel): MemoryScope => ({ kind: "channel", channel }))]
        : [{ kind: "org" }];

    return [write, ...rest.filter((scope) => memoryScopeKey(scope) !== memoryScopeKey(write))];
};

/**
 * 사람이 배포의 기억을 들여다볼 때 볼 수 있는 범위인가(배포 화면의 메모리). 조직 공개 · 자기 DM · 볼 수 있는 비공개 채널이다.
 * 소유자는 모두 본다(`seesChannel` · 소유자 규칙).
 */
export const personSeesMemory = (roster: Roster, userId: string, key: string): boolean =>
{
    const scope = memoryScopeOfKey(key);
    const owner = roster.members.some((member) => member.userId === userId && member.role === "owner");

    switch (scope?.kind)
    {
        case undefined:
            return owner;
        case "org":
            return true;
        case "person":
            return owner || scope.userId === userId;
        case "channel":
            return seesChannel(roster, { type: "user", userId }, scope.channel);
    }
};
