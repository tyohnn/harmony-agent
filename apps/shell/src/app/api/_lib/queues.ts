import { Schema } from "effect";

/** 시계의 창구가 조직마다 한 건씩 내는 큐 토픽(`KERNEL_DISPATCH=queue`). 소비 함수는 `api/queues/clock-tick` */
export const CLOCK_TICK_TOPIC = "clock-tick";

/** `clock-tick` 큐 메시지의 실린 값 */
export const ClockTickPayload = Schema.Struct({ tenantId: Schema.String });
