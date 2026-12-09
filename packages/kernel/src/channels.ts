import { randomUUID } from "node:crypto";

import { canCallAgents, canSeeChannel, CHANNEL_MESSAGE_LIMIT, channelAgents, channelKey, coordinatedChannels, coordinatorOf, rootTaskCards, routeOf, taskThreadReplyOf, type Actor, type Callable, type ChannelMessage, type ChannelMentionCandidate, type ChannelScope, type CoordinatorLine, type Project, type RootTaskCard, type Route, type Task, type ThreadClosure } from "@os-playground/agents";

import { listSessions, type SessionSummary } from "./catalog";
import { coordinatorThreadsOf, ownThread, type ChannelInfo } from "./channel-context";
import { notifyMentionsAfter } from "./channel-mention-notice";
import { projectSessionLines, type ProjectSessionLine } from "./project-sessions";
import { channelMentionCandidates } from "./channel-mentions";
import { sendToChannel } from "./channel-session";
import { coordinatorReplies } from "./channel-thread";
import { reopenThread } from "./channel-wake";
import { ensureTenant, personOf, type KernelConfig } from "./config";
import { sendMessage, startInstanceSession, type OutgoingMessage } from "./turns";

/** 이름을 모르는 사람(조직에서 빠졌거나 이름을 적지 않은 사람) */
const PERSON = "사람";

/**
 * 채널(10b). 프로젝트 채널의 본문 메시지를 남기고, 받는 이를 선택해 그 메시지 아래 스레드의 세션을 연다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`).
 *
 * ⚠ **받는 이는 도메인의 `routeOf` · `threadReplyOf` 가 선택한다.** 호출한 구성원이 먼저이고, 아무도 호출하지 않으면 프로젝트의 코디네이터
 *    에이전트다. 팀 채널은 2026-11-20 에 걷었다.
 * ⚠ **세션은 (스레드, 고용한 에이전트)마다 하나다.** 받는 이에게는 멘션을 뺀 글이 첫 메시지로 간다.
 * ⚠ **코디네이터에게 가는 말은 그 스레드의 세션이 아니라 코디네이터의 채널 세션으로 간다(10c-5).** 말에는 그 스레드와 남긴 사람을 싣고
 *    (`inbound`), 코디네이터의 답은 그 스레드에 코디네이터의 줄(`ThreadReply.lines`)로 선다.
 * ⚠ 프로젝트 채널의 스레드 세션은 그 프로젝트의 세션이기도 하다(`projectId`). 사이드바의 DM 에 서지 않게 하고, 프로젝트의
 *    스레드 목록이 그대로 읽힌다.
 * ⚠ 9단계에 코디네이터에게 한 말(`project.messages`)은 스레드 하나짜리 옛 메시지(`legacy`)로 본문에 함께 선다. 그 스레드에는
 *    본문에서 답하지 않고 세션 화면에서 잇는다.
 * ⚠ 메시지를 쓰는 이는 호출한 사람(`personOf`)이다. 시스템은 본문에 사람의 메시지를 남기지 못한다.
 */
export type { ChannelMessage, ChannelScope } from "@os-playground/agents";

/** 스레드에서 답하는 세션 하나. 고용한 에이전트 없이 연 세션은 `instanceId` 가 없고 이름이 「코디네이터」다 */
export interface ThreadReply
{
    readonly sessionId: string;
    readonly instanceId?: string;
    readonly name: string;
    readonly status: SessionSummary["status"];
    readonly summary: string;
    /** 그 세션에서 사람이 한 말의 수. 첫 메시지는 본문의 메시지이거나 스레드의 답이다 */
    readonly said: number;
    readonly startedAt: string;
    readonly updatedAt: string;
    /** 코디네이터의 줄이면(10c-5) 그 스레드에서 채널 세션이 받은 말과 코디네이터의 답. 세션 번호는 채널 세션이다 */
    readonly lines?: ReadonlyArray<CoordinatorLine>;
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
    /** 끝난 스레드면(10c-5) 끝낸 때 · 끝낸 이의 종류(사람 · 고용한 에이전트)와 이름 · 결과. 사람이 「완료」를 눌렀으면 결과가 비었다 */
    readonly done?: { readonly at: string; readonly type: Actor["type"]; readonly by: string; readonly result: string };
    /** 작업 스레드면(2026-11-23) 그 작업. 채널 본문에는 뿌리 작업만 카드(`taskCards`)로 서고 작은 작업은 보드에서만 본다(화면은 4단계) */
    readonly task?: { readonly id: string; readonly status: Task["status"]; readonly root: boolean };
}

/** 코디네이터의 채널 세션(10c-5). 채널마다 하나다 */
export interface ChannelSessionRef
{
    readonly sessionId: string;
    readonly status: SessionSummary["status"];
    /**
     * 그 세션이 열린 때(2026-11-23, 보드 4단계). 세션의 이벤트 시각은 이때부터 잰 밀리초라, 화면이 뿌리 작업의 카드를 대화의 그 때에 끼울 때 이 값을 더한다
     */
    readonly startedAt: string;
}

export interface ChannelFeed
{
    readonly channel: ChannelScope;
    readonly name: string;
    /** 코디네이터의 채널 세션. 아직 서지 않았거나 코디네이터가 없으면 없다 */
    readonly channelSession?: ChannelSessionRef;
    /** 이 채널의 코디네이터 에이전트. 프로젝트의 코디네이터다 */
    readonly coordinator?: Callable;
    /** @멘션으로 멘션할 수 있는 에이전트 구성원 */
    readonly roster: ReadonlyArray<Callable>;
    /** 입력칸의 `@` 후보. 구성원 에이전트 · 구성원 사람 · 채널에 없는 에이전트 턴이다(`channel-mentions.ts`) */
    readonly mentionable: ReadonlyArray<ChannelMentionCandidate>;
    readonly posts: ReadonlyArray<ChannelPost>;
    /** 프로젝트의 일하는 세션(2026-12-09). 「세션」 탭과 작업의 패널이 이 줄에서 읽는다(`project-sessions.ts`) */
    readonly sessions: ReadonlyArray<ProjectSessionLine>;
    /** 뿌리 작업의 한 줄 카드(2026-11-23, 도메인의 `rootTaskCards`). 상태가 바뀐 때에 선다 */
    readonly taskCards: ReadonlyArray<RootTaskCard>;
}

/**
 * 고용한 에이전트 없이 연 세션(코디네이터 v0)이 스레드에 설 때의 이름. 2026-11-06 전에 코디네이터에게 한 말(`project.messages`)로 연 세션만 그렇다.
 * 새로 그런 세션을 여는 길은 없고(`tellCoordinator` 는 코디네이터 에이전트의 채널 세션에 보낸다), 지난 DB 의 옛 메시지를 읽느라 남긴다
 */
export const UNSTAFFED_NAME = "코디네이터";

interface Context
{
    readonly name: string;
    readonly project?: Project;
    readonly roster: ReadonlyArray<Callable>;
    readonly coordinator?: Callable;
    readonly names: ReadonlyMap<string, string>;
    /** 호출하는 쪽이 그 채널의 구성원이라 에이전트를 멘션할 수 있다(12b) */
    readonly member: boolean;
}

/** 채널의 이름 · 구성원 · 코디네이터. 그 테넌트에 없는 프로젝트면 `undefined` 다 */
const contextOf = async (channel: ChannelScope, config: KernelConfig): Promise<Context | undefined> =>
{
    const [instances, members, projects] = await Promise.all([
        config.store.listAgentInstances(config.tenantId),
        config.store.listMembers(config.tenantId),
        config.store.listProjects(config.tenantId),
    ]);
    const people = { members, instanceIds: instances.map((instance) => instance.id), projects };

    // ⚠ 볼 수 없는 채널은 없는 채널이다(부재). 본문 읽기 · 말 남기기 · 스레드에 답하기가 모두 이 자리를 지난다
    if (!canSeeChannel(config.principal, channel, people))
    {
        return undefined;
    }

    const project = projects.find((each) => each.id === channel.projectId);

    if (project === undefined)
    {
        return undefined;
    }

    const names = new Map<string, string>([
        ...instances.map((instance) => [instance.id, instance.name] as const),
        ...members.map((member) => [member.userId, member.name ?? PERSON] as const),
    ]);
    const roster = channelAgents(project).flatMap((instanceId) =>
    {
        const found = names.get(instanceId);

        return found === undefined ? [] : [{ instanceId, name: found }];
    });
    const coordinatorId = coordinatorOf(project);
    const coordinator = roster.find((member) => member.instanceId === coordinatorId);

    return { name: project.name, roster, names, member: canCallAgents(config.principal, channel, people), project, ...(coordinator === undefined ? {} : { coordinator }) };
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

    // ⚠ 입력칸의 후보는 본문과 따로 읽으므로 함께 읽는다
    const [mentionable, messages, tasks] = await Promise.all([channelMentionCandidates(channel, config), config.store.listChannelMessages(config.tenantId, channel), config.store.listTasks(config.tenantId, { projectId: channel.projectId })]);
    const taskOf = new Map(tasks.flatMap((task) => (task.threadId === undefined ? [] : [[task.threadId, { id: task.id, status: task.status, root: task.parentId === undefined }] as const])));
    const threads = [...await listSessions(config, { threadIds: messages.map((message) => message.id) })].sort(byStart);
    const closures = new Map((await config.store.listThreadClosures(config.tenantId, messages.map((message) => message.id))).map((closure) => [closure.messageId, closure] as const));
    const info = infoOf(channel, context);
    const coordinator = await coordinatorThreadsOf(info, config);
    const lead = coordinator.sessionId === undefined ? undefined : (await listSessions(config, { instanceId: context.coordinator?.instanceId ?? "" })).find((session) => session.id === coordinator.sessionId);
    const legacy = context.project?.messages ?? [];
    const legacyThreads = legacy.length === 0 ? [] : await listSessions(config, { projectId: context.project?.id ?? "" });
    const posts: ReadonlyArray<ChannelPost> = [
        ...messages.map((message) => ({
            id: message.id,
            at: message.at,
            text: message.text,
            author: { type: message.author.type, name: context.names.get(message.author.type === "user" ? message.author.userId : message.author.instanceId) ?? PERSON },
            threads: [...threads.filter((session) => session.threadId === message.id).map((session) => replyOfSession(session, context.names)), ...coordinatorReplies(info, coordinator, message.id)]
                .sort((left, right) => left.startedAt.localeCompare(right.startedAt)),
            legacy: false,
            ...doneOf(closures.get(message.id), context.names),
            ...(taskOf.has(message.id) ? { task: taskOf.get(message.id) } : {}),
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
        ...(lead === undefined ? {} : { channelSession: { sessionId: lead.id, status: lead.status, startedAt: lead.startedAt } }),
        roster: context.roster,
        mentionable,
        ...(context.coordinator === undefined ? {} : { coordinator: context.coordinator }),
        posts: [...posts].sort((left, right) => left.at.localeCompare(right.at)),
        sessions: await projectSessionLines(channel.projectId, context.names, tasks, config),
        taskCards: rootTaskCards(tasks),
    };
};

/** 끝난 스레드의 표시. 끝낸 이는 종류와 이름으로 적는다(화면이 사람이면 「{이름} 님」으로 호출한다) */
const doneOf = (closure: ThreadClosure | undefined, names: ReadonlyMap<string, string>): Pick<ChannelPost, "done"> =>
    closure === undefined ? {} : { done: { at: closure.at, type: closure.by.type, by: names.get(closure.by.type === "user" ? closure.by.userId : closure.by.instanceId) ?? PERSON, result: closure.result } };

/** 채널의 문맥을 채널 세션 · 스레드의 말이 받는 모양으로 옮긴다 */
const infoOf = (channel: ChannelScope, context: Context): ChannelInfo => ({
    scope: channel,
    key: channelKey(channel),
    name: context.name,
    roster: context.roster,
    names: context.names,
    ...(context.coordinator === undefined ? {} : { coordinator: context.coordinator }),
});

/** 사람이 채널에서 코디네이터에게 남긴 말을 채널 세션에 보낸다. 그 스레드와 남긴 사람을 싣는다. 보내지 못했으면 `undefined` 다 */
const toCoordinator = async (info: ChannelInfo, message: OutgoingMessage, threadId: string, person: { readonly userId: string; readonly name: string }, config: KernelConfig): Promise<string | undefined> =>
{
    const sent = await sendToChannel(info, { ...message, inbound: { threadId, person: { userId: person.userId, name: person.name } } }, config);

    return sent.kind === "missing" ? undefined : sent.sessionId;
};

/**
 * 스레드에서 답하는 이들. 연 턴의 스레드 세션에, 코디네이터가 그 스레드의 말을 처음 받은 자리의 코디네이터 줄(채널 세션)을 더한다. 받는 이를
 * 선택하는 `threadReplyOf` 가 「마지막으로 호출한 이」를 이 차례로 정한다.
 */
const answerers = async (info: ChannelInfo, root: ChannelMessage, config: KernelConfig): Promise<ReadonlyArray<{ readonly sessionId: string; readonly instanceId?: string; readonly own?: boolean; readonly at: string }>> =>
{
    const [sessions, coordinator] = await Promise.all([config.store.listSessions(config.tenantId, { threadIds: [root.id] }), coordinatorThreadsOf(info, config)]);
    const first = coordinator.threads.get(root.id)?.since;
    const lead = coordinator.sessionId === undefined || first === undefined || info.coordinator === undefined ? [] : [{ sessionId: coordinator.sessionId, instanceId: info.coordinator.instanceId, at: first }];

    return [
        ...sessions.map((session) => ({
            sessionId: session.id,
            ...(session.instanceId === undefined ? {} : { instanceId: session.instanceId }),
            // ⚠ 뿌리를 쓴 고용한 에이전트의 스레드 세션은 그 고용한 에이전트의 자기 스레드다(2026-11-11). 코디네이터에게 가는 답을 채널 세션 대신 받는다
            ...(ownThread(root, session) ? { own: true } : {}),
            at: session.createdAt,
        })),
        ...lead,
    ].sort((left, right) => left.at.localeCompare(right.at));
};

export type Posted =
    | { readonly kind: "posted"; readonly id: string; readonly route: Route<Callable>["kind"]; readonly sessionId?: string }
    /** 그 채널의 구성원이 아니다. 에이전트를 멘션하려면 들어와야 한다(12b) */
    | { readonly kind: "not-member" }
    /** 다른 사람이 만든 프로젝트의 채널이다. 프로젝트는 만든 사람만 말하고 다른 조직원은 보기만 한다(2026-11-18, `canControlProject`) */
    | { readonly kind: "view-only" }
    | { readonly kind: "missing" }
    | { readonly kind: "invalid" };

/** 받는 이의 세션을 그 스레드 아래에 연다. 없는 고용한 에이전트면 `undefined` 다 */
const openThread = async (agent: Callable, message: OutgoingMessage, scope: { readonly threadId: string; readonly projectId?: string }, config: KernelConfig): Promise<string | undefined> =>
    (await startInstanceSession(agent.instanceId, message, config, scope))?.id;

const fits = (text: string): boolean => text.trim() !== "" && text.length <= CHANNEL_MESSAGE_LIMIT;

/** 사람이 채널 본문에 남긴 말과 그 채널의 문맥. 남기지 못했으면 이유이다 */
type Left =
    | { readonly kind: "left"; readonly posted: ChannelMessage; readonly context: Context; readonly person: { readonly userId: string; readonly name: string } }
    | Exclude<Posted, { readonly kind: "posted" }>;

/** 호출한 사람의 이름으로 채널 본문에 말을 남긴다. 받는 이는 선택하지 않는다 */
const leave = async (channel: ChannelScope, message: OutgoingMessage, config: KernelConfig, now: Date): Promise<Left> =>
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
        return { kind: channel.kind === "project" ? "view-only" : "not-member" };
    }

    const posted = context === undefined
        ? undefined
        : await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel, author: { type: "user", userId: person.userId }, text: message.text.trim(), at: now.toISOString() });

    if (context === undefined || posted === undefined)
    {
        return { kind: "missing" };
    }

    // ⚠ 본문에서 호출한 사람에게 알린다(2026-11-09). 받는 에이전트는 호출하는 쪽이 따로 선택한다
    await notifyMentionsAfter({ channel, messageId: posted.id, channelName: context.name, text: posted.text, by: person }, config, now);

    return { kind: "left", posted, context, person };
};

/**
 * 채널 본문에 말을 남긴다. 받는 이가 있으면 그 메시지 아래 스레드에 받는 이의 세션을 연다.
 * 그 테넌트에 없는 채널이면 `missing`, 빈 말이나 너무 긴 말이면 `invalid` 다.
 */
export const postToChannel = async (channel: ChannelScope, message: OutgoingMessage, config: KernelConfig, now: Date = new Date()): Promise<Posted> =>
{
    const left = await leave(channel, message, config, now);

    if (left.kind !== "left")
    {
        return left;
    }

    const { posted, context, person } = left;
    const route = routeOf(posted.text, { kind: channel.kind, roster: context.roster, ...(context.coordinator === undefined ? {} : { coordinator: context.coordinator }) });
    const scope = { threadId: posted.id, ...(channel.kind === "project" ? { projectId: channel.projectId } : {}) };
    // ⚠ 코디네이터가 받으면 그 메시지 아래 스레드 세션을 열지 않고 채널 세션에 보낸다. 답은 이 메시지의 스레드에 선다(10c-5)
    const sessionId = route.kind === "coordinator"
        ? await toCoordinator(infoOf(channel, context), { ...message, text: route.text }, posted.id, person, config)
        : route.kind === "nobody" ? undefined : await openThread(route.agent, { ...message, text: route.text }, scope, config);

    return { kind: "posted", id: posted.id, route: route.kind, ...(sessionId === undefined ? {} : { sessionId }) };
};

/**
 * 채널 본문에 말을 남기고 멘션과 상관없이 그 채널의 코디네이터에게 보낸다. 코디네이터의 채널 세션이 받고 답은 이 메시지의 스레드에 선다.
 * 프로젝트 템플릿의 첫 메시지(`tellCoordinator`)가 쓴다(2026-11-06). 코디네이터가 없는 채널이면 말만 남고 `nobody` 다.
 *
 * ⚠ 글은 멘션을 빼지 않고 그대로 넘긴다. 멘션한 에이전트에게 맡길지는 코디네이터가 정한다.
 */
export const postToCoordinator = async (channel: ChannelScope, message: OutgoingMessage, config: KernelConfig, now: Date = new Date()): Promise<Posted> =>
{
    const left = await leave(channel, message, config, now);

    if (left.kind !== "left")
    {
        return left;
    }

    const { posted, context, person } = left;
    const sessionId = context.coordinator === undefined ? undefined : await toCoordinator(infoOf(channel, context), { ...message, text: posted.text }, posted.id, person, config);

    return { kind: "posted", id: posted.id, route: context.coordinator === undefined ? "nobody" : "coordinator", ...(sessionId === undefined ? {} : { sessionId }) };
};

export type Replied =
    | { readonly kind: "continued" | "started"; readonly sessionId: string }
    | { readonly kind: "nobody" }
    | { readonly kind: "missing" }
    | { readonly kind: "invalid" };

/**
 * 스레드에 답한다. 호출한 구성원의 세션을 잇거나 새로 열고, 아무도 호출하지 않으면 그 스레드에서 마지막으로 호출한 세션을 잇는다.
 * 없는 메시지면 `missing`, 받는 이가 없으면 `nobody` 다.
 */
export const replyInThread = async (messageId: string, message: OutgoingMessage, config: KernelConfig, now: Date = new Date()): Promise<Replied | { readonly kind: "not-member" | "view-only" }> =>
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
        return { kind: root.channel.kind === "project" ? "view-only" : "not-member" };
    }

    const info = infoOf(root.channel, context);
    // ⚠ 작업 스레드에 멘션 없이 남긴 말은 담당자만 받는다(2026-11-23, 도메인의 `taskThreadReplyOf`)
    const assignee = (await config.store.listTasks(config.tenantId, { projectId: root.channel.projectId })).find((task) => task.threadId === root.id)?.assignee;
    const reply = taskThreadReplyOf(message.text, context.roster, await answerers(info, root, config), context.coordinator, assignee?.type === "instance" ? assignee.instanceId : undefined);
    const person = personOf(config);

    // ⚠ 끝난 스레드에 사람이 새 말을 남기면 다시 열린 것으로 본다(10c-5)
    await reopenThread(root.id, config);

    // ⚠ 받는 이가 있어 답글이 남을 때만 그 답글에서 호출한 사람에게 알린다. 알림은 뿌리 메시지의 스레드를 가리킨다
    if (reply.kind !== "nobody" && person !== undefined)
    {
        await notifyMentionsAfter({ channel: root.channel, messageId: root.id, channelName: context.name, text: message.text, by: person }, config, now);
    }

    switch (reply.kind)
    {
        case "nobody":
            return reply;
        case "coordinator":
        {
            const sessionId = person === undefined ? undefined : await toCoordinator(info, { ...message, text: reply.text }, root.id, person, config);

            return sessionId === undefined ? { kind: "missing" } : { kind: "continued", sessionId };
        }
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
 * 그 고용한 에이전트를 스레드에 호출한다. 그 스레드에 그 고용한 에이전트의 세션이 있으면 잇고, 없으면 연다. 세션은 (스레드, 고용한 에이전트)마다 하나다.
 * 코디네이터가 일을 넘기는 도구(10c)가 멘션 없이 호출하는 길이다. 그 채널의 구성원이 아니거나 없는 메시지면 `missing` 이다.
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

/** 그 고용한 에이전트가 코디네이터인 채널(코디네이터인 프로젝트) */
export const coordinatedBy = async (instanceId: string, config: KernelConfig): Promise<ReadonlyArray<ChannelScope>> =>
    coordinatedChannels(instanceId, await config.store.listProjects(config.tenantId));
