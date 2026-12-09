import { byId, channelOfKey, compactedSince, composeBriefing, composeChannelBriefing, pendingNotes, replyThreadOf, reportTarget, threadTitle, type Briefing, type BriefingChannel, type BriefingSharedFile, type BriefingTask, type ChannelScope, type PlacedMemory, type ReceivedRelay, type SessionRecord, type ThreadLine } from "@os-playground/agents";
import type { Relay, SessionEvent } from "@os-playground/session";

import { channelInfo, channelRhythm, type ChannelInfo } from "./channel-context";
import { purposeOf } from "./channel-purpose";
import { channelMarkOf } from "./channel-session";
import type { KernelConfig } from "./config";
import { listSpace } from "./drive";
import { placedMemory, sessionPlaces } from "./memory-context";
import { spaceId } from "./system-tools/drive";
import { workSessionOf, workSessionRefs } from "./work-sessions";

/**
 * 채널 세션들의 턴에 붙일 브리핑을 모은다(10c). 글을 짜는 규칙은 도메인의 `composeBriefing` · `composeChannelBriefing` 이 갖고, 여기서는
 * DB 와 채널 공간에서 재료를 읽어 넘긴다.
 *
 * - **스레드(일하는 세션)**: 채널(목적 포함) · 메모리 · 세션의 제목 · 위임, 작업의 세션이면 그 작업과 보고를 받는 이(2026-11-23). 2026-12-09 부터 스레드는 세션 하나라 다른 세션의 말을 싣지 않는다. 코디네이터가 전한 말(`thread.send` · `thread.open`)로 시작한 턴이면
 *   누가 전했는지를 더한다(10c-4).
 * - **코디네이터의 채널 세션(10c-5)**: 첫 턴과 압축 뒤 첫 턴은 채널(목적 포함) · 메모리를 싣고, 턴마다 받은 말(사람이 채널에
 *   남긴 말이면 그 사람, `coordinator.send` 면 보낸 이)과 답이 설 스레드, 아직 실리지 않은 스레드 끝 알림을 싣는다.
 * - **메모리(2026-11-06)**: 채널 요약과 날짜별 일지를 걷은 자리다. 프로젝트 → 에이전트의 `MEMORY.md` 와 다른 메모리 파일의 목록을 그 세션의
 *   자격으로 읽어 싣는다(`memory-context.ts`). 팀 자리는 2026-11-17 에, 팀은 2026-11-20 에 걷었다.
 *
 * ⚠ **채널의 상태를 싣는 턴(스레드의 첫 턴 · 채널 세션의 첫 턴과 압축 뒤 첫 턴)에는 이 채널 공간에 공유받은 파일도 싣는다.** 드라이브 API 의
 *    목록을 그 세션의 자격으로 호출해 받으므로, 그 대화의 청중이 읽지 못하는 파일은 싣지 않는다(공유 판정 그대로, 2026-11-06). 몫과 넘칠 때 먼저 빼는
 *    것은 도메인이 정한다.
 * ⚠ **첫 차례인지는 그 세션의 사람의 메시지(`user.said`) 수로 정한다.** 지금 턴의 말은 이미 이벤트에 있으므로, 둘 이상이면 바로 앞 말의
 *    시각 뒤에 다른 세션에 새로 온 말만 싣는다. 그래서 스레드에 둘째로 멘션된 에이전트도 첫 턴에 앞선 말을 모두 받는다.
 * ⚠ 고용한 에이전트가 연 세션에만 붙인다. 고용한 에이전트 없는 코디네이터 v0 은 더 꺼내 볼 도구가 없다.
 * ⚠ 브리핑은 모델 입력 앞에 붙고 사람의 메시지는 그대로다. 재생은 같은 말로 차례를 맞추고 브리핑은 지금의 DB 로 다시 짓는다. 전한 말의
 *    글에도 이름 · 번호를 넣지 않고 꼬리표와 브리핑에만 실어서 재생이 같은 말로 녹화를 찾는다.
 */
export interface BriefingSession
{
    readonly id: string;
    readonly startedAt: number;
    readonly events: ReadonlyArray<{ readonly at: number; readonly event: SessionEvent }>;
}

/** 브리핑의 「채널」. 목적은 채널의 상태를 싣는 턴에만 읽어 넘긴다(적은 적 없는 지난 채널은 그때 캔버스에서 옮긴다) */
const briefingChannel = (info: ChannelInfo, purpose?: string): BriefingChannel => ({
    key: info.key,
    name: info.name,
    kind: info.scope.kind,
    ...(purpose === undefined ? {} : { purpose }),
    members: info.roster.map((member) => member.name),
    ...(info.coordinator === undefined ? {} : { coordinator: info.coordinator.name }),
});

/** 이 채널 공간에 공유받은 파일. 볼 수 없는 것은 없는 것처럼 빠진다 */
const sharedFilesOf = async (scope: ChannelScope, sessionId: string, config: KernelConfig): Promise<ReadonlyArray<BriefingSharedFile>> =>
    ((await listSpace(scope, { type: "session_actor", sessionId }, config)) ?? []).flatMap((file) =>
        file.shared === undefined ? [] : [{ path: file.path, space: spaceId(file.shared.owner), owner: file.shared.name, access: file.shared.access, updatedAt: file.updatedAt }]);

/** 그 세션이 받을 메모리. 세션이 없으면 비어 있다 */
const memoryOf = async (sessionId: string, instanceId: string, config: KernelConfig): Promise<ReadonlyArray<PlacedMemory>> =>
{
    const found = await sessionPlaces(sessionId, instanceId, config);

    return found === undefined ? [] : placedMemory(found.places, sessionId, instanceId, config);
};

/** 지금 턴을 연 말 */
const openingOf = (session: BriefingSession): Extract<SessionEvent, { kind: "user.said" }> | undefined =>
    [...session.events].reverse().map(({ event }) => event).find((event): event is Extract<SessionEvent, { kind: "user.said" }> => event.kind === "user.said");

/** 꼬리표를 브리핑의 받은 말로 옮긴다. 보낸 세션이 일하는 세션(스레드)이면 그 번호와 제목을 싣는다(2026-12-09 부터 뿌리 메시지 없이) */
const receivedOf = async (relay: Relay, config: KernelConfig): Promise<ReceivedRelay> =>
{
    const sender = relay.sessionId === "" ? undefined : await workSessionOf(relay.sessionId, config);

    return {
        from: relay.from.name,
        via: relay.via,
        ...(sender === undefined ? {} : { thread: { messageId: sender.record.id, title: sender.record.title ?? "스레드" } }),
    };
};

/** 답이 설 스레드의 번호와 제목 */
const threadOf = async (messageId: string | undefined, info: ChannelInfo, config: KernelConfig): Promise<{ readonly messageId: string; readonly title: string } | undefined> =>
{
    const root = messageId === undefined ? undefined : await config.store.getChannelMessage(config.tenantId, messageId);

    return root === undefined ? undefined : { messageId: root.id, title: threadTitle(root.text, info.roster.map((member) => member.name)) };
};

/** 작업의 세션이면 그 작업과 보고를 받는 이의 이름(2026-11-23). 작업의 세션이 아니면 `undefined` 다 */
const taskOf = async (record: SessionRecord, info: ChannelInfo, config: KernelConfig): Promise<BriefingTask | undefined> =>
{
    if (record.taskId === undefined)
    {
        return undefined;
    }

    const [tasks, sessions] = await Promise.all([config.store.listTasks(config.tenantId, { projectId: info.scope.projectId }), workSessionRefs(info.scope.projectId, config)]);
    const task = tasks.find((each) => each.id === record.taskId);

    if (task === undefined)
    {
        return undefined;
    }

    const target = reportTarget(task, tasks, info.coordinator?.instanceId, sessions);
    const reportsTo = target.kind === "coordinator" ? info.coordinator?.name ?? "코디네이터" : info.names.get(target.kind === "lead" ? target.instanceId : target.userId) ?? "부모의 담당자";
    const parent = byId(tasks, task.parentId);

    return { id: task.id, title: task.title, status: task.status, reportsTo, ...(parent === undefined ? {} : { parent: parent.title }) };
};

/** 맡긴 말(`thread.open` · `task.claim`)로 연 세션이면 맡긴 이 */
const DELEGATIONS: ReadonlySet<Relay["via"]> = new Set(["thread.open", "task.claim"]);

/**
 * 스레드의 첫 줄(2026-12-09 부터 뿌리 메시지 없이). 세션의 제목이고, 쓴 이는 그 세션을 연 말의 보낸 이(맡긴 이 · 말한 사람)다
 */
const rootOf = (record: SessionRecord, session: BriefingSession): { readonly line: ThreadLine; readonly delegator?: string } =>
{
    const first = session.events.map(({ event }) => event).find((event): event is Extract<SessionEvent, { kind: "user.said" }> => event.kind === "user.said");
    const delegator = first?.relay !== undefined && DELEGATIONS.has(first.relay.via) ? first.relay.from.name : undefined;
    const who = first?.relay?.from.name ?? first?.by?.name ?? "사람";

    return { line: { at: record.createdAt, who, role: "root", text: record.title ?? "" }, ...(delegator === undefined ? {} : { delegator }) };
};

/** 코디네이터의 채널 세션의 브리핑. 채널 세션이 아니면 `undefined` 다. 하루치 채널 세션(10c-4)도 같은 브리핑을 받는다 */
const channelBriefing = async (session: BriefingSession, tools: ReadonlyArray<string>, config: KernelConfig): Promise<Briefing | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, session.id);
    const mark = record === undefined ? undefined : channelMarkOf(record);
    const scope = mark === undefined ? undefined : channelOfKey(mark.key);
    const info = scope === undefined ? undefined : await channelInfo(scope, config);

    if (mark === undefined || info === undefined || record?.instanceId === undefined)
    {
        return undefined;
    }

    const events = session.events.map(({ event }) => event);
    const opening = openingOf(session);
    const refresh = events.filter((event) => event.kind === "user.said").length <= 1 ? "first" : compactedSince(events) ? "compacted" : undefined;
    const instanceId = record.instanceId;
    const [purpose, memory, received, replyThread, sharedFiles] = await Promise.all([
        refresh === undefined ? Promise.resolve(undefined) : purposeOf(info.scope, config),
        refresh === undefined ? Promise.resolve([]) : memoryOf(session.id, instanceId, config),
        opening?.relay?.via === "coordinator.send" ? receivedOf(opening.relay, config) : Promise.resolve(undefined),
        threadOf(replyThreadOf(opening), info, config),
        refresh === undefined ? Promise.resolve([]) : sharedFilesOf(info.scope, session.id, config),
    ]);
    const person = opening?.inbound?.person;

    return composeChannelBriefing({
        channel: briefingChannel(info, purpose),
        agent: info.names.get(record.instanceId) ?? "코디네이터",
        ...(refresh === undefined ? {} : { refresh }),
        ...(memory.length === 0 ? {} : { memory }),
        ...(sharedFiles.length === 0 ? {} : { sharedFiles }),
        ...(received === undefined ? person === undefined ? {} : { from: { kind: "person", name: person.name } } : { from: { kind: "relay", relay: received } }),
        ...(replyThread === undefined ? {} : { replyThread }),
        notes: pendingNotes(events).map((note) => ({
            line: note.line,
            ...(note.result === undefined ? {} : { result: note.result }),
            ...(note.by === undefined ? {} : { by: note.by }),
            ...(note.reply === undefined ? {} : { reply: note.reply }),
            ...(note.error === undefined ? {} : { error: note.error }),
        })),
        tools,
    });
};

/** 그 턴에 붙일 브리핑. 채널 스레드 · 채널 세션이 아니거나, 스레드의 다음 턴인데 새로 온 말도 전한 말도 없으면 `undefined` 다 */
export const briefingFor = async (session: BriefingSession, tools: ReadonlyArray<string>, config: KernelConfig): Promise<Briefing | undefined> =>
{
    const thread = await workSessionOf(session.id, config);
    const instanceId = thread?.record.instanceId;

    if (thread === undefined)
    {
        return channelBriefing(session, tools, config);
    }

    if (instanceId === undefined)
    {
        return undefined;
    }

    const said = session.events.filter(({ event }) => event.kind === "user.said").map(({ at }) => at);
    const previous = said.length >= 2 ? said[said.length - 2] : undefined;
    const relay = openingOf(session)?.relay;
    const { record, info } = thread;
    const first = previous === undefined;
    const [rhythm, purpose, memory, sharedFiles, task] = await Promise.all([
        channelRhythm(info.scope, config),
        first ? purposeOf(info.scope, config) : Promise.resolve(undefined),
        first ? memoryOf(session.id, instanceId, config) : Promise.resolve([]),
        first ? sharedFilesOf(info.scope, session.id, config) : Promise.resolve([]),
        first ? taskOf(record, info, config) : Promise.resolve(undefined),
    ]);
    const root = rootOf(record, session);

    // ⚠ 스레드는 세션 하나라 다른 세션에 선 스레드의 말(`lines`)이 없다. 지난 말은 이 세션의 대화가 든다
    return composeBriefing({
        channel: briefingChannel(info, purpose),
        agent: info.names.get(instanceId) ?? "에이전트",
        root: root.line,
        lines: [],
        ...(memory.length === 0 ? {} : { memory }),
        ...(sharedFiles.length === 0 ? {} : { sharedFiles }),
        ...(root.delegator === undefined ? {} : { delegatedBy: root.delegator }),
        ...(task === undefined ? {} : { task }),
        ...(relay === undefined || relay.via === "coordinator.send" ? {} : { relayed: { from: relay.from.name, via: relay.via } }),
        tools,
        timezone: rhythm.timezone,
        ...(previous === undefined ? {} : { since: new Date(session.startedAt + previous).toISOString() }),
    });
};
