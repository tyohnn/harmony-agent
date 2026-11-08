import { channelOfKey, compactedSince, composeBriefing, composeChannelBriefing, pendingNotes, replyThreadOf, threadTitle, type Briefing, type BriefingChannel, type BriefingSharedFile, type ChannelScope, type PlacedMemory, type ReceivedRelay } from "@os-playground/agents";
import type { Relay, SessionEvent } from "@os-playground/session";

import { channelInfo, channelRhythm, delegatedBy, rootLine, threadLines, threadOfSession, type ChannelInfo } from "./channel-context";
import { purposeOf } from "./channel-purpose";
import { channelMarkOf } from "./channel-session";
import type { KernelConfig } from "./config";
import { dmBriefingFor } from "./dm-threads";
import { listSpace } from "./drive";
import { placedMemory, sessionPlaces } from "./memory-context";
import { spaceId } from "./system-tools/drive";

/**
 * 채널 세션들의 차례에 붙일 브리핑을 모은다(10c). 글을 짜는 규칙은 도메인의 `composeBriefing` · `composeChannelBriefing` 이 갖고, 여기서는
 * 장부와 채널 공간에서 재료를 읽어 넘긴다.
 *
 * - **스레드 세션**: 채널(목적 포함) · 메모리 · 스레드의 말 · 위임. 코디네이터가 전한 말(`thread.send` · `thread.open`)로 시작한 차례면
 *   누가 전했는지와 사슬을 더한다(10c-4).
 * - **코디네이터의 채널 세션(10c-5)**: 첫 차례와 압축 뒤 첫 차례는 채널(목적 포함) · 메모리를 싣고, 차례마다 받은 말(사람이 채널에
 *   남긴 말이면 그 사람, `coordinator.send` 면 보낸 이)과 답이 설 스레드, 아직 실리지 않은 스레드 끝 알림을 싣는다.
 * - **메모리(2026-11-06)**: 채널 요약과 날짜별 일지를 걷은 자리다. 프로젝트 채널은 프로젝트 → 이 에이전트가 속한 참여 팀 → 에이전트, 팀 채널은 팀 →
 *   에이전트의 `MEMORY.md` 와 다른 메모리 파일의 목록을 그 세션의 자격으로 읽어 싣는다(`memory-context.ts`).
 *
 * ⚠ **채널의 상태를 싣는 차례(스레드의 첫 차례 · 채널 세션의 첫 차례와 압축 뒤 첫 차례)에는 이 채널 공간에 공유받은 파일도 싣는다.** 드라이브 API 의
 *    목록을 그 세션의 자격으로 불러 받으므로, 그 대화의 청중이 읽지 못하는 파일은 싣지 않는다(공유 판정 그대로, 2026-11-06). 몫과 넘칠 때 먼저 빼는
 *    것은 도메인이 정한다.
 * ⚠ **첫 차례인지는 그 세션의 사람의 말(`user.said`) 수로 정한다.** 지금 차례의 말은 이미 사건에 있으므로, 둘 이상이면 바로 앞 말의
 *    시각 뒤에 다른 세션에 새로 온 말만 싣는다. 그래서 스레드에 둘째로 불린 에이전트도 첫 차례에 앞선 말을 모두 받는다.
 * ⚠ 배포가 연 세션에만 붙인다. 배포 없는 코디네이터 v0 은 더 꺼내 볼 도구가 없다.
 * ⚠ 브리핑은 모델 입력 앞에 붙고 사람의 말은 그대로다. 재생은 같은 말로 차례를 맞추고 브리핑은 지금의 장부로 다시 짓는다. 전한 말의
 *    글에도 이름 · 번호를 넣지 않고 꼬리표와 브리핑에만 실어서 재생이 같은 말로 녹취를 찾는다.
 */
export interface BriefingSession
{
    readonly id: string;
    readonly startedAt: number;
    readonly events: ReadonlyArray<{ readonly at: number; readonly event: SessionEvent }>;
}

/** 브리핑의 「채널」. 목적은 채널의 상태를 싣는 차례에만 읽어 넘긴다(적은 적 없는 지난 채널은 그때 캔버스에서 옮긴다) */
const briefingChannel = (info: ChannelInfo, purpose?: string): BriefingChannel => ({
    key: info.key,
    name: info.name,
    kind: info.scope.kind,
    ...(info.slug === undefined ? {} : { slug: info.slug }),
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

/** 지금 차례를 연 말 */
const openingOf = (session: BriefingSession): Extract<SessionEvent, { kind: "user.said" }> | undefined =>
    [...session.events].reverse().map(({ event }) => event).find((event): event is Extract<SessionEvent, { kind: "user.said" }> => event.kind === "user.said");

/** 꼬리표를 브리핑의 받은 말로 옮긴다. 보낸 스레드가 있으면 그 제목을 찾아 싣는다 */
const receivedOf = async (relay: Relay, info: ChannelInfo, config: KernelConfig): Promise<ReceivedRelay> =>
{
    const root = relay.threadId === undefined ? undefined : await config.store.getChannelMessage(config.tenantId, relay.threadId);

    return {
        from: relay.from.name,
        via: relay.via,
        hops: relay.hops,
        ...(root === undefined ? {} : { thread: { messageId: root.id, title: threadTitle(root.text, info.roster.map((member) => member.name)) } }),
    };
};

/** 답이 설 스레드의 번호와 제목 */
const threadOf = async (messageId: string | undefined, info: ChannelInfo, config: KernelConfig): Promise<{ readonly messageId: string; readonly title: string } | undefined> =>
{
    const root = messageId === undefined ? undefined : await config.store.getChannelMessage(config.tenantId, messageId);

    return root === undefined ? undefined : { messageId: root.id, title: threadTitle(root.text, info.roster.map((member) => member.name)) };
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
        opening?.relay?.via === "coordinator.send" ? receivedOf(opening.relay, info, config) : Promise.resolve(undefined),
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

/** 그 차례에 붙일 브리핑. 채널 스레드 · 채널 세션이 아니거나, 스레드의 다음 차례인데 새로 온 말도 전한 말도 없으면 `undefined` 다 */
export const briefingFor = async (session: BriefingSession, tools: ReadonlyArray<string>, config: KernelConfig): Promise<Briefing | undefined> =>
{
    // ⚠ DM 과 DM 스레드는 채널이 아니라 제 브리핑을 받는다(2026-11-08, `dm-threads.ts`)
    const dm = await dmBriefingFor(session, tools, config);

    if (dm !== undefined)
    {
        return dm === "none" ? undefined : dm;
    }

    const thread = await threadOfSession(session.id, config);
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
    const { root, info } = thread;
    const first = previous === undefined;
    const [lines, rhythm, purpose, memory, sharedFiles] = await Promise.all([
        threadLines(root, info, config, session.id),
        channelRhythm(info.scope, config),
        first ? purposeOf(info.scope, config) : Promise.resolve(undefined),
        first ? memoryOf(session.id, instanceId, config) : Promise.resolve([]),
        first ? sharedFilesOf(info.scope, session.id, config) : Promise.resolve([]),
    ]);
    const delegator = delegatedBy(root, info, instanceId);

    return composeBriefing({
        channel: briefingChannel(info, purpose),
        agent: info.names.get(instanceId) ?? "에이전트",
        root: rootLine(root, info),
        lines,
        ...(memory.length === 0 ? {} : { memory }),
        ...(sharedFiles.length === 0 ? {} : { sharedFiles }),
        ...(delegator === undefined ? {} : { delegatedBy: delegator.name }),
        ...(relay === undefined || relay.via === "coordinator.send" ? {} : { relayed: { from: relay.from.name, via: relay.via, hops: relay.hops } }),
        tools,
        timezone: rhythm.timezone,
        ...(previous === undefined ? {} : { since: new Date(session.startedAt + previous).toISOString() }),
    });
};
