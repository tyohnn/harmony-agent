import { CHANNEL_MESSAGE_LIMIT, channelOfKey, OWN_THREAD_LIMIT, ownOpenSessions, threadOpenPlan } from "@os-playground/agents";
import { Schema } from "effect";

import type { KernelConfig } from "../config";
import { startWorkSession } from "../work-sessions";
import { channel, fail, NO_CHANNEL, notCoordinator, ok, reach, WIDER_CHANNEL, widerThanAudience } from "./channel";
import { defineTool, type ToolCaller } from "./registry";
import { relayMark, turnOptions, turnPerson } from "./relay-chain";

/**
 * 스레드를 여는 시스템 도구 `thread.open`(`docs/decisions/2026-11-11-스레드를-여는-도구는-thread-open-하나이고-맡을-이를-비우면-자기-스레드다.md`).
 * 채널을 찾고 쓰기를 재는 판정은 채널 도구(`./channel.ts`)의 것을 함께 쓴다.
 *
 * ⚠ **2026-12-09 부터 뿌리 메시지 없이 연다**(`startWorkSession`). 채널 본문에는 아무것도 남지 않고, 맡을 이의 세션이 제목 · 위임장(첫 메시지)과 함께
 *    프로젝트에 바로 선다. 결과의 `thread` 는 연 세션의 번호이고 `thread_send` 가 그 번호를 받는다.
 *
 * - `thread.open`: 스레드를 여는 도구는 이것 하나다(2026-11-11). 코디네이터의 채널 세션에만 준다(`access: "opener"`). DM 에서 여는 길은 DM 과 함께 걷었다(2026-11-17).
 *   맡을 이(`member`)를 비우면 호출한 에이전트 자신의 스레드이고(본문에 제목을 남기고 그 아래 코디네이터의 스레드 세션),
 *   채우면 그 채널의 구성원 에이전트에게 맡긴다. 판정은 도메인의 `threadOpenPlan` 이다. 맡길 때 어느 채널을 맡았는지는 호출할 때마다 그 채널의 코디네이터인지로 다시 판정한다.
 * - 자기 스레드는 사람이 말한 턴에서만 연다. 스레드 끝 알림 · 시계가 실행한 턴에서 열면 스레드 끝 → 실행하기 → 새 스레드의 고리가 사람 없이 실행된다.
 * - 사람이 말한 턴에서 연 스레드(맡기기와 자기 스레드 모두)는 위임장의 꼬리표에 그 사람(`onBehalfOf`)을 싣는다(2026-11-19, 사람의 결정). 사람이
 *   하모니에게 부탁해서 생긴 일이라 그 스레드의 첫 턴은 사람이 있는 턴이고(도메인의 `unattendedTurn`) 「늘 묻기」는 그 사람에게 묻는다.
 *   사람이 없는 턴(트리거 · 전한 말 · 스레드 끝 알림 · 재실행)에서 맡긴 스레드는 싣지 않아 사람이 없는 턴 그대로다.
 * - 위임장을 세던 사슬(`RELAY_LIMIT`)은 걷었다(2026-11-23). 자기 스레드의 고리는 「사람이 말한 턴에서만 연다」가 막고, 맡긴 스레드의 끝은 한 방향의 보고라
 *   코디네이터의 답이 그 스레드를 다시 실행하지 않는다.
 */

/** 호출한 세션의 자리. 채널 세션이면 그 채널이다. 없는 세션이면 `undefined` 다 */
const seatOfCaller = async (caller: ToolCaller, config: KernelConfig): Promise<{ readonly channel?: string } | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, caller.sessionId);

    return record === undefined ? undefined : { ...(record.header.channel === undefined ? {} : { channel: record.header.channel.key }) };
};

const NOT_HUMAN_TURN = "사람이 말한 턴에서만 자기 스레드를 열 수 있어요. 결과는 이 세션의 답으로 남겨 주세요.";
const LIMITED = `지금 열어 둔 스레드가 ${OWN_THREAD_LIMIT}개예요. 스레드 하나가 끝나면 새로 열 수 있어요. 급한 일은 이 세션에서 바로 해 주세요.`;
const REFUSALS = { woken: NOT_HUMAN_TURN, limit: LIMITED } as const;
const NO_CHANNEL_GIVEN = "스레드를 열 채널을 channel 에 적어 주세요.";

/**
 * 그 프로젝트에서 이 에이전트가 연 자기 세션 가운데 끝나지 않은 것의 수(INV-AGENT-03). 상한과 견주는 일은 도메인의 `threadOpenPlan` 이 한다
 * (2026-11-11, 보안 리뷰: 주입받은 턴이 자기 세션을 끝없이 열어 토큰을 쓰지 못하게).
 */
const openOwn = async (seat: { readonly channel?: string }, caller: ToolCaller, config: KernelConfig): Promise<number> =>
{
    const scope = seat.channel === undefined ? undefined : channelOfKey(seat.channel);
    const sessions = scope === undefined ? [] : await config.store.listSessions(config.tenantId, { projectId: scope.projectId, instanceId: caller.instanceId });

    return ownOpenSessions(sessions.map((session) => ({ ...(session.instanceId === undefined ? {} : { instanceId: session.instanceId }), channelSession: session.header.channel !== undefined, closed: session.closure !== undefined })), caller.instanceId);
};

export const threadOpen = defineTool({
    name: "thread.open",
    description: `스레드를 연다. 파일과 도구를 오래 쓰는 일을 세션과 따로 실행할 때 쓰고, 짧은 질문에는 쓰지 않고 이 세션에서 바로 답한다. member 를 비우면 이 에이전트 자신의 스레드다. 프로젝트에 title 을 제목으로 이 에이전트의 스레드를 brief 를 첫 메시지로 열고 곧바로 돌아온다. 자기 스레드는 사람이 말한 턴에서만 열 수 있고, 끝나지 않은 자기 스레드는 세션마다 ${OWN_THREAD_LIMIT}개까지다. member 를 주면 코디네이터가 그 채널의 에이전트 구성원에게 일을 넘긴다. 프로젝트에 그 구성원의 스레드를 연다. 스레드가 끝나면 결과와 마지막 답이 이 세션에 알림으로 온다. 이미 있는 스레드에 말을 더하려면 thread_send 를 쓴다. 결과의 번호는 화면이 쓰는 값이라 사람에게 말하지 않고 제목으로 호출한다.`,
    input: Schema.Struct({
        title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)).annotate({ description: "스레드의 한 줄 제목. 프로젝트의 스레드 목록에 선다" }),
        brief: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(CHANNEL_MESSAGE_LIMIT)).annotate({ description: "위임장. 무엇을 왜 하는지, 끝난 모양, 참고할 파일을 적는다" }),
        member: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "일을 맡을 에이전트 구성원의 이름(project_read 의 목록과 대화에서 보이는 이름). 비우면 이 에이전트 자신의 스레드다" })),
        channel: Schema.optionalKey(channel),
    }),
    access: "opener",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const seat = await seatOfCaller(caller, config);

        if (seat === undefined)
        {
            return fail("이 세션을 찾지 못했어요.");
        }

        const person = await turnPerson(caller.sessionId, config);
        const plan = threadOpenPlan({
            member: input.member !== undefined,
            byPerson: person !== undefined,
            openOwn: input.member === undefined ? await openOwn(seat, caller, config) : 0,
        });

        if (plan.kind === "refused")
        {
            return fail(REFUSALS[plan.reason]);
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

        const options = await turnOptions(caller.sessionId, config);

        const relay = { ...relayMark("thread.open", info.coordinator, caller), ...(person === undefined ? {} : { onBehalfOf: person }) };
        // 사람이 부탁한 턴에서 연 스레드면 그 사람을 꼬리표에 싣는다(2026-11-19). 맡은 스레드의 첫 턴이 그 사람이 있는 턴이 되고 승인도 그 사람이 한다
        const opened = await startWorkSession(info.scope.projectId, member.instanceId, { text: input.brief, relay, ...(options === undefined ? {} : { options }) }, { title: input.title }, config);

        if (opened === undefined)
        {
            return fail("스레드를 열지 못했어요. 구성원인 고용한 에이전트가 남아 있는지 확인해 주세요.");
        }

        return plan.kind === "own"
            ? ok({ channel: info.key, thread: opened.sessionId, title: input.title.trim() })
            : ok({ channel: info.key, thread: opened.sessionId, member: member.name });
    },
});
