import { channelOfKey } from "@os-playground/agents";

import { channelInfo, threadOfSession, type ChannelInfo } from "./channel-context";
import { channelDayOf } from "./channel-session";
import type { KernelConfig } from "./config";

/**
 * 세션이 선 채널과 스레드(10c). 코디네이터의 보고(`inbox.report`)가 어느 채널 · 스레드에서 왔는지 링크를 싣는 데 쓴다.
 *
 * | 세션 | 채널 | 스레드 |
 * |---|---|---|
 * | 채널 스레드의 세션(`threadId`) | 그 뿌리 메시지의 채널 | 그 뿌리 메시지 |
 * | 코디네이터의 채널 세션(머리의 `channel`, 10c-4) | 머리에 적은 채널 | 없다 |
 * | 그 밖(사람이 연 세션 · 일정 · 웹훅 · 앱이 깨운 세션) | 없다 | 없다 |
 *
 * ⚠ **모델이 넘긴 값으로 정하지 않는다.** 세션의 기록(스레드 칸과 머리의 채널 세션 표시)으로만 찾는다. 그래서 보고의 링크는 모델이
 *    잘못 적어도 엉뚱한 채널을 가리키지 않고, 재생이 처리기를 다시 불러도 지금의 장부의 채널을 가리킨다.
 * ⚠ 채널 세션의 표시는 세션을 열 때 머리에 함께 적는다. 그래서 첫 사건에 바로 불러도 채널이 선다. 10c-3 까지 스레드가 끝나 깨운
 *    코디네이터의 세션은 실행의 사건 번호로 찾았지만, 그 깨우기가 걷혀 그 갈래도 걷었다.
 */
export interface SessionChannel
{
    readonly info: ChannelInfo;
    /** 스레드의 뿌리 메시지 번호. 채널 세션이면 없다 */
    readonly threadId?: string;
    /** 코디네이터의 채널 세션이면 그 날짜 */
    readonly day?: string;
}

export const channelOfSession = async (sessionId: string, config: KernelConfig): Promise<SessionChannel | undefined> =>
{
    const thread = await threadOfSession(sessionId, config);

    if (thread !== undefined)
    {
        return { info: thread.info, threadId: thread.root.id };
    }

    const record = await config.store.getSession(config.tenantId, sessionId);
    const mark = record === undefined ? undefined : channelDayOf(record);
    const scope = mark === undefined ? undefined : channelOfKey(mark.key);
    const info = scope === undefined ? undefined : await channelInfo(scope, config);

    return mark === undefined || info === undefined ? undefined : { info, day: mark.day };
};
