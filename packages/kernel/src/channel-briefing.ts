import { CANVAS_PATH, channelOfKey, composeBriefing, composeDayBriefing, digestPath, SUMMARY_PATH, threadTitle, type Briefing, type BriefingChannel, type ReceivedRelay } from "@os-playground/agents";
import type { Relay, SessionEvent } from "@os-playground/session";

import { channelInfo, channelRhythm, delegatedBy, readChannelFile, rootLine, threadLines, threadOfSession, type ChannelInfo } from "./channel-context";
import { channelDayOf } from "./channel-session";
import { DAILY_TEXT } from "./channel-wake";
import type { KernelConfig } from "./config";

/**
 * 채널 세션들의 차례에 붙일 브리핑을 모은다(10c). 글을 짜는 규칙은 도메인의 `composeBriefing` · `composeDayBriefing` 이 갖고, 여기서는
 * 장부와 채널 공간에서 재료를 읽어 넘긴다.
 *
 * - **스레드 세션**: 채널 · 캔버스 · 요약 · 스레드의 말 · 위임. 코디네이터가 전한 말(`thread.send` · `thread.open`)로 시작한 차례면
 *   누가 전했는지와 사슬을 더한다(10c-4).
 * - **코디네이터의 채널 세션(10c-4)**: 채널 · 캔버스 · 요약 · 그날 일지 · 받은 말(`coordinator.send` 로 보낸 이와 그 스레드).
 *   다음 차례는 받은 말만, 하루 끝 정리(`DAILY_TEXT`)는 그날 일지를 다시 싣는다.
 *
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

const briefingChannel = (info: ChannelInfo): BriefingChannel => ({
    key: info.key,
    name: info.name,
    kind: info.scope.kind,
    members: info.roster.map((member) => member.name),
    ...(info.coordinator === undefined ? {} : { coordinator: info.coordinator.name }),
});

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

/** 코디네이터의 채널 세션의 브리핑. 채널 세션이 아니면 `undefined` 다 */
const dayBriefing = async (session: BriefingSession, tools: ReadonlyArray<string>, config: KernelConfig): Promise<Briefing | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, session.id);
    const mark = record === undefined ? undefined : channelDayOf(record);
    const scope = mark === undefined ? undefined : channelOfKey(mark.key);
    const info = scope === undefined ? undefined : await channelInfo(scope, config);

    if (mark === undefined || info === undefined || record?.instanceId === undefined)
    {
        return undefined;
    }

    const opening = openingOf(session);
    const first = session.events.filter(({ event }) => event.kind === "user.said").length <= 1;
    const closing = opening?.relay === undefined && opening?.text.trim() === DAILY_TEXT.trim();
    const [canvas, summary, digest, received] = await Promise.all([
        first ? readChannelFile(info.scope, CANVAS_PATH, config) : Promise.resolve(undefined),
        first ? readChannelFile(info.scope, SUMMARY_PATH, config) : Promise.resolve(undefined),
        first || closing ? readChannelFile(info.scope, digestPath(mark.day), config) : Promise.resolve(undefined),
        opening?.relay?.via === "coordinator.send" ? receivedOf(opening.relay, info, config) : Promise.resolve(undefined),
    ]);

    return composeDayBriefing({
        channel: briefingChannel(info),
        agent: info.names.get(record.instanceId) ?? "코디네이터",
        day: mark.day,
        first,
        closing,
        ...(canvas === undefined ? {} : { canvas: canvas.content }),
        ...(summary === undefined ? {} : { summary: summary.content }),
        ...(digest === undefined ? {} : { digest: digest.content }),
        ...(received === undefined ? {} : { received }),
        tools,
    });
};

/** 그 차례에 붙일 브리핑. 채널 스레드 · 채널 세션이 아니거나, 스레드의 다음 차례인데 새로 온 말도 전한 말도 없으면 `undefined` 다 */
export const briefingFor = async (session: BriefingSession, tools: ReadonlyArray<string>, config: KernelConfig): Promise<Briefing | undefined> =>
{
    const thread = await threadOfSession(session.id, config);
    const instanceId = thread?.record.instanceId;

    if (thread === undefined)
    {
        return dayBriefing(session, tools, config);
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
    const [lines, rhythm, canvas, summary] = await Promise.all([
        threadLines(root, info, config, session.id),
        channelRhythm(info.scope, config),
        first ? readChannelFile(info.scope, CANVAS_PATH, config) : Promise.resolve(undefined),
        first ? readChannelFile(info.scope, SUMMARY_PATH, config) : Promise.resolve(undefined),
    ]);
    const delegator = delegatedBy(root, info, instanceId);

    return composeBriefing({
        channel: briefingChannel(info),
        agent: info.names.get(instanceId) ?? "에이전트",
        root: rootLine(root, info),
        lines,
        ...(canvas === undefined ? {} : { canvas: canvas.content }),
        ...(summary === undefined ? {} : { summary: summary.content }),
        ...(delegator === undefined ? {} : { delegatedBy: delegator.name }),
        ...(relay === undefined || relay.via === "coordinator.send" ? {} : { relayed: { from: relay.from.name, via: relay.via, hops: relay.hops } }),
        tools,
        timezone: rhythm.timezone,
        ...(previous === undefined ? {} : { since: new Date(session.startedAt + previous).toISOString() }),
    });
};
