import { QueueClient } from "@vercel/queue";
import { Schema } from "effect";

/**
 * 창의 큐 클라이언트. 패키지의 기본 클라이언트는 지역을 `VERCEL_REGION` 에서만 읽는데, 빌드는 소비 함수의 모듈을 읽으며 클라이언트를 만들고 그때는
 * 이 변수가 없어 경고를 낸다. 같은 기본값(`iad1`)을 여기서 넘긴다. 배포의 함수에서는 Vercel 이 넣은 지역을 그대로 쓴다.
 */
export const queue = new QueueClient({ region: process.env.VERCEL_REGION ?? "iad1" });

/** 시계의 창구가 조직마다 한 건씩 내는 큐 토픽(`KERNEL_DISPATCH=queue`). 소비 함수는 `api/queues/clock-tick` */
export const CLOCK_TICK_TOPIC = "clock-tick";

/** `clock-tick` 큐 메시지의 실린 값 */
export const ClockTickPayload = Schema.Struct({ tenantId: Schema.String });
