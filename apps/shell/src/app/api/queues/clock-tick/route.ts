import { Option, Schema } from "effect";

import { kernelEnv, runTenantClock } from "@os-playground/kernel";

import { queue } from "../../_lib/queue-client";
import { ClockTickPayload } from "../../_lib/queues";

/**
 * 조직 하나의 시계 한 번을 받는 큐 소비 함수(2026-11-06). 시계의 창구(`/api/cron/tick`)가 조직마다 큐 `clock-tick` 에 한 건을 내면
 * (`KERNEL_DISPATCH=queue`) 큐가 이 함수를 호출한다(`vercel.json` 의 `queue/v2beta` 트리거).
 *
 * `runTenantClock` 이 배포된 에이전트의 일정과 세션의 재실행를 처리하고 띄운 턴이 끝날 때까지 기다린다. 이 함수의 `maxDuration` 이 턴의 한도다.
 * `KERNEL_DURABLE=workflow` 이면 실물 턴은 워크플로로 넘어가 기다리지 않는다. 한도는 워크플로가 기본이 될 때 내린다.
 *
 * ⚠ 같은 조직이 두 번 와도 세션은 하나다. DB 가 같은 때 · 같은 이벤트를 한 번만 잡는다.
 * ⚠ 모양이 틀린 값은 다시 보내도 같으므로 던지지 않고 버린다. 던지면 큐가 다시 보낸다.
 */
export const maxDuration = 800;

export const POST = queue.handleCallback(async (message: unknown) =>
{
    const decoded = Schema.decodeUnknownOption(ClockTickPayload)(message);

    if (Option.isNone(decoded))
    {
        console.error("[queue] 시계의 값 형식이 맞지 않아 버려요");

        return;
    }

    await runTenantClock(decoded.value.tenantId, kernelEnv());
});
