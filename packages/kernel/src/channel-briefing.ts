import { CANVAS_PATH, composeBriefing, SUMMARY_PATH, type Briefing } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { channelRhythm, delegatedBy, readChannelFile, rootLine, threadLines, threadOfSession } from "./channel-context";
import type { KernelConfig } from "./config";

/**
 * 스레드 세션의 차례에 붙일 브리핑을 모은다(10c). 글을 짜는 규칙은 도메인의 `composeBriefing` 이 갖고, 여기서는 장부와 채널 공간에서
 * 재료(채널 · 캔버스 · 요약 · 스레드의 말 · 위임)를 읽어 넘긴다.
 *
 * ⚠ **첫 차례인지는 그 세션의 사람의 말(`user.said`) 수로 정한다.** 지금 차례의 말은 이미 사건에 있으므로, 둘 이상이면 바로 앞 말의
 *    시각 뒤에 다른 세션에 새로 온 말만 싣는다. 그래서 스레드에 둘째로 불린 에이전트도 첫 차례에 앞선 말을 모두 받는다.
 * ⚠ 배포가 연 세션에만 붙인다. 배포 없는 코디네이터 v0 은 더 꺼내 볼 도구가 없다.
 * ⚠ 브리핑은 모델 입력 앞에 붙고 사람의 말은 그대로다. 재생은 같은 말로 차례를 맞추고 브리핑은 지금의 장부로 다시 짓는다.
 */
export interface BriefingSession
{
    readonly id: string;
    readonly startedAt: number;
    readonly events: ReadonlyArray<{ readonly at: number; readonly event: SessionEvent }>;
}

/** 그 차례에 붙일 브리핑. 채널 스레드의 세션이 아니거나, 다음 차례인데 새로 온 말이 없으면 `undefined` 다 */
export const briefingFor = async (session: BriefingSession, tools: ReadonlyArray<string>, config: KernelConfig): Promise<Briefing | undefined> =>
{
    const thread = await threadOfSession(session.id, config);
    const instanceId = thread?.record.instanceId;

    if (thread === undefined || instanceId === undefined)
    {
        return undefined;
    }

    const said = session.events.filter(({ event }) => event.kind === "user.said").map(({ at }) => at);
    const previous = said.length >= 2 ? said[said.length - 2] : undefined;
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
        channel: { key: info.key, name: info.name, kind: info.scope.kind, members: info.roster.map((member) => member.name), ...(info.coordinator === undefined ? {} : { coordinator: info.coordinator.name }) },
        agent: info.names.get(instanceId) ?? "에이전트",
        root: rootLine(root, info),
        lines,
        ...(canvas === undefined ? {} : { canvas: canvas.content }),
        ...(summary === undefined ? {} : { summary: summary.content }),
        ...(delegator === undefined ? {} : { delegatedBy: delegator.name }),
        tools,
        timezone: rhythm.timezone,
        ...(previous === undefined ? {} : { since: new Date(session.startedAt + previous).toISOString() }),
    });
};
