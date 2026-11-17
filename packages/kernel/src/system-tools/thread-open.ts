import { CHANNEL_MESSAGE_LIMIT, channelOfKey, OWN_THREAD_LIMIT, RELAY_LIMIT, threadOpenPlan, type ThreadOpenSeat } from "@os-playground/agents";
import { speakerOf } from "@os-playground/session";
import { Schema } from "effect";

import { openOwnThreads, openThreadFor } from "../channel-context";
import type { KernelConfig } from "../config";
import { openOwnDmThreads, openThreadFromDm } from "../dm-threads";
import { liveIn } from "../registry";
import { channel, coordinated, fail, NO_CHANNEL, notCoordinator, ok, preview, reach, WIDER_CHANNEL, widensChannel, widerThanAudience } from "./channel";
import { defineTool, type ToolCaller, type ToolOutcome } from "./registry";
import { relayMark, relayOrStop, turnChain } from "./relay-chain";

/**
 * 스레드를 여는 시스템 도구 `thread.open`(`docs/decisions/2026-11-11-스레드를-여는-도구는-thread-open-하나이고-맡을-이를-비우면-자기-스레드다.md`).
 * 채널을 찾고 쓰기를 확인하는 판정은 채널 도구(`./channel.ts`)의 것을 함께 쓴다.
 *
 * - `thread.open`: 스레드를 여는 도구는 이것 하나다(2026-11-11, `dm.thread` 를 합쳤다). DM 세션과 코디네이터의 채널 세션에만 준다(`access: "opener"`).
 *   맡을 이(`member`)를 비우면 호출한 에이전트 자신의 스레드이고(DM 은 `dm-threads.ts`, 채널은 본문에 제목을 남기고 그 아래 코디네이터의 스레드 세션),
 *   채우면 그 채널의 팀원에게 맡긴다. 판정은 도메인의 `threadOpenPlan` 이다. 맡길 때 어느 채널을 맡았는지는 호출할 때마다 그 채널의 코디네이터인지로 다시 판정한다.
 * - 자기 스레드는 사람이 말한 턴에서만 연다. 스레드 끝 알림 · 시계가 실행한 턴에서 열면 스레드 끝 → 실행하기 → 새 스레드의 고리가 사람 없이 실행된다.
 * - `thread.open` 이 팀원에게 보내는 위임장도 에이전트끼리 전하는 말이라 사슬을 센다(10c-4, `relay-chain.ts`). 자기 스레드는 세지 않고 연 턴의 사슬을 그대로 담는다.
 *   다른 에이전트에게 넘긴 것이 아니기 때문이다. 자기 스레드의 고리는 사슬이 아니라 「사람이 말한 턴에서만 연다」가 막는다. 전한 말 · 알림으로 실행한 턴은 열지 못한다.
 */

/** 호출한 세션이 사람이 말한 턴에 있는가. 지금 턴을 연 말이 전한 말이 아니고 말한 사람(셸의 보낸 이 · 채널에 남긴 사람)이 있으면 그렇다 */
const byPerson = async (sessionId: string, config: KernelConfig): Promise<boolean> =>
{
    // ⚠ 실행되는 턴의 이벤트는 아직 DB 에 다 오르지 않았을 수 있어 메모리의 세션을 먼저 본다
    const live = await liveIn(config, sessionId);
    const events = live === undefined ? (await config.store.readEvents(sessionId)).map((entry) => entry.event) : live.events.map((timed) => timed.event);
    const said = [...events].reverse().find((event) => event.kind === "user.said");

    return said?.kind === "user.said" && said.relay === undefined && speakerOf(said) !== undefined;
};

/** 호출한 세션의 자리. DM 세션이면 `dm`, 그 밖은 채널이고 채널 세션이면 그 채널이다. 없는 세션이면 `undefined` 다 */
const seatOfCaller = async (caller: ToolCaller, config: KernelConfig): Promise<{ readonly seat: ThreadOpenSeat; readonly channel?: string } | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, caller.sessionId);

    if (record === undefined)
    {
        return undefined;
    }

    return record.header.dm === true ? { seat: "dm" } : { seat: "channel", ...(record.header.channel === undefined ? {} : { channel: record.header.channel.key }) };
};

const NOT_HUMAN_TURN = "사람이 말한 턴에서만 자기 스레드를 열 수 있어요. 결과는 이 세션의 답으로 남겨 주세요.";
const DM_MEMBER = "DM의 스레드는 이 에이전트 자신의 것이에요. 자기 스레드를 열려면 member 를 비우고, 팀원에게 맡기려면 channel 에 맡을 채널을 함께 적어 주세요.";
const DM_CHANNEL = "자기 스레드는 이 DM에 열려요. channel 을 비우고 다시 호출해 주세요. 그 채널의 팀원에게 맡기려면 member 를 함께 적어 주세요.";
const LIMITED = `지금 열어 둔 스레드가 ${OWN_THREAD_LIMIT}개예요. 스레드 하나가 끝나면 새로 열 수 있어요. 급한 일은 이 세션에서 바로 해 주세요.`;
const REFUSALS = { "dm-member": DM_MEMBER, "dm-channel": DM_CHANNEL, woken: NOT_HUMAN_TURN, limit: LIMITED } as const;
const NO_CHANNEL_GIVEN = "스레드를 열 채널을 channel 에 적어 주세요.";

/**
 * DM 에서 자기 스레드를 연다. 브리프는 DM 의 에이전트가 전한 말이라 사람의 메시지로 적히지 않는다.
 *
 * ⚠ **자기 스레드는 사슬을 세지 않는다.** 다른 에이전트에게 넘긴 것이 아니라 같은 에이전트의 세션이 하나 더 선 것이라, 지금 턴의 사슬을 그대로 담는다.
 *    고리는 사람이 말한 턴에서만 여는 것(`threadOpenPlan` 의 `byPerson`)이 막는다. 전한 말로 열린 스레드는 자기 스레드를 다시 열지 못한다.
 */
const openOwnInDm = async (input: { readonly title: string; readonly brief: string }, caller: ToolCaller, config: KernelConfig): Promise<ToolOutcome> =>
{
    const turn = await turnChain(caller.sessionId, config);
    const deployment = await config.store.getInstance(config.tenantId, caller.instanceId);
    const relay = relayMark("thread.open", { instanceId: caller.instanceId, name: deployment?.name ?? "에이전트" }, caller, turn.chain);
    const opened = await openThreadFromDm(caller.sessionId, { ...input, relay }, config);

    return opened === "missing" ? fail("DM에서만 스레드를 열 수 있어요.") : ok({ thread: opened.id, title: input.title.trim() });
};

/**
 * 이 세션에서 이 에이전트가 연 자기 스레드 가운데 끝나지 않은 것의 수. 세션은 DM 하나이거나 코디네이터의 채널 세션의 채널 하나다.
 * 상한과 비교하는 일은 도메인의 `threadOpenPlan` 이 한다(2026-11-11, 보안 리뷰: 주입받은 턴이 자기 스레드를 끝없이 열어 토큰을 쓰지 못하게).
 */
const openOwn = async (seat: { readonly seat: ThreadOpenSeat; readonly channel?: string }, caller: ToolCaller, config: KernelConfig): Promise<number> =>
{
    if (seat.seat === "dm")
    {
        return openOwnDmThreads(caller.sessionId, config);
    }

    const scope = seat.channel === undefined ? undefined : channelOfKey(seat.channel);

    return scope === undefined ? 0 : openOwnThreads(scope, caller.instanceId, config);
};

export const threadOpen = defineTool({
    name: "thread.open",
    description: `스레드를 연다. 파일과 도구를 오래 쓰는 일을 세션과 따로 실행할 때 쓰고, 짧은 질문에는 쓰지 않고 이 세션에서 바로 답한다. member 를 비우면 이 에이전트 자신의 스레드다. DM 에서는 같은 에이전트의 새 세션을, 채널 세션에서는 본문에 제목을 남기고 그 아래 이 에이전트의 스레드 세션을 brief 를 첫 메시지로 열고 곧바로 돌아온다. 자기 스레드는 사람이 말한 턴에서만 열 수 있고, 끝나지 않은 자기 스레드는 세션마다 ${OWN_THREAD_LIMIT}개까지다. member 를 주면 코디네이터가 그 채널의 에이전트 구성원에게 일을 넘긴다. 본문에 \`@구성원 제목\` 메시지를 남기고 그 아래 스레드에서 그 구성원의 세션을 연다. DM 에서 member 를 주려면 channel 에 이 에이전트가 코디네이터인 채널을 함께 적는다. 그 채널에 쓰기 전에 DM 을 연 사람에게 먼저 묻는다. 스레드가 끝나면 결과와 마지막 답이 이 세션에 알림으로 온다. 이미 있는 스레드에 말을 더하려면 thread_send 를 쓴다. 에이전트끼리 전하는 말은 사람의 메시지 하나 뒤에 ${RELAY_LIMIT}번까지이고 자기 스레드는 세지 않는다. 결과의 번호는 화면이 쓰는 값이라 사람에게 말하지 않고 제목으로 호출한다.`,
    input: Schema.Struct({
        title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)).annotate({ description: "스레드의 한 줄 제목. 채널에서는 본문에 남는다" }),
        brief: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(CHANNEL_MESSAGE_LIMIT)).annotate({ description: "위임장. 무엇을 왜 하는지, 끝난 모양, 참고할 파일을 적는다" }),
        member: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "일을 맡을 에이전트 구성원의 이름(channel_read 의 채널 목록과 본문에서 보이는 이름). 비우면 이 에이전트 자신의 스레드다" })),
        channel: Schema.optionalKey(channel),
    }),
    access: "opener",
    readOnly: false,
    widens: async (input, caller, config) =>
    {
        const seat = await seatOfCaller(caller, config);
        // DM 의 자기 스레드는 그 DM 에 서서 묻지 않는다. DM 에서 맡길 때만 적은 채널을 쓰는 경우다
        const key = seat?.seat === "dm" ? (input.member === undefined ? undefined : input.channel) : input.channel ?? seat?.channel;
        const info = key === undefined ? undefined : await coordinated(key, caller, config);

        return info === undefined || !await widensChannel(info, caller, config)
            ? undefined
            : { widening: { place: "channel", name: info.name, message: preview(`${input.member === undefined ? "" : `@${input.member} `}${input.title}\n${input.brief}`) }, refusal: WIDER_CHANNEL };
    },
    run: async (input, caller, config) =>
    {
        const seat = await seatOfCaller(caller, config);

        if (seat === undefined)
        {
            return fail("이 세션을 찾지 못했어요.");
        }

        const plan = threadOpenPlan({
            seat: seat.seat,
            member: input.member !== undefined,
            channel: input.channel !== undefined,
            byPerson: await byPerson(caller.sessionId, config),
            openOwn: input.member === undefined ? await openOwn(seat, caller, config) : 0,
        });

        if (plan.kind === "refused")
        {
            return fail(REFUSALS[plan.reason]);
        }

        if (seat.seat === "dm" && plan.kind === "own")
        {
            return openOwnInDm(input, caller, config);
        }

        const key = input.channel ?? seat.channel;
        const info = key === undefined ? undefined : await reach(key, caller, config);

        if (key === undefined)
        {
            return fail(NO_CHANNEL_GIVEN);
        }

        if (info === undefined)
        {
            return fail(NO_CHANNEL);
        }

        if (info.coordinator === undefined || info.coordinator.instanceId !== caller.instanceId)
        {
            return fail(notCoordinator(info.scope));
        }

        if (plan.kind === "own" && key !== seat.channel)
        {
            return fail("자기 스레드는 이 채널 세션의 채널에만 열 수 있어요. channel 을 비우고 다시 호출해 주세요.");
        }

        if (await widerThanAudience(info, caller, config))
        {
            return fail(WIDER_CHANNEL);
        }

        const name = input.member?.trim();
        const member = plan.kind === "own" ? info.coordinator : info.roster.find((each) => each.name === name || each.instanceId === name);

        if (member === undefined)
        {
            return fail(`그 구성원을 찾지 못했어요. 이 채널의 에이전트 구성원은 ${info.roster.map((each) => each.name).join(" · ") || "아직 없어요"}예요.`);
        }

        if (plan.kind === "delegate" && member.instanceId === caller.instanceId)
        {
            return fail("자기에게는 일을 넘길 수 없어요. 자기 스레드를 열려면 member 를 비워 주세요.");
        }

        // 자기 스레드는 사슬을 세지 않고 지금 턴의 사슬을 그대로 담는다(`openOwnInDm` 과 같다). 맡기기만 한 번을 센다
        const relay = plan.kind === "own" ? { ok: true as const, ...await turnChain(caller.sessionId, config) } : await relayOrStop(caller, config);

        if (!relay.ok)
        {
            return fail(relay.message);
        }

        const opened = await openThreadFor(info, info.coordinator, member, {
            title: input.title,
            brief: input.brief,
            relay: relayMark("thread.open", info.coordinator, caller, relay.chain),
            ...(relay.options === undefined ? {} : { options: relay.options }),
        }, config);

        if (opened === undefined || opened.replied.kind === "missing" || opened.replied.kind === "nobody")
        {
            return fail("스레드를 열지 못했어요. 구성원의 배포가 남아 있는지 확인해 주세요.");
        }

        if (opened.replied.kind === "invalid")
        {
            return fail("맡길 일의 설명이 비었거나 너무 길어요. 2만 자 안으로 적어 주세요.");
        }

        return plan.kind === "own"
            ? ok({ channel: info.key, messageId: opened.messageId, title: input.title.trim(), sessionId: opened.replied.sessionId })
            : ok({ channel: info.key, messageId: opened.messageId, member: member.name, sessionId: opened.replied.sessionId });
    },
});
