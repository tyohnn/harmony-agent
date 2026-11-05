import { channelOfKey, sameChannel } from "@os-playground/agents";

import { channelInfo, threadOfSession, type ChannelInfo } from "./channel-context";
import { channelWakeOf } from "./channel-wake";
import type { KernelConfig } from "./config";

/**
 * 세션이 선 채널과 스레드(10c). 코디네이터의 보고(`inbox.report`)가 어느 채널 · 스레드에서 왔는지 링크를 싣는 데 쓴다.
 *
 * | 세션 | 채널 | 스레드 |
 * |---|---|---|
 * | 채널 스레드의 세션(`threadId`) | 그 뿌리 메시지의 채널 | 그 뿌리 메시지 |
 * | 스레드의 차례가 끝나 깨운 코디네이터의 세션 | 사건 번호의 채널 | 끝난 스레드 세션의 뿌리 메시지 |
 * | 채널의 하루가 끝나 깨운 코디네이터의 세션 | 사건 번호의 채널 | 없다 |
 * | 그 밖(사람이 연 세션 · 일정 · 웹훅 · 앱이 깨운 세션) | 없다 | 없다 |
 *
 * ⚠ **모델이 넘긴 값으로 정하지 않는다.** 세션의 기록(스레드 칸)과 그 세션을 연 실행의 사건 번호로만 찾는다. 그래서 보고의 링크는
 *    모델이 잘못 적어도 엉뚱한 채널을 가리키지 않고, 재생이 처리기를 다시 불러도 지금의 장부의 채널을 가리킨다.
 * ⚠ 깨운 세션의 실행은 세션을 연 뒤에 그 번호가 적힌다(`wake.ts`). 실물 차례는 모델이 첫 도구를 부르기까지 몇 초가 걸려 늘 적혀 있지만,
 *    속도 0 의 재생에서 첫 사건에 바로 부르면 아직 없을 수 있다. 그때는 채널 없이 답한다.
 */
export interface SessionChannel
{
    readonly info: ChannelInfo;
    /** 스레드의 뿌리 메시지 번호. 채널의 하루가 깨운 세션이면 없다 */
    readonly threadId?: string;
}

/** 배포의 실행 기록을 몇 줄까지 거슬러 찾는가. 지금 도는 세션을 연 실행은 늘 맨 앞쪽에 있다 */
const RUN_LOOKBACK = 100;

export const channelOfSession = async (sessionId: string, config: KernelConfig): Promise<SessionChannel | undefined> =>
{
    const thread = await threadOfSession(sessionId, config);

    if (thread !== undefined)
    {
        return { info: thread.info, threadId: thread.root.id };
    }

    const record = await config.store.getSession(config.tenantId, sessionId);
    const runs = record?.instanceId === undefined ? [] : await config.store.listRuns(config.tenantId, record.instanceId, RUN_LOOKBACK);
    const wake = runs.flatMap((run) => (run.sessionId === sessionId && run.eventId !== undefined ? [channelWakeOf(run.eventId)] : [])).find((each) => each !== undefined);
    const scope = wake === undefined ? undefined : channelOfKey(wake.channel);
    const info = scope === undefined ? undefined : await channelInfo(scope, config);

    if (wake === undefined || info === undefined)
    {
        return undefined;
    }

    const finished = wake.kind === "thread" ? await threadOfSession(wake.sessionId, config) : undefined;

    return finished !== undefined && sameChannel(finished.root.channel, info.scope) ? { info, threadId: finished.root.id } : { info };
};
