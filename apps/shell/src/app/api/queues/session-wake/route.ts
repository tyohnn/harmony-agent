import { Option, Schema } from "effect";

import { fireScheduledWake, kernelEnv } from "@os-playground/kernel";

import { queue } from "../../_lib/queue-client";

/**
 * 세션의 다시 깨우기를 받는 큐 소비 함수(2026-11-06). 커널이 예약마다 Vercel Schedules 의 동적 예약을 걸면(`KERNEL_WAKE_CLOCK=vercel`, 커널의
 * `wake-clock.ts`), 때가 되었을 때 Vercel 이 큐 토픽 `session-wake` 에 내고 큐가 이 함수를 부른다(`vercel.json` 의 `queue/v2beta` 트리거). cron 이
 * 훑지 않는다.
 *
 * ⚠ 실어 온 값(조직 · 예약 번호)만 믿지 않는다. 커널이 장부의 그 예약이 기다리는 중이고 때가 왔을 때만 보내고, 이미 보낸 것은 건너뛴다. 큐가 같은
 *    실행을 두 번 보내도 한 번만 보낸다.
 * ⚠ 던지면 큐가 다시 보낸다. 모양이 틀린 값은 다시 보내도 같으므로 던지지 않고 버린다.
 */
const Message = Schema.Struct({
    executionId: Schema.String,
    scheduledAt: Schema.String,
    payload: Schema.Struct({ tenantId: Schema.String, wakeId: Schema.String }),
});

/**
 * 예약한 말로 열린 차례가 끝날 때까지 이 함수가 살아 있어야 한다(`fireScheduledWake` 가 기다린다). 한도는 이 값이다.
 * `KERNEL_DURABLE=workflow` 이면 실물 차례는 워크플로로 넘어가 기다리지 않는다. 한도는 워크플로가 기본이 될 때 내린다.
 */
export const maxDuration = 800;

export const POST = queue.handleCallback(async (message: unknown) =>
{
    const decoded = Schema.decodeUnknownOption(Message)(message);

    if (Option.isNone(decoded))
    {
        console.error("[queue] 세션의 다시 깨우기 값의 모양이 맞지 않아 버려요");

        return;
    }

    await fireScheduledWake(decoded.value.payload, kernelEnv());
});
