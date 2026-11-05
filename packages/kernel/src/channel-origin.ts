import { channelOfKey, replyThreadOf } from "@os-playground/agents";

import { channelInfo, threadOfSession, timelineOf, type ChannelInfo } from "./channel-context";
import { channelMarkOf } from "./channel-session";
import type { KernelConfig } from "./config";

/**
 * 세션이 선 채널과 스레드(10c). 코디네이터의 보고(`inbox.report`)가 어느 채널 · 스레드에서 왔는지 링크를 싣는 데 쓴다.
 *
 * | 세션 | 채널 | 스레드 |
 * |---|---|---|
 * | 채널 스레드의 세션(`threadId`) | 그 뿌리 메시지의 채널 | 그 뿌리 메시지 |
 * | 코디네이터의 채널 세션(머리의 `channel`, 10c-5) | 머리에 적은 채널 | 지금 차례를 연 말이 온 스레드(알림으로 깨운 차례면 없다) |
 * | 그 밖(사람이 연 세션 · 일정 · 웹훅 · 앱이 깨운 세션) | 없다 | 없다 |
 *
 * ⚠ **모델이 넘긴 값으로 정하지 않는다.** 세션의 기록(스레드 칸 · 머리의 채널 세션 표시 · 지금 차례를 연 말의 출처)으로만 찾는다. 그래서 보고의
 *    링크는 모델이 잘못 적어도 엉뚱한 채널을 가리키지 않고, 재생이 처리기를 다시 불러도 지금의 장부의 채널을 가리킨다.
 * ⚠ 채널 세션의 스레드는 그 차례의 답이 설 스레드와 같다(도메인의 `replyThreadOf`). 사람이 스레드에서 코디네이터에게 보고를 청하면 그 보고의
 *    「스레드 보기」가 그 스레드로 간다.
 */
export interface SessionChannel
{
    readonly info: ChannelInfo;
    /** 스레드의 뿌리 메시지 번호. 채널 세션이면 지금 차례가 온 스레드이고, 없을 수 있다 */
    readonly threadId?: string;
}

export const channelOfSession = async (sessionId: string, config: KernelConfig): Promise<SessionChannel | undefined> =>
{
    const thread = await threadOfSession(sessionId, config);

    if (thread !== undefined)
    {
        return { info: thread.info, threadId: thread.root.id };
    }

    const record = await config.store.getSession(config.tenantId, sessionId);
    const mark = record === undefined ? undefined : channelMarkOf(record);
    const scope = mark === undefined ? undefined : channelOfKey(mark.key);
    const info = scope === undefined ? undefined : await channelInfo(scope, config);

    if (record === undefined || info === undefined)
    {
        return undefined;
    }

    const opening = [...(await timelineOf(record, config)).events].reverse().map(({ event }) => event).find((event) => event.kind === "user.said");
    const threadId = opening?.kind === "user.said" ? replyThreadOf(opening) : undefined;

    return { info, ...(threadId === undefined ? {} : { threadId }) };
};
