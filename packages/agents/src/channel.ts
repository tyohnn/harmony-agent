import { Schema } from "effect";

import type { Actor, ProjectStaffing, Team } from "./team";

/**
 * 채널(10b). 팀마다 팀 채널이 하나, 프로젝트마다 프로젝트 채널이 하나 있다. 채널 본문의 메시지 하나가 스레드의 뿌리이고,
 * 그 아래에서 답하는 에이전트마다 세션이 하나 선다(`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`).
 *
 * ⚠ **에이전트는 채널 본문에 답하지 않는다.** 본문에서 @멘션하면 멘션된 에이전트가 그 메시지 아래 스레드로 답하고,
 *    아무도 호출하지 않으면 채널의 코디네이터(팀 채널은 팀장, 프로젝트 채널은 프로젝트의 코디네이터 에이전트)가 스레드로 받는다.
 * ⚠ **세션의 단위는 (스레드, 에이전트) 하나다.** 같은 스레드에서 같은 에이전트를 다시 호출하면 그 세션을 잇고, 다른
 *    에이전트를 멘션하면 그 에이전트의 세션을 새로 연다.
 * ⚠ 받는 이에게 넘기는 본문에서는 멘션을 뺀다. 멘션은 누구에게 보낼지를 정하는 표시이고 일의 내용이 아니다.
 * ⚠ **코디네이터에게 가는 말은 스레드 세션이 아니라 코디네이터의 채널 세션으로 간다(10c-5).** 본문에 멘션 없이 남긴 말, 본문이나 스레드에서
 *    코디네이터를 멘션한 말, 코디네이터가 마지막으로 받은 스레드에 멘션 없이 남긴 답이 모두 그렇다. 코디네이터의 답은 그 스레드에 선다.
 */
export const ChannelScope = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("team"), teamId: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("project"), projectId: Schema.String }),
]);

export type ChannelScope = typeof ChannelScope.Type;

export const sameChannel = (left: ChannelScope, right: ChannelScope): boolean =>
    left.kind === "team" ? right.kind === "team" && right.teamId === left.teamId : right.kind === "project" && right.projectId === left.projectId;

/** 채널 본문의 메시지 하나. 스레드의 뿌리다. 스레드의 답은 이 메시지를 가리키는 세션들(`threadId`)이다 */
export interface ChannelMessage
{
    readonly id: string;
    readonly tenantId: string;
    readonly channel: ChannelScope;
    readonly author: Actor;
    readonly text: string;
    readonly at: string;
}

/** 메시지 한 줄의 길이. 넘으면 받지 않는다 */
export const CHANNEL_MESSAGE_LIMIT = 20_000;

/**
 * 스레드가 끝났다는 기록(10c-5). 스레드의 에이전트가 일을 마쳤다고 `thread.done` 을 호출하거나 사람이 스레드 칸에서 「완료」를 누르면 선다.
 * 끝난 스레드에 사람이 새 말을 남기면 삭제한다(다시 열림). 스레드는 메시지 하나라 그 뿌리 메시지마다 하나다.
 */
export interface ThreadClosure
{
    readonly tenantId: string;
    /** 스레드의 뿌리 메시지 */
    readonly messageId: string;
    readonly at: string;
    /** 끝낸 이. 에이전트(배포)이거나 사람이다 */
    readonly by: Actor;
    /** 결과 한두 줄. 사람이 「완료」를 눌렀으면 빈 문자열이다 */
    readonly result: string;
}

/** 스레드를 끝낼 때 남기는 결과의 길이 */
export const THREAD_RESULT_LIMIT = 300;

/** 채널에서 호출할 수 있는 에이전트. 배포의 번호와 이름이다 */
export interface Callable
{
    readonly instanceId: string;
    readonly name: string;
}

const instanceIdOf = (actor: Actor): ReadonlyArray<string> => (actor.type === "instance" ? [actor.instanceId] : []);

/**
 * 그 채널의 에이전트 구성원(배포 번호). 팀 채널은 팀원, 프로젝트 채널은 참여한 팀의 팀원 · 초대받은 이 · 코디네이터다.
 * 턴은 팀원이 들어온 턴이고, 같은 배포는 한 번만 선다.
 */
export const channelAgents = (channel: ChannelScope, teams: ReadonlyArray<Team>, project?: ProjectStaffing): ReadonlyArray<string> =>
{
    if (channel.kind === "team")
    {
        return teams.find((team) => team.id === channel.teamId)?.members.flatMap(instanceIdOf) ?? [];
    }

    if (project === undefined)
    {
        return [];
    }

    const ids = [
        ...project.teamIds.flatMap((teamId) => teams.find((team) => team.id === teamId)?.members.flatMap(instanceIdOf) ?? []),
        ...project.invitees.flatMap(instanceIdOf),
        project.coordinator.instanceId,
    ];

    return [...new Set(ids)];
};

/** 채널의 코디네이터 에이전트(배포 번호). 팀 채널은 팀장(없으면 없다), 프로젝트 채널은 그 프로젝트의 코디네이터다 */
export const coordinatorOf = (channel: ChannelScope, teams: ReadonlyArray<Team>, project?: ProjectStaffing): string | undefined =>
{
    if (channel.kind === "team")
    {
        return teams.find((team) => team.id === channel.teamId)?.leadInstanceId;
    }

    return project?.coordinator.instanceId;
};

/** 그 배포가 코디네이터인 채널. 팀장인 팀의 팀 채널과, 코디네이터인 프로젝트의 프로젝트 채널이다 */
export const coordinatedChannels = (instanceId: string, teams: ReadonlyArray<Team>, projects: ReadonlyArray<ProjectStaffing & { readonly id: string }>): ReadonlyArray<ChannelScope> => [
    ...teams.filter((team) => team.leadInstanceId === instanceId).map((team): ChannelScope => ({ kind: "team", teamId: team.id })),
    ...projects
        .filter((project) => project.coordinator.instanceId === instanceId)
        .map((project): ChannelScope => ({ kind: "project", projectId: project.id })),
];

/**
 * 본문에서 멘션한 구성원. `@이름` 이 여럿이면 먼저 적은 것이고, 같은 위치에서 둘이 맞으면(「리서처」와 「리서처 2」) 이름이 긴 것이다.
 *
 * ⚠ 이름에 띄어쓰기가 있어도 그대로 찾는다. 낱말로 끊지 않고 구성원의 이름 전체를 본문에서 찾는다.
 */
export const mentionOf = <T extends { readonly name: string }>(text: string, roster: ReadonlyArray<T>): T | undefined =>
    roster
        .flatMap((member) =>
        {
            const at = text.indexOf(`@${member.name}`);

            return at < 0 || member.name === "" ? [] : [{ member, at }];
        })
        .sort((left, right) => left.at - right.at || right.member.name.length - left.member.name.length)[0]?.member;

/** 받는 이에게 넘길 본문. 멘션 하나와 그 둘레의 빈칸을 뺀다. 멘션만 적었으면 적은 그대로 넘긴다 */
export const withoutMention = (text: string, name: string): string =>
{
    const at = text.indexOf(`@${name}`);
    const rest = at < 0 ? "" : `${text.slice(0, at).trimEnd()} ${text.slice(at + name.length + 1).trimStart()}`.trim();

    return rest === "" ? text.trim() : rest;
};

export type Route<T extends Callable> =
    | { readonly kind: "mentioned"; readonly agent: T; readonly text: string }
    | { readonly kind: "coordinator"; readonly agent: T; readonly text: string }
    /** 채널에 코디네이터가 없다(팀장이 없는 팀 채널). 메시지만 남고 아무도 받지 않는다 */
    | { readonly kind: "nobody" };

/**
 * 채널 본문에 남긴 말을 누가 받는가.
 *
 * - 구성원을 멘션하면 그 에이전트가 받는다. 코디네이터보다 앞선다.
 * - 아무도 호출하지 않거나 코디네이터를 멘션하면 코디네이터가 받는다(팀 채널은 팀장, 프로젝트 채널은 프로젝트의 코디네이터. 사람의 결정).
 * - 코디네이터가 없으면 아무도 받지 않는다. 팀장이 없는 팀 채널이 그렇다. 프로젝트는 항상 코디네이터 에이전트를 둔다.
 */
export const routeOf = <T extends Callable>(
    text: string,
    channel: { readonly kind: ChannelScope["kind"]; readonly roster: ReadonlyArray<T>; readonly coordinator?: T },
): Route<T> =>
{
    const mentioned = mentionOf(text, channel.roster);

    if (mentioned !== undefined && mentioned.instanceId === channel.coordinator?.instanceId)
    {
        return { kind: "coordinator", agent: mentioned, text: withoutMention(text, mentioned.name) };
    }

    if (mentioned !== undefined)
    {
        return { kind: "mentioned", agent: mentioned, text: withoutMention(text, mentioned.name) };
    }

    if (channel.coordinator !== undefined)
    {
        return { kind: "coordinator", agent: channel.coordinator, text: text.trim() };
    }

    return { kind: "nobody" };
};

/** 스레드에서 이미 답하고 있는 세션 하나. 배포 없이 연 세션(코디네이터 v0)은 `instanceId` 가 없다 */
export interface ThreadSession
{
    readonly sessionId: string;
    readonly instanceId?: string;
    /**
     * 코디네이터가 `thread.open` 을 맡을 이 없이 호출해 연 자기 스레드의 세션이면 `true` 다(2026-11-11). 뿌리 메시지를 쓴 배포와 세션의 배포가
     * 같은 스레드 세션이 그렇다. 그 스레드에서 코디네이터에게 가는 말은 채널 세션이 아니라 이 세션이 받는다
     */
    readonly own?: boolean;
}

export type Reply<T extends Callable> =
    | { readonly kind: "continue"; readonly sessionId: string; readonly text: string }
    | { readonly kind: "start"; readonly agent: T; readonly text: string }
    | { readonly kind: "nobody" };

/**
 * 스레드에 남긴 답을 누가 받는가. 세션은 (스레드, 에이전트)마다 하나다.
 *
 * - 구성원을 멘션하면 그 에이전트다. 그 스레드에 그 에이전트의 세션이 있으면 잇고, 없으면 새로 연다.
 * - 아무도 호출하지 않으면 그 스레드에서 마지막으로 호출한 세션을 잇는다(`sessions` 는 연 턴이다).
 * - 스레드에 세션이 없고 아무도 호출하지 않으면 아무도 받지 않는다.
 */
export const replyOf = <T extends Callable>(text: string, roster: ReadonlyArray<T>, sessions: ReadonlyArray<ThreadSession>): Reply<T> =>
{
    const mentioned = mentionOf(text, roster);

    if (mentioned !== undefined)
    {
        const existing = sessions.find((session) => session.instanceId === mentioned.instanceId);
        const rest = withoutMention(text, mentioned.name);

        return existing === undefined ? { kind: "start", agent: mentioned, text: rest } : { kind: "continue", sessionId: existing.sessionId, text: rest };
    }

    const last = sessions.at(-1);

    return last === undefined ? { kind: "nobody" } : { kind: "continue", sessionId: last.sessionId, text: text.trim() };
};

/** 스레드의 답을 코디네이터가 받는다. 코디네이터의 채널 세션으로 간다(10c-5) */
export type ThreadAnswer<T extends Callable> = Reply<T> | { readonly kind: "coordinator"; readonly agent: T; readonly text: string };

/**
 * 스레드에 남긴 답을 누가 받는가(10c-5). `replyOf` 에 코디네이터의 채널 세션을 더한다.
 *
 * - 코디네이터를 멘션하면 코디네이터의 채널 세션이다. 그 스레드에 코디네이터의 옛 스레드 세션이 있어도 그렇다.
 * - 아무도 호출하지 않았는데 그 스레드에서 마지막으로 호출한 이가 코디네이터면 코디네이터의 채널 세션이다.
 * - 다만 그 스레드가 코디네이터의 자기 스레드(`own`, 2026-11-11)면 위 둘은 채널 세션이 아니라 그 스레드 세션을 잇는다.
 * - 그 밖은 `replyOf` 그대로다.
 *
 * ⚠ `sessions` 에는 코디네이터가 그 스레드의 말을 처음 받은 위치에 코디네이터의 줄(채널 세션)을 함께 넣는다. 연 턴이 「마지막으로 호출한 이」를 정한다.
 */
export const threadReplyOf = <T extends Callable>(text: string, roster: ReadonlyArray<T>, sessions: ReadonlyArray<ThreadSession>, coordinator?: T): ThreadAnswer<T> =>
{
    if (coordinator === undefined)
    {
        return replyOf(text, roster, sessions);
    }

    const mentioned = mentionOf(text, roster);
    const own = sessions.find((session) => session.own === true && session.instanceId === coordinator.instanceId);

    if (mentioned?.instanceId === coordinator.instanceId)
    {
        const rest = withoutMention(text, coordinator.name);

        return own === undefined ? { kind: "coordinator", agent: coordinator, text: rest } : { kind: "continue", sessionId: own.sessionId, text: rest };
    }

    if (mentioned === undefined && sessions.at(-1)?.instanceId === coordinator.instanceId)
    {
        return own === undefined ? { kind: "coordinator", agent: coordinator, text: text.trim() } : { kind: "continue", sessionId: own.sessionId, text: text.trim() };
    }

    return replyOf(text, roster, sessions);
};

/** `thread.open` 을 호출한 세션의 종류. DM 세션이거나 코디네이터의 채널 세션이다 */
export type ThreadOpenSeat = "dm" | "channel";

export type ThreadOpenPlan =
    /** 호출한 에이전트 자신의 스레드를 연다 */
    | { readonly kind: "own" }
    /** 맡을 이(그 채널의 다른 에이전트 구성원)에게 스레드를 맡긴다 */
    | { readonly kind: "delegate" }
    /**
     * `dm-member`: DM 에서 채널 없이 맡을 이만 주었다. `dm-channel`: DM 에서 맡을 이 없이 채널만 주었다. `woken`: 사람이 말하지 않은 턴에서 자기 스레드를 열려 했다.
     * `limit`: 그 대화에 끝나지 않은 자기 스레드가 이미 상한(`OWN_THREAD_LIMIT`)만큼 있다
     */
    | { readonly kind: "refused"; readonly reason: "dm-member" | "dm-channel" | "woken" | "limit" };

/**
 * 한 대화(DM 하나 · 코디네이터의 채널 하나)에 에이전트가 열어 둘 수 있는 끝나지 않은 자기 스레드의 수(2026-11-11, 보안 리뷰).
 * 프롬프트 주입을 받은 턴이 자기 스레드를 끝없이 열어 토큰을 쓰지 못하게 막는다. 3은 추천값이라 사람이 바꿀 수 있다.
 */
export const OWN_THREAD_LIMIT = 3;

/**
 * `thread.open` 이 무엇을 할지(2026-11-11, `docs/decisions/2026-11-11-스레드를-여는-도구는-thread-open-하나이고-맡을-이를-비우면-자기-스레드다.md`).
 * 맡을 이를 비우면 자기 스레드이고, 채우면 맡기기다.
 *
 * ⚠ **DM 의 스레드는 그 에이전트 자신의 것이다.** DM 에서 맡기려면 채널을 함께 적어 그 채널에 스레드를 연다(DM 에서 받은 일을 팀에 넘기는 경로).
 *    그 채널의 코디네이터인지와 DM 을 연 사람의 허락은 커널이 확인한다.
 * ⚠ **자기 스레드는 사람이 말한 턴에서만 연다**(`byPerson`). 스레드 끝 알림 · 시계가 실행한 턴에서 열 수 있으면 스레드 끝 → 실행하기 → 새 스레드의
 *    고리가 사람 없이 끝없이 실행된다. 맡기기는 지금처럼 말 전하기의 사슬(`nextRelay`)이 막는다.
 * ⚠ **끝나지 않은 자기 스레드는 대화마다 `OWN_THREAD_LIMIT` 개까지다**(`openOwn`). 사람이 말한 턴 하나에서도 자기 스레드를 여러 번 열 수 있어서다.
 *    수는 커널이 센다. 사람이 연 스레드 · 맡긴 스레드 · 끝난 스레드는 세지 않고, 끝났다가 사람이 답해 다시 열린 스레드는 센다.
 */
export const threadOpenPlan = (input: { readonly seat: ThreadOpenSeat; readonly member: boolean; readonly channel: boolean; readonly byPerson: boolean; readonly openOwn: number }): ThreadOpenPlan =>
{
    if (input.member)
    {
        return input.seat === "dm" && !input.channel ? { kind: "refused", reason: "dm-member" } : { kind: "delegate" };
    }

    if (input.seat === "dm" && input.channel)
    {
        return { kind: "refused", reason: "dm-channel" };
    }

    if (!input.byPerson)
    {
        return { kind: "refused", reason: "woken" };
    }

    return input.openOwn < OWN_THREAD_LIMIT ? { kind: "own" } : { kind: "refused", reason: "limit" };
};
