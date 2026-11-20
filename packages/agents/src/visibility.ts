import { sameChannel, type ChannelScope } from "./channel";
import type { Principal } from "./identity";
import { canControlProject } from "./project-control";
import { inOrg, isOrgOwner, isParticipant, isTeamMember, visibilityOf, type Actor, type ChannelVisibility, type Roster } from "./team";

/**
 * 조직 안에서 누가 무엇을 보는가(12 · 12b). 채널 · 스레드 · 세션을 볼 수 있는지는 이 파일의 판정만 쓰고, 커널의 목록 · 상세 · 창구가 모두
 * 이 판정을 지난다(`docs/decisions/2026-11-05-조직-안의-채널은-공개와-비공개로-나누고-DM-은-그-사람-것이며-에이전트는-보는-사람의-범위-안에서만-꺼낸다.md`).
 *
 * ⚠ **조직 사이의 격리는 여기서 하지 않는다.** DB 가 모든 읽기를 조직으로 좁히고, 다른 조직의 행은 없는 것으로 답한다. 이 함수들은
 *    이미 같은 조직의 행과 그 조직의 명부(`Roster`)만 받는다.
 * ⚠ **대화의 주인은 대화가 열린 자리가 정한다.** 채널의 스레드와 코디네이터의 채널 세션은 그 채널 것이라 그 채널을 볼 수 있는 사람이 모두
 *    보고(Slack), DM 과 배포된 에이전트 없는 「최근 세션」은 연 사람 것이라 그 사람만 본다(ChatGPT). 사람 없이 열렸고 채널에도 서지 않은 세션(일정 ·
 *    웹훅 · 앱 이벤트로 실행한 배포된 에이전트의 세션)은 조직의 누구나 본다.
 * ⚠ **채널은 공개와 비공개다.** 공개 채널은 조직의 사람 누구나 보고, 비공개 채널은 구성원만 본다. 채널을 볼 수 있는 사람이 곧 그 채널의
 *    드라이브 공간을 읽을 수 있는 사람이라 드라이브의 `canRead` 도 `seesChannel` 을 호출한다.
 * ⚠ **조직의 소유자는 비공개 채널과 남의 DM 도 본다.** 10a 의 드라이브 규칙(소유자는 모든 공간을 읽는다)을 12b 는 바꾸지 않았다. 정해지면
 *    `isOrgOwner` 를 호출하는 두 자리만 고친다.
 * ⚠ 스레드는 채널의 메시지 하나라서 채널을 볼 수 있으면 스레드도 본다.
 */
export type { ChannelVisibility } from "./team";

/** 그 채널이 명부에 있으면 공개 여부를, 없으면 `undefined` 를 돌려준다 */
export const channelVisibility = (roster: Roster, channel: ChannelScope): ChannelVisibility | undefined =>
{
    if (channel.kind === "team")
    {
        const team = roster.teams.find((each) => each.id === channel.teamId);

        return team === undefined ? undefined : visibilityOf(team);
    }

    const project = roster.projects.find((each) => each.id === channel.projectId);

    return project === undefined ? undefined : visibilityOf(project);
};

/** 채널의 구성원인가. 팀 채널은 팀원, 프로젝트 채널은 참여한 이(참여한 팀의 팀원 · 초대받은 이 · 코디네이터)다 */
export const isChannelMember = (roster: Roster, channel: ChannelScope, actor: Actor): boolean =>
{
    if (channel.kind === "team")
    {
        const team = roster.teams.find((each) => each.id === channel.teamId);

        return team !== undefined && isTeamMember(team, actor);
    }

    const project = roster.projects.find((each) => each.id === channel.projectId);

    return project !== undefined && isParticipant(project, roster.teams, actor);
};

/**
 * 판정받는 쪽(사람 · 배포된 에이전트)이 그 채널을 보는가. 드라이브의 팀 · 프로젝트 공간을 읽는 판정도 이것이다.
 *
 * - 조직 밖의 이와 명부에 없는 채널은 보지 못한다.
 * - 조직의 소유자는 모든 채널을 본다.
 * - 사람은 공개 채널을 모두 보고, 비공개 채널은 구성원일 때만 본다.
 * - 에이전트는 공개 여부와 상관없이 구성원인 채널만 본다. 에이전트가 채널에 드는 길은 팀원이 되거나 초대받는 것이다.
 */
export const seesChannel = (roster: Roster, actor: Actor, channel: ChannelScope): boolean =>
{
    const visibility = channelVisibility(roster, channel);

    if (visibility === undefined || !inOrg(roster, actor))
    {
        return false;
    }

    if (isOrgOwner(roster, actor) || (actor.type === "user" && visibility === "public"))
    {
        return true;
    }

    return isChannelMember(roster, channel, actor);
};

const personActor = (principal: Extract<Principal, { kind: "person" }>): Actor => ({ type: "user", userId: principal.userId });

/** 호출하는 쪽이 그 채널을 보는가. 시스템은 명부에 있는 채널을 모두 본다. 볼 수 없는 채널은 목록에서 빠지고 상세는 없는 것이다 */
export const canSeeChannel = (principal: Principal, channel: ChannelScope, roster: Roster): boolean =>
    principal.kind === "system" ? channelVisibility(roster, channel) !== undefined : seesChannel(roster, personActor(principal), channel);

/**
 * 그 채널에서 에이전트를 멘션할 수 있는가(본문에 말 남기기 · 스레드에 답하기 · 댓글). 팀 채널은 그 채널의 구성원이어야 한다(사람의 결정). 호출한 사람이
 * 그 턴의 비용과 승인의 주인이다. 소유자도 구성원이어야 호출한다.
 *
 * ⚠ **프로젝트 채널은 만든 사람만 호출한다**(2026-11-18, `canControlProject`). 초대받은 구성원과 소유자도 보기만 한다.
 */
export const canCallAgents = (principal: Principal, channel: ChannelScope, roster: Roster): boolean =>
{
    if (principal.kind === "system")
    {
        return channelVisibility(roster, channel) !== undefined;
    }

    if (channel.kind === "project")
    {
        const project = roster.projects.find((each) => each.id === channel.projectId);

        return project !== undefined && inOrg(roster, personActor(principal)) && canControlProject(project, principal);
    }

    return isChannelMember(roster, channel, personActor(principal));
};

/**
 * 한 번에 들어올 수 있는가. 공개 팀 채널이고, 아직 구성원이 아닌 조직의 사람이다. 비공개 채널은 구성원이 더해 준다.
 * 프로젝트 채널은 들어오는 길이 없다(2026-11-19). 프로젝트는 만든 사람 하나의 것이고 다른 조직원은 공개 프로젝트를 보기만 한다(`canControlProject`).
 */
export const canJoinChannel = (principal: Principal, channel: ChannelScope, roster: Roster): boolean =>
    channel.kind === "team"
    && principal.kind === "person"
    && inOrg(roster, personActor(principal))
    && channelVisibility(roster, channel) === "public"
    && !isChannelMember(roster, channel, personActor(principal));

/** 세션이 선 자리. 커널이 세션의 기록에서 찾아 넘긴다 */
export interface SessionSeat
{
    /** 세션을 연 사람. 사람 없이 연 세션에는 없다 */
    readonly openedBy?: string;
    /** 세션이 선 채널: 스레드의 채널 · 코디네이터의 채널 세션이 머리에 적은 채널 · 옛 프로젝트 스레드의 프로젝트 */
    readonly channel?: ChannelScope;
}

/**
 * 대화를 보는 사람들(청중). 세션을 누가 보는지와, 그 세션의 에이전트가 무엇을 꺼낼 수 있는지(`audience.ts`)를 함께 정한다.
 *
 * - `channel`: 채널의 스레드 · 코디네이터의 채널 세션. 그 채널을 볼 수 있는 사람들이다.
 * - `person`: DM · 배포된 에이전트 없는 「최근 세션」. 연 사람 하나다.
 * - `org`: 사람 없이 열렸고 채널에도 서지 않은 세션(스케줄러 · 웹훅 · 앱 이벤트로 실행한 배포된 에이전트의 세션, 12 전의 세션). 조직의 누구나 본다.
 */
export type Audience =
    | { readonly kind: "channel"; readonly channel: ChannelScope }
    | { readonly kind: "person"; readonly userId: string }
    | { readonly kind: "org" };

export const audienceOf = (seat: SessionSeat): Audience =>
{
    if (seat.channel !== undefined)
    {
        return { kind: "channel", channel: seat.channel };
    }

    return seat.openedBy === undefined ? { kind: "org" } : { kind: "person", userId: seat.openedBy };
};

export const sameAudience = (left: Audience, right: Audience): boolean =>
{
    switch (left.kind)
    {
        case "channel":
            return right.kind === "channel" && sameChannel(left.channel, right.channel);
        case "person":
            return right.kind === "person" && right.userId === left.userId;
        case "org":
            return right.kind === "org";
    }
};

/** 호출하는 쪽이 그 청중에 드는가. 시스템은 늘 든다 */
export const inAudience = (principal: Principal, audience: Audience, roster: Roster): boolean =>
{
    if (principal.kind === "system")
    {
        return true;
    }

    switch (audience.kind)
    {
        case "channel":
            return canSeeChannel(principal, audience.channel, roster);
        case "person":
            // ⚠ 연 사람도 명부에 있어야 한다. 조직에서 빠진 사람의 DM 은 남지만 그 사람에게도 보이지 않는다(12c)
            return (audience.userId === principal.userId && inOrg(roster, personActor(principal))) || isOrgOwner(roster, personActor(principal));
        case "org":
            return inOrg(roster, personActor(principal));
    }
};

/** 호출하는 쪽이 그 세션을 보는가. 볼 수 없는 세션은 목록에서 빠지고 상세는 없는 것이다(부재) */
export const canSeeSession = (principal: Principal, seat: SessionSeat, roster: Roster): boolean => inAudience(principal, audienceOf(seat), roster);

/**
 * 그 승인 질문에 답할 수 있는가. 공유 스레드의 승인은 그 턴을 시작한 사람만 한다(사람의 결정). 다른 구성원에게는 기다리는 중으로만 보인다.
 *
 * ⚠ 사람 없이 시작한 턴(에이전트가 전한 말 · 스케줄러 · 웹훅)은 시작한 사람이 없다. 그때는 그 세션을 볼 수 있는 사람이 답한다. 그 세션을
 *    볼 수 있는지는 호출하는 쪽이 먼저 판정한다(`canSeeSession`).
 */
export const canApprove = (principal: Principal, startedBy: string | undefined): boolean =>
    startedBy === undefined || (principal.kind === "person" && principal.userId === startedBy);
