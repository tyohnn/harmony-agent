import { randomUUID } from "node:crypto";

import { channelSessionName, pendingNotes, systemPrincipal, wakesNow, type SessionRecord } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import type { ChannelInfo } from "./channel-context";
import type { KernelConfig } from "./config";
import { emitter, liveIn, loadSession, type LiveSession } from "./registry";
import { openInstanceSession, sendMessage, startInstanceSession, type OutgoingMessage } from "./turns";
import { WAKE_TEXT } from "./wake-text";

/**
 * 코디네이터의 채널 세션(10c-5). 채널마다 하나이고 날마다 끊지 않는다. 길어지면 SDK 의 압축에 맡긴다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것 2」).
 *
 * - 코디네이터에게 가는 말은 모두 이 세션에 온다(`sendToChannel`): 사람이 채널에서 코디네이터에게 남긴 말과 `coordinator.send` 로 온 말이다.
 *   한 번에 한 턴만 실행되고, 실행되는 동안 온 말은 대기열에 선다.
 * - 스레드의 턴이 끝나면 알림이 곧바로 이 세션에 닿는다(`noteToChannel`). 스레드의 에이전트가 끝나면 코디네이터에게 알림이 간다(Claude Code 의
 *   agent teams 에서 teammate 가 끝나면 lead 에게 알림이 가는 모양). 쉬고 있으면 그 알림으로 곧바로 한 턴을 열고(`WAKE_TEXT`), 실행되고 있으면 그 턴이 끝난 뒤 쌓인 알림을 한 차례로 넘긴다
 *   (`wakeOnNotes`, `turns.ts` 가 턴 끝에 호출한다). 시간으로 모으지 않는다.
 * - 세션 기록의 머리(`header.channel`)에 채널을 적는다. 표를 고치지 않고 DB 셋이 머리를 그대로 돌려주므로 마이그레이션이 없다. 「최근 세션」과
 *   DM 은 이 표시로 채널 세션을 뺀다.
 *
 * ⚠ **채널마다 하루에 하나이던 세션(10c-4, 머리에 `day` 가 있다)은 찾지 않는다.** 지난 DB 의 그 세션은 그대로 읽히지만, 채널 세션은 날짜 없는
 *    표시로 새로 선다. 하루치 세션을 이어받으면 하루 끝 정리를 위해 지은 대화가 섞인다.
 * ⚠ **같은 채널의 보내기와 알림은 한 번에 하나씩 한다.** 세션이 없을 때 둘이 함께 오면 둘 다 새 세션을 열고, 쉬고 있을 때 알림 둘이 함께 오면
 *    둘 다 실행하기 때문이다. 줄은 이 프로세스 안에만 선다. 서버가 여럿이면 드물게 채널 세션이 둘 설 수 있고, 그때 찾기는 먼저 연 세션을 선택한다.
 * ⚠ 보관한 채널 세션은 찾지 않는다. 사람이 보관했으면 다음 메시지는 새 채널 세션을 연다.
 * ⚠ **채널 세션은 사람이 연 세션이 아니다.** 사람의 메시지가 와도 그 조직의 시스템(`channel`)으로 열고 잇는다. 그래서 연 사람(`openedBy`)이 없고, 그
 *    세션의 턴이 호출하는 도구도 시스템의 자격으로 실행된다. 말마다 남긴 사람은 그 말의 `inbound` 에 적는다.
 * ⚠ 채널 세션도 고용한 에이전트가 연 세션이라 코디네이터의 고용한 에이전트가 가리키는 환경(없으면 실행 주체의 기본 환경)을 적고 그 고용한 에이전트의 컴퓨터에서 실행된다(`turns.ts`).
 */
export { WAKE_TEXT } from "./wake-text";

/** 세션 기록의 채널 세션 표시. `day` 는 하루치 채널 세션(10c-4)에만 있다 */
export interface ChannelMark
{
    readonly key: string;
    readonly day?: string;
}

/** 세션 기록의 채널 세션 표시. 채널 세션이 아니면 `undefined` 다 */
export const channelMarkOf = (record: Pick<SessionRecord, "header">): ChannelMark | undefined => record.header.channel;

/** 그 채널의 채널 세션. 코디네이터가 없는 채널이면 `undefined` 다 */
export const channelSession = async (info: Pick<ChannelInfo, "key" | "coordinator">, config: KernelConfig): Promise<SessionRecord | undefined> =>
{
    if (info.coordinator === undefined)
    {
        return undefined;
    }

    const sessions = (await config.store.listSessions(config.tenantId, { instanceId: info.coordinator.instanceId })).filter((record) => record.header.channel?.key === info.key && record.header.channel.day === undefined);

    return [...sessions].sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
};

const holder = globalThis as typeof globalThis & { osPlaygroundChannelLines?: Map<string, Promise<unknown>> };

/** 같은 키의 일을 한 번에 하나씩 실행한다 */
const inLine = async <T>(key: string, work: () => Promise<T>): Promise<T> =>
{
    holder.osPlaygroundChannelLines ??= new Map();

    const lines = holder.osPlaygroundChannelLines;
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

const lineOf = (config: KernelConfig, key: string): string => `${config.tenantId}/${key}`;

/** 채널 세션은 그 조직의 시스템으로 열고 잇는다 */
const asSystem = (config: KernelConfig): KernelConfig => ({ ...config, principal: systemPrincipal("channel") });

const openOptions = (info: ChannelInfo): { readonly channel: { readonly key: string }; readonly title: string } => ({ channel: { key: info.key }, title: channelSessionName(info.name, info.scope.kind) });

export type ChannelDelivery =
    | { readonly kind: "sent" | "queued" | "started"; readonly sessionId: string }
    /** 코디네이터가 없거나 그 고용한 에이전트가 사라졌다 */
    | { readonly kind: "missing" };

/** 채널 세션에 말을 보낸다. 있으면 잇고(실행되는 중이면 대기열), 없으면 코디네이터의 고용한 에이전트로 「프로젝트 이름 · 코디네이터」를 연다 */
export const sendToChannel = async (info: ChannelInfo, message: OutgoingMessage, config: KernelConfig): Promise<ChannelDelivery> =>
{
    const coordinator = info.coordinator;

    if (coordinator === undefined)
    {
        return { kind: "missing" };
    }

    const system = asSystem(config);

    return inLine(lineOf(config, info.key), async (): Promise<ChannelDelivery> =>
    {
        const existing = await channelSession(info, system);
        const sent = existing === undefined ? "missing" : await sendMessage(existing.id, message, system);

        if (existing !== undefined && (sent === "sent" || sent === "queued"))
        {
            return { kind: sent, sessionId: existing.id };
        }

        const started = await startInstanceSession(coordinator.instanceId, message, system, openOptions(info));

        return started === undefined ? { kind: "missing" } : { kind: "started", sessionId: started.id };
    });
};

/** 알림을 받은 채널 세션을 지금 실행한다. 쉬고 있고 대기열이 비었고 쌓인 알림이 있을 때만이다 */
const wakeIfIdle = async (session: LiveSession, config: KernelConfig): Promise<boolean> =>
{
    const pending = pendingNotes(session.events.map((timed) => timed.event)).length;

    if (!wakesNow({ running: session.turn !== undefined, queued: session.queue.length, pending }))
    {
        return false;
    }

    return (await sendMessage(session.id, { text: WAKE_TEXT, wake: true }, config)) === "sent";
};

/** 스레드의 턴이 끝났다는 알림 하나. 번호와 종류는 커널이 붙인다 */
export type ChannelNote = Omit<Extract<SessionEvent, { kind: "channel.noted" }>, "kind" | "id">;

export type NoteDelivery =
    | { readonly kind: "noted"; readonly sessionId: string; readonly woke: boolean }
    | { readonly kind: "missing" };

/**
 * 스레드의 턴이 끝났다는 알림을 채널 세션에 넘긴다. 채널 세션이 없으면 턴 없이 열고, 알림을 DB 에 덧붙인 뒤 쉬고 있으면 곧바로 실행한다.
 * 실행되고 있으면 그 턴이 끝난 뒤 `wakeOnNotes` 가 실행한다. 코디네이터가 없는 채널이면 `missing` 이다.
 *
 * ⚠ **같은 번호(`noteId`)의 알림이 이미 섰으면 다시 세우지 않고 실행하지도 않는다**(2026-11-19). 소비자(`thread-notes.ts`)가 로그 번호에서 번호를 지어,
 *    빠른 길과 시계가 같은 끝남을 함께 넘겨도 알림은 한 번만 선다.
 */
export const noteToChannel = async (info: ChannelInfo, note: ChannelNote, config: KernelConfig, noteId: string = randomUUID()): Promise<NoteDelivery> =>
{
    const coordinator = info.coordinator;

    if (coordinator === undefined)
    {
        return { kind: "missing" };
    }

    const system = asSystem(config);

    return inLine(lineOf(config, info.key), async (): Promise<NoteDelivery> =>
    {
        const id = (await channelSession(info, system))?.id ?? (await openInstanceSession(coordinator.instanceId, system, openOptions(info)))?.id;
        const session = id === undefined ? undefined : await loadSession(id, system);

        if (session === undefined)
        {
            return { kind: "missing" };
        }

        if (session.events.some(({ event }) => event.kind === "channel.noted" && event.id === noteId))
        {
            return { kind: "noted", sessionId: session.id, woke: false };
        }

        // ⚠ 알림은 녹화 파일에 적지 않는다. 재생에서도 지금의 DB 가 알림을 다시 내기 때문이다
        emitter(session, false)({ kind: "channel.noted", id: noteId, ...note });

        return { kind: "noted", sessionId: session.id, woke: await wakeIfIdle(session, system) };
    });
};

/** 채널 세션의 턴이 끝나고 대기열이 비었을 때 호출한다. 그 턴이 실행되는 동안 쌓인 알림이 있으면 한 차례로 넘긴다. 실행했으면 `true` 다 */
export const wakeOnNotes = async (key: string, sessionId: string, config: KernelConfig): Promise<boolean> =>
{
    const system = asSystem(config);

    return inLine(lineOf(config, key), async () =>
    {
        const session = await liveIn(system, sessionId);

        return session === undefined ? false : wakeIfIdle(session, system);
    });
};
