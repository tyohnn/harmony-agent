import { randomUUID } from "node:crypto";

import { canCallAgents, canSeeChannel, CHANNEL_MESSAGE_LIMIT, channelAgents, channelKey, coordinatedChannels, coordinatorOf, rootTaskCards, routeOf, threadTitle, type Actor, type Callable, type ChannelMessage, type ChannelMentionCandidate, type ChannelScope, type Project, type RootTaskCard, type Route } from "@os-playground/agents";

import { listSessions, type SessionSummary } from "./catalog";
import type { ChannelInfo } from "./channel-context";
import { notifyMentionsAfter } from "./channel-mention-notice";
import { projectSessionLines, type ProjectSessionLine } from "./project-sessions";
import { channelMentionCandidates } from "./channel-mentions";
import { channelSession, sendToChannel } from "./channel-session";
import { ensureTenant, personOf, type KernelConfig } from "./config";
import type { OutgoingMessage } from "./turns";
import { startWorkSession } from "./work-sessions";

/** 이름을 모르는 사람(조직에서 빠졌거나 이름을 적지 않은 사람) */
const PERSON = "사람";

/**
 * 채널(10b). 프로젝트 채널의 본문에 사람의 말을 남기고, 받는 이를 선택한다(`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`).
 *
 * ⚠ **받는 이는 도메인의 `routeOf` 가 선택한다.** 호출한 구성원이 먼저이고, 아무도 호출하지 않으면 프로젝트의 코디네이터 에이전트다.
 *    구성원이면 그 에이전트의 스레드(프로젝트의 일하는 세션)를 새로 열고, 코디네이터면 그 채널 세션으로 보낸다. 말은 본문의 뿌리가 아니다(2026-12-09).
 * ⚠ 메시지를 쓰는 이는 호출한 사람(`personOf`)이다. 시스템은 본문에 사람의 메시지를 남기지 못한다.
 */
export type { ChannelMessage, ChannelScope } from "@os-playground/agents";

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
    /** 프로젝트의 일하는 세션(2026-12-09). 「세션」 탭과 작업의 패널이 이 줄에서 읽는다(`project-sessions.ts`) */
    readonly sessions: ReadonlyArray<ProjectSessionLine>;
    /** 뿌리 작업의 한 줄 카드(2026-11-23, 도메인의 `rootTaskCards`). 상태가 바뀐 때에 선다 */
    readonly taskCards: ReadonlyArray<RootTaskCard>;
}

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

/** 채널의 머리 · 코디네이터의 채널 세션 · 프로젝트의 일하는 세션. 그 테넌트에 없는 채널이면 `undefined` 다 */
export const channelFeed = async (channel: ChannelScope, config: KernelConfig): Promise<ChannelFeed | undefined> =>
{
    const context = await contextOf(channel, config);

    if (context === undefined)
    {
        return undefined;
    }

    // ⚠ 입력칸의 후보는 본문과 따로 읽으므로 함께 읽는다
    const [mentionable, tasks, lead] = await Promise.all([
        channelMentionCandidates(channel, config),
        config.store.listTasks(config.tenantId, { projectId: channel.projectId }),
        channelSessionOf(infoOf(channel, context), context, config),
    ]);

    return {
        channel,
        name: context.name,
        ...(lead === undefined ? {} : { channelSession: { sessionId: lead.id, status: lead.status, startedAt: lead.startedAt } }),
        roster: context.roster,
        mentionable,
        ...(context.coordinator === undefined ? {} : { coordinator: context.coordinator }),
        sessions: await projectSessionLines(channel.projectId, context.names, tasks, config),
        taskCards: rootTaskCards(tasks),
    };
};

/** 코디네이터의 채널 세션의 요약. 아직 서지 않았거나 코디네이터가 없으면 `undefined` 다 */
const channelSessionOf = async (info: ChannelInfo, context: Context, config: KernelConfig): Promise<SessionSummary | undefined> =>
{
    const record = context.coordinator === undefined ? undefined : await channelSession(info, config);

    return record === undefined ? undefined : (await listSessions(config, { instanceId: context.coordinator?.instanceId ?? "" })).find((session) => session.id === record.id);
};

/** 채널의 문맥을 채널 세션 · 스레드의 말이 받는 모양으로 옮긴다 */
const infoOf = (channel: ChannelScope, context: Context): ChannelInfo => ({
    scope: channel,
    key: channelKey(channel),
    name: context.name,
    roster: context.roster,
    names: context.names,
    ...(context.coordinator === undefined ? {} : { coordinator: context.coordinator }),
});

/** 사람이 채널에서 코디네이터에게 남긴 말을 채널 세션에 보낸다. 남긴 사람을 싣는다. 보내지 못했으면 `undefined` 다 */
const toCoordinator = async (info: ChannelInfo, message: OutgoingMessage, person: { readonly userId: string; readonly name: string }, config: KernelConfig): Promise<string | undefined> =>
{
    const sent = await sendToChannel(info, { ...message, inbound: { person: { userId: person.userId, name: person.name } } }, config);

    return sent.kind === "missing" ? undefined : sent.sessionId;
};

export type Posted =
    | { readonly kind: "posted"; readonly id: string; readonly route: Route<Callable>["kind"]; readonly sessionId?: string }
    /** 그 채널의 구성원이 아니다. 에이전트를 멘션하려면 들어와야 한다(12b) */
    | { readonly kind: "not-member" }
    /** 다른 사람이 만든 프로젝트의 채널이다. 프로젝트는 만든 사람만 말하고 다른 조직원은 보기만 한다(2026-11-18, `canControlProject`) */
    | { readonly kind: "view-only" }
    | { readonly kind: "missing" }
    | { readonly kind: "invalid" };

/**
 * 멘션받은 구성원의 스레드(일하는 세션)를 연다(2026-12-09 부터 뿌리 메시지 없이). 제목은 멘션을 걷은 첫 줄이다. 열지 못했으면 `undefined` 다
 */
const openThread = async (channel: ChannelScope, agent: Callable, message: OutgoingMessage, roster: ReadonlyArray<Callable>, config: KernelConfig): Promise<string | undefined> =>
    (await startWorkSession(channel.projectId, agent.instanceId, message, { title: threadTitle(message.text, roster.map((member) => member.name)) }, config))?.sessionId;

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
 * 채널 본문에 말을 남긴다. 받는 이가 구성원 에이전트면 그 에이전트의 스레드(일하는 세션)를 연다.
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
    // ⚠ 코디네이터가 받으면 채널 세션에 보낸다. 답은 그 채널 세션(가운데 대화)에 선다
    const sessionId = route.kind === "coordinator"
        ? await toCoordinator(infoOf(channel, context), { ...message, text: route.text }, person, config)
        : route.kind === "nobody" ? undefined : await openThread(channel, route.agent, { ...message, text: route.text }, context.roster, config);

    return { kind: "posted", id: posted.id, route: route.kind, ...(sessionId === undefined ? {} : { sessionId }) };
};

/**
 * 채널 본문에 말을 남기고 멘션과 상관없이 그 채널의 코디네이터에게 보낸다. 코디네이터의 채널 세션이 받고 답은 그 세션에 선다.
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
    const sessionId = context.coordinator === undefined ? undefined : await toCoordinator(infoOf(channel, context), { ...message, text: posted.text }, person, config);

    return { kind: "posted", id: posted.id, route: context.coordinator === undefined ? "nobody" : "coordinator", ...(sessionId === undefined ? {} : { sessionId }) };
};

/** 채널 본문의 메시지를 남긴 차례로 읽는다. 채널을 읽고 찾는 도구(10c)가 쓴다. 그 테넌트에 없는 채널이면 빈 목록이다 */
export const channelMessages = async (channel: ChannelScope, config: KernelConfig): Promise<ReadonlyArray<ChannelMessage>> =>
    config.store.listChannelMessages(config.tenantId, channel);

/** 그 고용한 에이전트가 코디네이터인 채널(코디네이터인 프로젝트) */
export const coordinatedBy = async (instanceId: string, config: KernelConfig): Promise<ReadonlyArray<ChannelScope>> =>
    coordinatedChannels(instanceId, await config.store.listProjects(config.tenantId));
