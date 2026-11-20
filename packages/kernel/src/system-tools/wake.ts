import { Schema } from "effect";

import { planWake, SESSION_WAKE_LIMIT, WAKE_PROMPT_LIMIT, type SessionWake, type WakePlan } from "@os-playground/agents";

import { wakeClock } from "../wake-clock";
import { fail, ok } from "./channel";
import { defineTool, type SystemTool } from "./registry";
import { errorText } from "../failure";

/**
 * 이 세션을 이어가기로 실행하는 예약의 시스템 도구(2026-11-06, 사람의 결정). 클로드 코드의 `ScheduleWakeup` · `CronCreate` · `CronList` · `CronDelete`
 * 를 끈 자리다. 그 넷은 실행되는 클로드 코드 프로세스 안의 예약이라 턴이 끝나면 사라진다. 이 도구는 DB(`session_wake`)에 적고, 시계가 때가 되면 이
 * 세션에 그 말을 보낸다(`../session-wakes.ts`). 바깥 시계(Vercel Schedules)를 쓰면 예약마다 그 시계에도 건다(`../wake-clock.ts`).
 *
 * ⚠ **이 세션만 실행한다.** 고용한 에이전트의 일정(새 세션을 연다)과 다르다. 호출한 세션의 예약만 보고 거둔다.
 * ⚠ 한 번(`delay_minutes`, 1분 ~ 7일)이나 되풀이(`cron`, 다섯 칸 · 시간대) 가운데 하나다. 되풀이는 7일 뒤에 저절로 끝난다.
 * ⚠ 예약은 쓰는 도구라 세션의 권한 방식을 따른다. 보기만 묻지 않는다.
 */
const REASONS: Readonly<Record<Extract<WakePlan, { ok: false }>["reason"], string>> = {
    no_time: "delay_minutes 나 cron 가운데 하나를 주세요.",
    both: "delay_minutes 와 cron 은 함께 줄 수 없어요. 한 번이면 delay_minutes, 되풀이면 cron 하나만 주세요.",
    too_soon: "가장 짧게는 1분 뒤에 실행할 수 있어요.",
    too_late: "한 번 예약은 7일(10080분) 안이어야 해요.",
    bad_cron: "cron 은 다섯 칸(분 시 일 월 요일)이어야 해요. 예: \"0 9 * * 1-5\"",
    bad_timezone: "알 수 없는 시간대예요. IANA 이름(예: Asia/Seoul)을 주세요.",
    no_run: "그 cron 은 앞으로 7일 안에 실행되는 때가 없어요.",
};

const wakeLine = (wake: SessionWake): Readonly<Record<string, unknown>> => ({
    id: wake.id,
    prompt: wake.prompt,
    at: wake.at,
    ...(wake.schedule === undefined ? {} : { cron: wake.schedule.expression, timezone: wake.schedule.timezone, expiresAt: wake.expiresAt }),
    fired: wake.fired,
});

export const wakeSchedule = defineTool({
    name: "wake.schedule",
    description: "이 세션을 나중에 이어가기로 실행하도록 예약한다. 때가 되면 prompt 가 이 세션에 새 말로 들어온다. 한 번이면 delay_minutes(1 ~ 10080), 되풀이면 cron(다섯 칸, 분 시 일 월 요일)과 timezone(IANA, 기본 UTC) 가운데 하나를 준다. 되풀이는 7일 뒤에 저절로 끝난다. 새 세션을 여는 고용한 에이전트의 일정과 다르다. 예약의 번호와 첫 때를 돌려준다.",
    input: Schema.Struct({
        prompt: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(WAKE_PROMPT_LIMIT)),
        delay_minutes: Schema.optionalKey(Schema.Number),
        cron: Schema.optionalKey(Schema.String),
        timezone: Schema.optionalKey(Schema.String),
    }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const now = new Date();
        const plan = planWake({
            ...(input.delay_minutes === undefined ? {} : { delayMinutes: input.delay_minutes }),
            ...(input.cron === undefined ? {} : { cron: input.cron }),
            ...(input.timezone === undefined ? {} : { timezone: input.timezone }),
        }, now);

        if (!plan.ok)
        {
            return fail(REASONS[plan.reason]);
        }

        const pending = await config.store.listSessionWakes(config.tenantId, { sessionId: caller.sessionId, status: "pending" });

        if (pending.length >= SESSION_WAKE_LIMIT)
        {
            return fail(`이 세션에는 기다리는 예약을 ${SESSION_WAKE_LIMIT}개까지 둘 수 있어요. wake_list 로 보고 wake_cancel 로 거둔 뒤 다시 예약해 주세요.`);
        }

        const wake = await config.store.scheduleSessionWake(config.tenantId, {
            id: crypto.randomUUID(),
            sessionId: caller.sessionId,
            instanceId: caller.instanceId,
            prompt: input.prompt,
            at: plan.at,
            ...(plan.schedule === undefined ? {} : { schedule: plan.schedule }),
            ...(plan.expiresAt === undefined ? {} : { expiresAt: plan.expiresAt }),
            createdAt: now.toISOString(),
        });

        if (wake === undefined)
        {
            return fail("이 세션을 DB 에서 찾지 못해 예약하지 못했어요.");
        }

        // ⚠ 바깥 시계에 걸지 못해도 예약은 남긴다. 시계 한 번의 안전망이 늦게라도 실행한다(`../wake-clock.ts`)
        await wakeClock().arm(wake).catch((error: unknown) => console.error(`[kernel] 예약을 바깥 시계에 걸지 못했어요(${wake.id})`, errorText(error)));

        return ok({ wake: wakeLine(wake) });
    },
});

export const wakeList = defineTool({
    name: "wake.list",
    description: "이 세션의 기다리는 예약을 때의 차례로 돌려준다. 예약마다 번호 · 말 · 다음 때 · 되풀이면 cron 과 끝나는 때 · 지금까지 실행한 수가 있다. all 이 참이면 끝난 예약(fired · cancelled · expired)도 상태와 함께 준다.",
    input: Schema.Struct({ all: Schema.optionalKey(Schema.Boolean) }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const wakes = await config.store.listSessionWakes(config.tenantId, { sessionId: caller.sessionId, ...(input.all === true ? {} : { status: "pending" as const }) });

        return ok({ wakes: wakes.map((wake) => (input.all === true ? { ...wakeLine(wake), status: wake.status } : wakeLine(wake))) });
    },
});

export const wakeCancel = defineTool({
    name: "wake.cancel",
    description: "이 세션의 기다리는 예약 하나를 거둔다. 번호는 wake_list 로 본다.",
    input: Schema.Struct({ id: Schema.String }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const cancelled = await config.store.cancelSessionWake(config.tenantId, caller.sessionId, input.id, new Date().toISOString());

        if (cancelled === undefined)
        {
            return fail("이 세션의 기다리는 예약 가운데 그 번호가 없어요. wake_list 로 번호를 확인해 주세요.");
        }

        // ⚠ 바깥 시계에서 거두지 못해도 DB 가 거둔 예약이라 깨어나도 보내지 않는다
        await wakeClock().disarm(cancelled).catch((error: unknown) => console.error(`[kernel] 예약을 바깥 시계에서 거두지 못했어요(${cancelled.id})`, errorText(error)));

        return ok({ cancelled: cancelled.id });
    },
});

export const WAKE_TOOLS: ReadonlyArray<SystemTool> = [wakeSchedule, wakeList, wakeCancel];
