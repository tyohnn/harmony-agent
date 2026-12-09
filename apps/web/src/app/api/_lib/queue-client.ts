import { QueueClient } from "@vercel/queue";

/**
 * 창의 큐 클라이언트. 패키지의 기본 클라이언트는 지역을 `VERCEL_REGION` 에서만 읽는데, 빌드는 소비 함수의 모듈을 읽으며 클라이언트를 만들고 그때는
 * 이 변수가 없어 경고를 낸다. 같은 기본값(`iad1`)을 여기서 넘긴다. 배포한 서버의 함수에서는 Vercel 이 넣은 지역을 그대로 쓴다.
 * 큐 메시지의 모양(`queues.ts`)과 나눠 두어, 모양만 읽는 쪽은 클라이언트를 만들지 않는다.
 */
export const queue = new QueueClient({ region: process.env.VERCEL_REGION ?? "iad1" });
