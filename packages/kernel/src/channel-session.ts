import { channelSessionTitle, systemPrincipal, type SessionRecord } from "@os-playground/agents";

import type { ChannelInfo } from "./channel-context";
import type { KernelConfig } from "./config";
import { sendMessage, startInstanceSession, type OutgoingMessage } from "./turns";

/**
 * 코디네이터의 채널 세션(10c-4). 채널마다 하루에 하나인 코디네이터의 세션이고, 스레드가 아니다. 그날 안에서는 같은 세션을 이어 가고
 * 날짜가 바뀌면 새로 연다(`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것」).
 *
 * - 스레드의 에이전트가 `coordinator.send` 로 보낸 말과 하루 끝 정리(`tickChannelDays`)가 이 세션에 닿는다.
 * - 세션 기록의 머리(`header.channel`)에 채널과 날짜를 적는다. 표를 고치지 않고 장부 셋(메모리 · 파일 · Postgres)이 머리를 그대로
 *   돌려주므로 마이그레이션이 없다. 「최근 세션」과 DM 은 이 표시로 채널 세션을 뺀다.
 *
 * ⚠ **같은 채널 · 같은 날의 보내기는 한 번에 하나씩 한다.** 세션이 없을 때 둘이 함께 오면 둘 다 새 세션을 열기 때문이다. 줄은 이
 *    프로세스 안에만 선다. 서버가 여럿이면 드물게 하루에 둘이 설 수 있고, 그때 찾기는 먼저 연 세션을 고른다.
 * ⚠ 보관한 채널 세션은 찾지 않는다. 사람이 보관했으면 그날 다음 말은 새 채널 세션을 연다.
 * ⚠ **채널 세션은 사람이 연 세션이 아니다.** 사람의 말에서 시작한 사슬로 와도 그 조직의 시스템(`channel-day`)으로 열고 잇는다. 그래서 연 사람
 *    (`openedBy`)이 없고, 그 세션의 차례가 부르는 도구도 시스템의 자격으로 돈다.
 * ⚠ 채널 세션도 배포가 연 세션이라 코디네이터의 배포가 가리키는 환경(없으면 조직의 기본 환경)을 적고 그 배포의 컴퓨터에서 돈다(`turns.ts`).
 */
export interface ChannelDay
{
    readonly key: string;
    readonly day: string;
}

/** 세션 기록의 채널 세션 표시. 채널 세션이 아니면 `undefined` 다 */
export const channelDayOf = (record: Pick<SessionRecord, "header">): ChannelDay | undefined => record.header.channel;

const coordinatorSessions = async (instanceId: string, config: KernelConfig): Promise<ReadonlyArray<SessionRecord>> =>
    config.store.listSessions(config.tenantId, { instanceId });

/** 그 채널의 채널 세션들. 날짜가 늦은 것이 먼저이고, 같은 날이면 먼저 연 것이 먼저다. 코디네이터가 없는 채널이면 빈 목록이다 */
export const daySessions = async (info: ChannelInfo, config: KernelConfig): Promise<ReadonlyArray<SessionRecord & { readonly header: { readonly channel: ChannelDay } }>> =>
{
    if (info.coordinator === undefined)
    {
        return [];
    }

    const sessions = (await coordinatorSessions(info.coordinator.instanceId, config)).flatMap((record) =>
    {
        const channel = channelDayOf(record);

        return channel === undefined || channel.key !== info.key ? [] : [{ ...record, header: { ...record.header, channel } }];
    });

    return [...sessions].sort((left, right) => right.header.channel.day.localeCompare(left.header.channel.day) || left.createdAt.localeCompare(right.createdAt));
};

/** 그 채널 · 그날의 채널 세션 */
export const daySession = async (info: ChannelInfo, day: string, config: KernelConfig): Promise<SessionRecord | undefined> =>
    (await daySessions(info, config)).find((record) => record.header.channel.day === day);

export type DayDelivery =
    | { readonly kind: "sent" | "queued" | "started"; readonly sessionId: string }
    /** 코디네이터가 없거나 그 배포가 사라졌다 */
    | { readonly kind: "missing" };

const holder = globalThis as typeof globalThis & { osPlaygroundDayLines?: Map<string, Promise<unknown>> };

/** 같은 열쇠의 일을 한 번에 하나씩 돌린다 */
const inLine = async <T>(key: string, work: () => Promise<T>): Promise<T> =>
{
    holder.osPlaygroundDayLines ??= new Map();

    const lines = holder.osPlaygroundDayLines;
    const previous = lines.get(key) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(work);
    const settled = current.catch(() => undefined);

    lines.set(key, settled);
    void settled.then(() =>
    {
        if (lines.get(key) === settled)
        {
            lines.delete(key);
        }
    });

    return current;
};

/**
 * 그날 채널 세션에 말을 보낸다. 있으면 잇고(도는 중이면 대기열), 없으면 코디네이터의 배포로 새로 연다. 새로 열면 머리에 채널과
 * 날짜를, 제목에 「채널 이름 · 11월 5일」을 적는다.
 */
export const sendToDay = async (info: ChannelInfo, day: string, message: OutgoingMessage, config: KernelConfig): Promise<DayDelivery> =>
{
    const coordinator = info.coordinator;

    if (coordinator === undefined)
    {
        return { kind: "missing" };
    }

    const system = { ...config, principal: systemPrincipal("channel-day") };

    return inLine(`${config.tenantId}/${info.key}/${day}`, async (): Promise<DayDelivery> =>
    {
        const existing = await daySession(info, day, system);
        const sent = existing === undefined ? "missing" : await sendMessage(existing.id, message, system);

        if (existing !== undefined && sent !== "missing")
        {
            return { kind: sent, sessionId: existing.id };
        }

        const started = await startInstanceSession(coordinator.instanceId, message, system, { channel: { key: info.key, day }, title: channelSessionTitle(info.name, day) });

        return started === undefined ? { kind: "missing" } : { kind: "started", sessionId: started.id };
    });
};
