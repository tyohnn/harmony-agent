import { randomUUID } from "node:crypto";

import { channelAgents, channelKey, coordinatorOf, coordinatorThreads, mediaTypeOf, rhythmOf, SETTINGS_PATH, stripMentions, turnReply, type Callable, type ChannelMessage, type ChannelRhythm, type ChannelScope, type CoordinatorThread, type DriveEntry, type FileAuthor, type Project, type SessionRecord, type Team, type ThreadLine } from "@os-playground/agents";
import type { Relay, SessionEvent, TurnOptions } from "@os-playground/session";

import { channelSession } from "./channel-session";
import { callIntoThread, UNSTAFFED_NAME, type Replied } from "./channels";
import { type KernelConfig } from "./config";
import { readSpaceFile, textBytes, textOf, writeSpaceFile } from "./drive-bytes";
import { live } from "./registry";

/** 이름을 모르는 사람. 12b 전의 말은 누가 했는지 이벤트에 없어서 세션을 연 사람(`openedBy`)의 이름으로 적는다 */
export const PERSON = "사람";

/**
 * 채널의 문맥(10c). 채널 도구 · 브리핑 · 일지가 함께 읽는 것: 배포된 에이전트가 구성원인 채널, 스레드에 선 말, 채널 공간의 파일.
 *
 * ⚠ **구성원인지는 도메인의 `channelAgents` 하나로 정한다.** 팀 채널은 팀원, 프로젝트 채널은 참여한 팀의 팀원 · 초대받은 이 · 진행
 *    담당이다. 에이전트는 자기가 구성원인 채널만 읽고 찾는다(사람의 결정).
 * ⚠ **스레드의 말은 그 스레드 세션들의 이벤트에서 모은다.** 스레드에 따로 쌓이는 메시지 표는 없다(`2026-11-05-채널-메시지와-스레드-세션의-표.md`).
 *    사람의 메시지는 `user.said`, 에이전트의 답은 턴 끝의 `session.finished.result` 다. 본문에서 연 세션의 첫 메시지는 뿌리 메시지에서 멘션만
 *    뺀 것이라 한 번만 적는다.
 * ⚠ 채널 공간의 파일은 커널의 자격으로 바로 읽고 쓴다(`readChannelFile` · `writeChannelFile`). 에이전트의 자격으로 쓰는 길은 드라이브
 *    API 이고, 이 둘은 그날 일지처럼 커널이 이벤트에서 옮겨 쓰는 것과 브리핑에 넣을 글을 읽는 데만 쓴다.
 */
export interface ChannelInfo
{
    readonly scope: ChannelScope;
    readonly key: string;
    readonly name: string;
    /** 팀 채널이면 그 팀의 슬러그(메모리 경로가 쓴다) */
    readonly slug?: string;
    readonly roster: ReadonlyArray<Callable>;
    readonly coordinator?: Callable;
    /** 배포된 에이전트 번호와 사람 번호로 찾는 이름 */
    readonly names: ReadonlyMap<string, string>;
}

interface Snapshot
{
    readonly teams: ReadonlyArray<Team>;
    readonly projects: ReadonlyArray<Project>;
    readonly names: ReadonlyMap<string, string>;
}

const snapshotOf = async (config: KernelConfig): Promise<Snapshot> =>
{
    const [teams, projects, instances, members] = await Promise.all([
        config.store.listTeams(config.tenantId),
        config.store.listProjects(config.tenantId),
        config.store.listAgentInstances(config.tenantId),
        config.store.listMembers(config.tenantId),
    ]);
    const names = new Map<string, string>([
        ...instances.map((instance) => [instance.id, instance.name] as const),
        ...members.map((member) => [member.userId, member.name ?? PERSON] as const),
    ]);

    return { teams, projects, names };
};

const infoOf = (scope: ChannelScope, snapshot: Snapshot): ChannelInfo | undefined =>
{
    const project = scope.kind === "project" ? snapshot.projects.find((each) => each.id === scope.projectId) : undefined;
    const team = scope.kind === "team" ? snapshot.teams.find((each) => each.id === scope.teamId) : undefined;
    const name = scope.kind === "team" ? team?.name : project?.name;

    if (name === undefined)
    {
        return undefined;
    }

    const roster = channelAgents(scope, snapshot.teams, project).flatMap((instanceId) =>
    {
        const found = snapshot.names.get(instanceId);

        return found === undefined ? [] : [{ instanceId, name: found }];
    });
    const coordinatorId = coordinatorOf(scope, snapshot.teams, project);
    const coordinator = roster.find((member) => member.instanceId === coordinatorId);

    return { scope, key: channelKey(scope), name, ...(team === undefined ? {} : { slug: team.slug }), roster, names: snapshot.names, ...(coordinator === undefined ? {} : { coordinator }) };
};

/** 채널 하나의 이름 · 구성원 · 코디네이터. 그 테넌트에 없는 채널이면 `undefined` 다 */
export const channelInfo = async (scope: ChannelScope, config: KernelConfig): Promise<ChannelInfo | undefined> => infoOf(scope, await snapshotOf(config));

/** 조직의 모든 채널. 팀 채널이 먼저, 그다음 프로젝트 채널이다 */
export const allChannels = async (config: KernelConfig): Promise<ReadonlyArray<ChannelInfo>> =>
{
    const snapshot = await snapshotOf(config);
    const scopes: ReadonlyArray<ChannelScope> = [
        ...snapshot.teams.map((team): ChannelScope => ({ kind: "team", teamId: team.id })),
        ...snapshot.projects.map((project): ChannelScope => ({ kind: "project", projectId: project.id })),
    ];

    return scopes.flatMap((scope) => infoOf(scope, snapshot) ?? []);
};

export const isMember = (info: ChannelInfo, instanceId: string): boolean => info.roster.some((member) => member.instanceId === instanceId);

/** 그 배포된 에이전트가 구성원인 채널 */
export const memberChannels = async (instanceId: string, config: KernelConfig): Promise<ReadonlyArray<ChannelInfo>> =>
    (await allChannels(config)).filter((info) => isMember(info, instanceId));

/** 그 배포된 에이전트가 구성원인 채널 하나. 없는 채널이거나 구성원이 아니면 `undefined` 다(남의 채널이 있다는 것도 알리지 않는다) */
export const memberChannel = async (scope: ChannelScope, instanceId: string, config: KernelConfig): Promise<ChannelInfo | undefined> =>
{
    const info = await channelInfo(scope, config);

    return info !== undefined && isMember(info, instanceId) ? info : undefined;
};

/** 세션의 이벤트와 그 이벤트의 시계. 실행되는 세션은 메모리의 것을, 아니면 DB 의 것을 읽는다 */
export interface Timeline
{
    readonly record: SessionRecord;
    readonly startedAt: number;
    readonly events: ReadonlyArray<{ readonly at: number; readonly event: SessionEvent }>;
}

export const timelineOf = async (record: SessionRecord, config: KernelConfig): Promise<Timeline> =>
{
    const running = live().get(record.id);

    return running === undefined
        ? { record, startedAt: Date.parse(record.header.recordedAt), events: (await config.store.readEvents(record.id)).map((entry) => ({ at: entry.at, event: entry.event })) }
        : { record, startedAt: running.startedAt, events: running.events };
};

const iso = (timeline: Timeline, at: number): string => new Date(timeline.startedAt + at).toISOString();

const flat = (text: string): string => text.replace(/\s+/g, " ").trim();

/** 본문에서 연 세션의 첫 메시지인가. 받는 이에게는 멘션을 뺀 뿌리 메시지가 가므로 멘션을 빼고 견준다 */
const echoesRoot = (text: string, root: ChannelMessage, names: ReadonlyArray<string>): boolean =>
    flat(stripMentions(text, names)) === flat(stripMentions(root.text, names));

/** 뿌리 메시지를 스레드의 첫 메시지로 옮긴다 */
export const rootLine = (root: ChannelMessage, info: ChannelInfo): ThreadLine => ({
    at: root.at,
    who: info.names.get(root.author.type === "user" ? root.author.userId : root.author.instanceId) ?? PERSON,
    role: "root",
    text: root.text,
});

/**
 * 코디네이터가 그 배포된 에이전트에게 넘긴 스레드인가. `thread.open` 이 남긴 뿌리 메시지(`@팀원 제목`)를 그 채널의 코디네이터가 썼으면 그렇다.
 *
 * ⚠ 쓴 이만 보지 않고 첫 멘션까지 본다. 코디네이터는 소개(11b)처럼 일을 넘기지 않는 말도 본문에 쓰고, 사람이 그 스레드에서 팀원을 멘션하면
 *    그 말은 위임장이 아니라 사람의 메시지이다.
 */
export const delegatedBy = (root: ChannelMessage, info: ChannelInfo, instanceId: string): Callable | undefined =>
{
    const coordinator = info.coordinator;
    const member = info.roster.find((each) => each.instanceId === instanceId);

    return coordinator !== undefined && member !== undefined && member.instanceId !== coordinator.instanceId
        && root.author.type === "instance" && root.author.instanceId === coordinator.instanceId && root.text.startsWith(`@${member.name} `)
        ? coordinator
        : undefined;
};

/** 세션 하나에 선 스레드의 말. 사람의 메시지(코디네이터가 연 스레드의 첫 메시지는 위임장, 코디네이터가 전한 말은 그 이의 말)와 턴마다의 답(그 턴에 쓴 글 모두, `turnReply`)이다 */
export const sessionLines = (timeline: Timeline, root: ChannelMessage, info: ChannelInfo): ReadonlyArray<ThreadLine> =>
{
    const instanceId = timeline.record.instanceId;
    const agent = instanceId === undefined ? UNSTAFFED_NAME : (info.names.get(instanceId) ?? UNSTAFFED_NAME);
    const delegator = instanceId === undefined ? undefined : delegatedBy(root, info, instanceId);
    const names = info.roster.map((member) => member.name);
    let said = 0;
    let turn: Array<SessionEvent> = [];

    return timeline.events.flatMap(({ at, event }): ReadonlyArray<ThreadLine> =>
    {
        turn.push(event);

        if (event.kind === "user.said")
        {
            turn = [event];
            const first = said === 0;

            said += 1;

            // ⚠ 코디네이터가 전한 말(10c-4)은 사람의 메시지가 아니라 전한 이의 말로 선다. 새 스레드를 열며 보낸 메시지는 위임장이다
            if (event.relay !== undefined)
            {
                return [{ at: iso(timeline, at), who: event.relay.from.name, role: event.relay.via === "thread.open" ? "coordinator" : "relay", text: event.text, sessionId: timeline.record.id }];
            }

            if (first && delegator !== undefined)
            {
                return [{ at: iso(timeline, at), who: delegator.name, role: "coordinator", text: event.text, sessionId: timeline.record.id }];
            }

            // ⚠ 공유 스레드에는 여러 사람이 답한다(12b). 말에 보낸 이가 있으면 그 사람, 없으면(12b 전의 말) 세션을 연 사람이다
            return first && echoesRoot(event.text, root, names) ? [] : [{ at: iso(timeline, at), who: event.by?.name ?? info.names.get(timeline.record.openedBy ?? "") ?? PERSON, role: "human", text: event.text, sessionId: timeline.record.id }];
        }

        const reply = event.kind === "session.finished" ? turnReply(turn, event.result ?? "") : "";

        return reply === "" ? [] : [{ at: iso(timeline, at), who: agent, role: "agent", text: reply, sessionId: timeline.record.id }];
    });
};

/** 스레드의 세션들. 연 턴이다 */
export const threadSessions = async (messageId: string, config: KernelConfig): Promise<ReadonlyArray<SessionRecord>> =>
    [...await config.store.listSessions(config.tenantId, { threadIds: [messageId] })].sort((left, right) => left.createdAt.localeCompare(right.createdAt));

/** 채널의 코디네이터가 그 채널 세션에서 스레드마다 받은 말과 답(10c-5). 채널 세션이 없으면 빈 것이다 */
export interface CoordinatorThreads
{
    readonly sessionId?: string;
    readonly threads: ReadonlyMap<string, CoordinatorThread>;
}

export const coordinatorThreadsOf = async (info: ChannelInfo, config: KernelConfig): Promise<CoordinatorThreads> =>
{
    const record = await channelSession(info, config);

    return record === undefined || info.coordinator === undefined
        ? { threads: new Map() }
        : { sessionId: record.id, threads: coordinatorThreads(await timelineOf(record, config), info.coordinator.name) };
};

/**
 * 스레드의 말 모두(뿌리 메시지 다음, 시각 차례). `exclude` 의 세션에 선 말은 뺀다. 코디네이터의 채널 세션에서 그 스레드로 온 사람의 메시지와 코디네이터의
 * 답도 스레드의 말로 선다(10c-5). 스레드의 에이전트가 코디네이터에게 보낸 메시지는 그 에이전트의 세션에 이미 있어 싣지 않는다.
 */
export const threadLines = async (root: ChannelMessage, info: ChannelInfo, config: KernelConfig, exclude?: string): Promise<ReadonlyArray<ThreadLine>> =>
{
    const sessions = (await threadSessions(root.id, config)).filter((record) => record.id !== exclude);
    const [timelines, coordinator] = await Promise.all([Promise.all(sessions.map((record) => timelineOf(record, config))), coordinatorThreadsOf(info, config)]);
    const fromCoordinator = coordinator.sessionId === undefined || coordinator.sessionId === exclude ? [] : (coordinator.threads.get(root.id)?.lines ?? []).flatMap((line): ReadonlyArray<ThreadLine> =>
        (line.role === "relay" ? [] : [{ at: line.at, who: line.who, role: line.role === "human" ? "human" : "agent", text: line.text, ...(coordinator.sessionId === undefined ? {} : { sessionId: coordinator.sessionId }) }]));

    return [...timelines.flatMap((timeline) => sessionLines(timeline, root, info)), ...fromCoordinator].sort((left, right) => left.at.localeCompare(right.at));
};

/** 세션이 선 스레드: 세션 · 뿌리 메시지 · 채널. 채널 스레드의 세션이 아니면 `undefined` 다 */
export interface SessionThread
{
    readonly record: SessionRecord;
    readonly root: ChannelMessage;
    readonly info: ChannelInfo;
}

export const threadOfSession = async (sessionId: string, config: KernelConfig): Promise<SessionThread | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);
    const root = record?.threadId === undefined ? undefined : await config.store.getChannelMessage(config.tenantId, record.threadId);
    const info = root === undefined ? undefined : await channelInfo(root.channel, config);

    return record === undefined || root === undefined || info === undefined ? undefined : { record, root, info };
};

/** 채널 공간의 글 파일 하나와 그 글 */
export type ChannelFile = DriveEntry & { readonly content: string };

/** 채널 공간의 글 파일 하나. 공간이 아직 서지 않았거나 파일이 없거나 글로 읽을 수 없는 파일이면 `undefined` 다 */
export const readChannelFile = async (scope: ChannelScope, path: string, config: KernelConfig): Promise<ChannelFile | undefined> =>
{
    const space = await config.store.getSpace(config.tenantId, scope);
    const read = space === undefined ? undefined : await readSpaceFile(space.id, path, config);
    const content = read === undefined ? null : textOf(read);

    return read === undefined || content === null ? undefined : { ...read.entry, content };
};

export type ChannelWrite = "written" | "unchanged" | "conflict" | "missing";

/** 채널 공간에 파일 하나를 새 버전으로 쓴다. 기준 버전을 주면 그 사이 남이 고친 파일은 덮지 않는다(`conflict`) */
export const writeChannelFile = async (
    scope: ChannelScope,
    change: { readonly path: string; readonly content: string; readonly baseVersion?: number },
    author: FileAuthor,
    config: KernelConfig,
    now: Date,
): Promise<ChannelWrite> =>
{
    const space = await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope, createdAt: now.toISOString() });
    const outcome = space === undefined
        ? undefined
        : await writeSpaceFile(space.id, { path: change.path, bytes: textBytes(change.content), mediaType: mediaTypeOf(change.path), ...(change.baseVersion === undefined ? {} : { baseVersion: change.baseVersion }) }, author, config, now);

    switch (outcome)
    {
        case undefined:
            return "missing";
        case "unchanged":
        case "conflict":
            return outcome;
        default:
            return "written";
    }
};

/**
 * 채널의 시간대. 브리핑의 말과 끝난 스레드의 알림 한 줄에 시각을 적을 때 쓴다. `.channel/설정.json` 이 없으면 기본값(Asia/Seoul)이다.
 *
 * ⚠ 날짜별 일지는 걷었지만(2026-11-06) 이 설정은 시각을 적는 데 쓰여서 남긴다.
 */
export const channelRhythm = async (scope: ChannelScope, config: KernelConfig): Promise<ChannelRhythm> => rhythmOf((await readChannelFile(scope, SETTINGS_PATH, config))?.content);

/**
 * 그 스레드 세션이 뿌리 메시지를 쓴 배포된 에이전트 자신의 스레드인가(2026-11-11). 코디네이터가 `thread.open` 을 맡을 이 없이 호출해 연 스레드가 그렇다.
 * 맡긴 스레드는 뿌리를 쓴 코디네이터와 세션의 팀원이 달라서, 사람이 멘션해 연 세션은 뿌리를 사람이 써서 자기 스레드가 아니다.
 */
export const ownThread = (root: Pick<ChannelMessage, "author">, session: { readonly instanceId?: string }): boolean =>
    root.author.type === "instance" && session.instanceId !== undefined && root.author.instanceId === session.instanceId;

/**
 * 그 채널에서 그 배포된 에이전트가 연 자기 스레드(`ownThread`) 가운데 끝나지 않은 것의 수(2026-11-11). `thread.open` 이 도메인의 상한(`OWN_THREAD_LIMIT`)과 견준다.
 * 맡긴 스레드는 세션의 배포된 에이전트가 팀원이라, 사람이 멘션해 연 스레드는 뿌리를 사람이 써서 세지 않는다. 끝남은 DB 의 끝남 기록으로 읽으므로
 * 끝났다가 사람이 답해 다시 열린 스레드(`reopenThread`)는 다시 센다.
 */
export const openOwnThreads = async (scope: ChannelScope, instanceId: string, config: KernelConfig): Promise<number> =>
{
    const roots = (await config.store.listChannelMessages(config.tenantId, scope)).filter((message) => message.author.type === "instance" && message.author.instanceId === instanceId);

    if (roots.length === 0)
    {
        return 0;
    }

    const ids = roots.map((root) => root.id);
    const [sessions, closures] = await Promise.all([config.store.listSessions(config.tenantId, { threadIds: ids }), config.store.listThreadClosures(config.tenantId, ids)]);
    const closed = new Set(closures.map((closure) => closure.messageId));

    return roots.filter((root) => !closed.has(root.id) && sessions.some((session) => session.threadId === root.id && ownThread(root, session))).length;
};

/**
 * 코디네이터가 팀원에게 일을 넘긴다. 코디네이터의 이름으로 본문에 새 뿌리 메시지(`@팀원 제목`)를 남기고, 그 아래 스레드에 팀원을
 * 위임장과 함께 호출한다(`callIntoThread`). 위임장에는 사슬의 꼬리표와 코디네이터가 선택한 것을 싣는다(10c-4). 그 테넌트에 없는 채널이면 `missing` 이다.
 * 맡을 이가 코디네이터 자신이면(2026-11-11) 본문에 제목만 남기고 그 아래 코디네이터의 스레드 세션을 연다.
 */
export const openThreadFor = async (
    info: ChannelInfo,
    from: Callable,
    member: Callable,
    request: { readonly title: string; readonly brief: string; readonly relay?: Relay; readonly options?: TurnOptions },
    config: KernelConfig,
    now: Date = new Date(),
): Promise<{ readonly messageId: string; readonly replied: Replied } | undefined> =>
{
    const root = await config.store.addChannelMessage(config.tenantId, {
        id: randomUUID(),
        channel: info.scope,
        author: { type: "instance", instanceId: from.instanceId },
        // ⚠ 코디네이터 자신의 스레드(2026-11-11)는 멘션 없이 제목만 남긴다. 뿌리를 쓴 배포된 에이전트와 스레드 세션의 배포된 에이전트가 같아 자기 스레드로 읽힌다
        text: member.instanceId === from.instanceId ? request.title.trim() : `@${member.name} ${request.title.trim()}`,
        at: now.toISOString(),
    });

    const message = { text: request.brief, ...(request.relay === undefined ? {} : { relay: request.relay }), ...(request.options === undefined ? {} : { options: request.options }) };

    return root === undefined ? undefined : { messageId: root.id, replied: await callIntoThread(root.id, member.instanceId, message, config) };
};
