import { randomUUID } from "node:crypto";

import { canCallAgents, canSeeChannel, CHANNEL_MESSAGE_LIMIT, channelAgents, channelKey, coordinatedChannels, coordinatorOf, replyOf, routeOf, type Actor, type Callable, type ChannelMessage, type ChannelScope, type Project, type Route } from "@os-playground/agents";

import { listSessions, type SessionSummary } from "./catalog";
import { ensureTenant, personOf, type KernelConfig } from "./config";
import { sendMessage, startInstanceSession, startSession, type OutgoingMessage } from "./turns";

/** 이름을 모르는 사람(조직에서 빠졌거나 이름을 적지 않은 사람) */
const PERSON = "사람";

/**
 * 채널(10b). 팀 채널과 프로젝트 채널의 본문 메시지를 남기고, 받는 이를 골라 그 메시지 아래 스레드의 세션을 연다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`).
 *
 * ⚠ **받는 이는 도메인의 `routeOf` · `replyOf` 가 고른다.** 부른 구성원이 먼저이고, 아무도 부르지 않으면 코디네이터(팀 채널은 팀장,
 *    프로젝트 채널은 진행 담당)다. 프로젝트에 에이전트 진행 담당이 없으면 9단계의 코디네이터 v0 처럼 배포 없는 세션이 받는다.
 * ⚠ **세션은 (스레드, 배포)마다 하나다.** 받는 이에게는 멘션을 뺀 글이 첫 말로 간다. 브리핑과 채널을 읽는 도구는 10c 의 일이다.
 * ⚠ 프로젝트 채널의 스레드 세션은 그 프로젝트의 세션이기도 하다(`projectId`). 사이드바의 DM 에 서지 않게 하고, 프로젝트의
 *    스레드 목록이 그대로 읽힌다.
 * ⚠ 9단계에 코디네이터에게 한 말(`project.messages`)은 스레드 하나짜리 옛 메시지(`legacy`)로 본문에 함께 선다. 그 스레드에는
 *    본문에서 답하지 않고 세션 화면에서 잇는다.
 * ⚠ 메시지를 쓰는 이는 부른 사람(`personOf`)이다. 시스템은 본문에 사람의 말을 남기지 못한다.
 */
export type { ChannelMessage, ChannelScope } from "@os-playground/agents";

/** 스레드에서 답하는 세션 하나. 배포 없이 연 세션은 `instanceId` 가 없고 이름이 「코디네이터」다 */
export interface ThreadReply
{
    readonly sessionId: string;
    readonly instanceId?: string;
    readonly name: string;
    readonly status: SessionSummary["status"];
    readonly summary: string;
    /** 그 세션에서 사람이 한 말의 수. 첫 말은 본문의 메시지이거나 스레드의 답이다 */
    readonly said: number;
    readonly startedAt: string;
    readonly updatedAt: string;
}

/** 본문의 메시지 한 줄과 그 아래 스레드 */
export interface ChannelPost
{
    readonly id: string;
    readonly at: string;
    readonly text: string;
    readonly author: { readonly type: Actor["type"]; readonly name: string };
    readonly threads: ReadonlyArray<ThreadReply>;
    /** 9단계에 코디네이터에게 한 말이다. 본문에서 스레드에 답하지 못한다 */
    readonly legacy: boolean;
}

/** 코디네이터의 채널 세션 하나(10c-4). 채널마다 하루에 하나다 */
export interface ChannelDaySession
{
    readonly sessionId: string;
    /** 그 채널의 시간대로 센 날짜(`2026-11-05`) */
    readonly day: string;
    readonly status: SessionSummary["status"];
}

export interface ChannelFeed
{
    readonly channel: ChannelScope;
    readonly name: string;
    /** 코디네이터의 채널 세션들. 날짜가 늦은 것이 먼저다 */
    readonly days: ReadonlyArray<ChannelDaySession>;
    /** 이 채널의 코디네이터 에이전트. 팀 채널은 팀장, 프로젝트 채널은 에이전트 진행 담당이다 */
    readonly coordinator?: Callable;
    /** @멘션으로 부를 수 있는 에이전트 구성원 */
    readonly roster: ReadonlyArray<Callable>;
    readonly posts: ReadonlyArray<ChannelPost>;
}

/** 코디네이터 v0(배포 없는 세션)가 스레드에 설 때의 이름 */
export const UNSTAFFED_NAME = "코디네이터";

interface Context
{
    readonly name: string;
    readonly project?: Project;
    readonly roster: ReadonlyArray<Callable>;
    readonly coordinator?: Callable;
    readonly names: ReadonlyMap<string, string>;
    /** 부르는 쪽이 그 채널의 구성원이라 에이전트를 부를 수 있다(12b) */
    readonly member: boolean;
}

/** 채널의 이름 · 구성원 · 코디네이터. 그 테넌트에 없는 팀이나 프로젝트면 `undefined` 다 */
const contextOf = async (channel: ChannelScope, config: KernelConfig): Promise<Context | undefined> =>
{
    const [teams, instances, members, projects] = await Promise.all([
        config.store.listTeams(config.tenantId),
        config.store.listInstances(config.tenantId),
        config.store.listMembers(config.tenantId),
        config.store.listProjects(config.tenantId),
    ]);
    const people = { members, instanceIds: instances.map((instance) => instance.id), teams, projects };

    // ⚠ 볼 수 없는 채널은 없는 채널이다(부재). 본문 읽기 · 말 남기기 · 스레드에 답하기가 모두 이 자리를 지난다
    if (!canSeeChannel(config.principal, channel, people))
    {
        return undefined;
    }

    const project = channel.kind === "project" ? projects.find((each) => each.id === channel.projectId) : undefined;
    const name = channel.kind === "team" ? teams.find((team) => team.id === channel.teamId)?.name : project?.name;

    if (name === undefined)
    {
        return undefined;
    }

    const names = new Map<string, string>([
        ...instances.map((instance) => [instance.id, instance.name] as const),
        ...members.map((member) => [member.userId, member.name ?? PERSON] as const),
    ]);
    const roster = channelAgents(channel, teams, project).flatMap((instanceId) =>
    {
        const found = names.get(instanceId);

        return found === undefined ? [] : [{ instanceId, name: found }];
    });
    const coordinatorId = coordinatorOf(channel, teams, project);
    const coordinator = roster.find((member) => member.instanceId === coordinatorId);

    return { name, roster, names, member: canCallAgents(config.principal, channel, people), ...(project === undefined ? {} : { project }), ...(coordinator === undefined ? {} : { coordinator }) };
};

const replyOfSession = (session: SessionSummary, names: ReadonlyMap<string, string>): ThreadReply => ({
    sessionId: session.id,
    ...(session.instanceId === undefined ? {} : { instanceId: session.instanceId }),
    name: session.instanceId === undefined ? UNSTAFFED_NAME : (names.get(session.instanceId) ?? UNSTAFFED_NAME),
    status: session.status,
    summary: session.summary,
    said: session.said ?? 0,
    startedAt: session.startedAt,
    updatedAt: session.updatedAt,
});

const byStart = (left: SessionSummary, right: SessionSummary): number => left.startedAt.localeCompare(right.startedAt);

/** 채널 본문과 메시지마다의 스레드. 그 테넌트에 없는 채널이면 `undefined` 다 */
export const channelFeed = async (channel: ChannelScope, config: KernelConfig): Promise<ChannelFeed | undefined> =>
{
    const context = await contextOf(channel, config);

    if (context === undefined)
    {
        return undefined;
    }

    const messages = await config.store.listChannelMessages(config.tenantId, channel);
    const threads = [...await listSessions(config, { threadIds: messages.map((message) => message.id) })].sort(byStart);
    const days = context.coordinator === undefined ? [] : (await listSessions(config, { instanceId: context.coordinator.instanceId })).flatMap((session): ReadonlyArray<ChannelDaySession> =>
        (session.channel?.key === channelKey(channel) ? [{ sessionId: session.id, day: session.channel.day, status: session.status }] : []));
    const legacy = context.project?.messages ?? [];
    const legacyThreads = legacy.length === 0 ? [] : await listSessions(config, { projectId: context.project?.id ?? "" });
    const posts: ReadonlyArray<ChannelPost> = [
        ...messages.map((message) => ({
            id: message.id,
            at: message.at,
            text: message.text,
            author: { type: message.author.type, name: context.names.get(message.author.type === "user" ? message.author.userId : message.author.instanceId) ?? PERSON },
            threads: threads.filter((session) => session.threadId === message.id).map((session) => replyOfSession(session, context.names)),
            legacy: false,
        })),
        ...legacy.map((message) => ({
            id: `legacy-${message.threadId}`,
            at: message.at,
            text: message.text,
            author: { type: "user" as const, name: PERSON },
            threads: legacyThreads.filter((session) => session.id === message.threadId).map((session) => replyOfSession(session, context.names)),
            legacy: true,
        })),
    ];

    return {
        channel,
        name: context.name,
        days: [...days].sort((left, right) => right.day.localeCompare(left.day)),
        roster: context.roster,
        ...(context.coordinator === undefined ? {} : { coordinator: context.coordinator }),
        posts: [...posts].sort((left, right) => left.at.localeCompare(right.at)),
    };
};

export type Posted =
    | { readonly kind: "posted"; readonly id: string; readonly route: Route<Callable>["kind"]; readonly sessionId?: string }
    /** 그 채널의 구성원이 아니다. 에이전트를 부르려면 들어와야 한다(12b) */
    | { readonly kind: "not-member" }
    | { readonly kind: "missing" }
    | { readonly kind: "invalid" };

/** 받는 이의 세션을 그 스레드 아래에 연다. 없는 배포면 `undefined` 다 */
const openThread = async (
    agent: Callable | undefined,
    message: OutgoingMessage,
    scope: { readonly threadId: string; readonly projectId?: string },
    config: KernelConfig,
): Promise<string | undefined> =>
    agent === undefined ? (await startSession(message, config, scope)).id : (await startInstanceSession(agent.instanceId, message, config, scope))?.id;

const fits = (text: string): boolean => text.trim() !== "" && text.length <= CHANNEL_MESSAGE_LIMIT;

/**
 * 채널 본문에 말을 남긴다. 받는 이가 있으면 그 메시지 아래 스레드에 받는 이의 세션을 연다.
 * 그 테넌트에 없는 채널이면 `missing`, 빈 말이나 너무 긴 말이면 `invalid` 다.
 */
export const postToChannel = async (channel: ChannelScope, message: OutgoingMessage, config: KernelConfig, now: Date = new Date()): Promise<Posted> =>
{
    if (!fits(message.text))
    {
        return { kind: "invalid" };
    }

    const person = personOf(config);

    if (person === undefined)
    {
        return { kind: "invalid" };
    }

    await ensureTenant(config);

    const context = await contextOf(channel, config);

    if (context?.member === false)
    {
        return { kind: "not-member" };
    }

    const posted = context === undefined
        ? undefined
        : await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel, author: { type: "user", userId: person.userId }, text: message.text.trim(), at: now.toISOString() });

    if (context === undefined || posted === undefined)
    {
        return { kind: "missing" };
    }

    const route = routeOf(posted.text, { kind: channel.kind, roster: context.roster, ...(context.coordinator === undefined ? {} : { coordinator: context.coordinator }) });
    const scope = { threadId: posted.id, ...(channel.kind === "project" ? { projectId: channel.projectId } : {}) };
    const sessionId = route.kind === "nobody" ? undefined : await openThread(route.kind === "unstaffed" ? undefined : route.agent, { ...message, text: route.text }, scope, config);

    return { kind: "posted", id: posted.id, route: route.kind, ...(sessionId === undefined ? {} : { sessionId }) };
};

export type Replied =
    | { readonly kind: "continued" | "started"; readonly sessionId: string }
    | { readonly kind: "nobody" }
    | { readonly kind: "missing" }
    | { readonly kind: "invalid" };

/**
 * 스레드에 답한다. 부른 구성원의 세션을 잇거나 새로 열고, 아무도 부르지 않으면 그 스레드에서 마지막으로 부른 세션을 잇는다.
 * 없는 메시지면 `missing`, 받는 이가 없으면 `nobody` 다.
 */
export const replyInThread = async (messageId: string, message: OutgoingMessage, config: KernelConfig): Promise<Replied | { readonly kind: "not-member" }> =>
{
    if (!fits(message.text))
    {
        return { kind: "invalid" };
    }

    const root = await config.store.getChannelMessage(config.tenantId, messageId);
    const context = root === undefined ? undefined : await contextOf(root.channel, config);

    if (root === undefined || context === undefined)
    {
        return { kind: "missing" };
    }

    if (!context.member)
    {
        return { kind: "not-member" };
    }

    const sessions = [...await config.store.listSessions(config.tenantId, { threadIds: [messageId] })]
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
        .map((session) => ({ sessionId: session.id, ...(session.instanceId === undefined ? {} : { instanceId: session.instanceId }) }));
    const reply = replyOf(message.text, context.roster, sessions);

    switch (reply.kind)
    {
        case "nobody":
            return reply;
        case "continue":
            return (await sendMessage(reply.sessionId, { ...message, text: reply.text }, config)) === "missing" ? { kind: "missing" } : { kind: "continued", sessionId: reply.sessionId };
        case "start":
        {
            const scope = { threadId: root.id, ...(root.channel.kind === "project" ? { projectId: root.channel.projectId } : {}) };
            const sessionId = await openThread(reply.agent, { ...message, text: reply.text }, scope, config);

            return sessionId === undefined ? { kind: "missing" } : { kind: "started", sessionId };
        }
    }
};

/**
 * 그 배포를 스레드에 부른다. 그 스레드에 그 배포의 세션이 있으면 잇고, 없으면 연다. 세션은 (스레드, 배포)마다 하나다.
 * 코디네이터가 일을 넘기는 도구(10c)가 멘션 없이 부르는 길이다. 그 채널의 구성원이 아니거나 없는 메시지면 `missing` 이다.
 */
export const callIntoThread = async (messageId: string, instanceId: string, message: OutgoingMessage, config: KernelConfig): Promise<Replied> =>
{
    if (!fits(message.text))
    {
        return { kind: "invalid" };
    }

    const root = await config.store.getChannelMessage(config.tenantId, messageId);
    const context = root === undefined ? undefined : await contextOf(root.channel, config);
    const agent = context?.roster.find((member) => member.instanceId === instanceId);

    if (root === undefined || agent === undefined)
    {
        return { kind: "missing" };
    }

    const existing = (await config.store.listSessions(config.tenantId, { threadIds: [messageId], instanceId }))[0];

    if (existing !== undefined)
    {
        return (await sendMessage(existing.id, message, config)) === "missing" ? { kind: "missing" } : { kind: "continued", sessionId: existing.id };
    }

    const sessionId = await openThread(agent, message, { threadId: root.id, ...(root.channel.kind === "project" ? { projectId: root.channel.projectId } : {}) }, config);

    return sessionId === undefined ? { kind: "missing" } : { kind: "started", sessionId };
};

/** 채널 본문의 메시지를 남긴 차례로 읽는다. 채널을 읽고 찾는 도구(10c)가 쓴다. 그 테넌트에 없는 채널이면 빈 목록이다 */
export const channelMessages = async (channel: ChannelScope, config: KernelConfig): Promise<ReadonlyArray<ChannelMessage>> =>
    config.store.listChannelMessages(config.tenantId, channel);

/** 그 배포가 코디네이터인 채널(팀장인 팀 · 진행 담당인 프로젝트) */
export const coordinatedBy = async (instanceId: string, config: KernelConfig): Promise<ReadonlyArray<ChannelScope>> =>
{
    const [teams, projects] = await Promise.all([config.store.listTeams(config.tenantId), config.store.listProjects(config.tenantId)]);

    return coordinatedChannels(instanceId, teams, projects);
};
