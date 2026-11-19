import { connection } from "next/server";

import { kernelEnv, tickClock } from "@os-playground/kernel";

import { queue } from "../../_lib/queue-client";
import { CLOCK_TICK_TOPIC } from "../../_lib/queues";
import { cronAuthorized } from "../../_lib/cron";

/**
 * 배포한 서버의 시계. Vercel Cron 이 매분 `GET` 으로 호출하고(`vercel.json` 의 `crons`), 커널의 시계 한 번(`tickClock`: 배포된 에이전트의 일정)을 돌려
 * 실행한 수를 준다. 채널은 시계로 실행하지 않는다(10c-5).
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 200 | 시계를 실행했다. `{ deployments, woke }` 는 이번 부름이 잡은 실행의 수이고, `rescanned` 는 하루 한 번 다시 스캔해 보일 도구를 고친 스토어의 목록 수다(7c-4), `sessions` 는 예약한 말을 보낸 세션의 수다(2026-11-06) |
 * | 401 | `Authorization: Bearer <CRON_SECRET>` 이 아니거나, 서버에 `CRON_SECRET` 이 없다 |
 *
 * ⚠ **`KERNEL_DISPATCH=queue` 이면 이 함수는 나누기만 한다.** 조직마다 큐 `clock-tick` 에 한 건을 내고 곧바로 끝나며, 처리는 큐 소비 함수
 *    (`/api/queues/clock-tick`)가 턴이 끝날 때까지 기다리며 한다. 이때 답의 `queued` 가 낸 조직의 수이고 `deployments` · `sessions` 는 0 이다.
 * ⚠ **로컬의 30초 시계(`instrumentation.ts`)와 함께 실행돼도 세션은 하나다.** DB 가 같은 예약 시각 · 같은 이벤트 번호의 실행을 한 번만
 *    잡는다. Vercel Cron 이 같은 분을 두 번 보내도 같다.
 * ⚠ Vercel 은 실패한 부름을 다시 보내지 않고 리다이렉트도 따르지 않는다. 늦거나 빠진 분은 다음 분의 시계가 유예(90초) 안에서 잡는다.
 */
export async function GET(request: Request): Promise<Response>
{
    await connection();

    if (!cronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET))
    {
        return Response.json({ error: "시계를 호출할 비밀이 맞지 않아요." }, { status: 401 });
    }

    const dispatch = process.env.KERNEL_DISPATCH === "queue" ? async (tenantId: string): Promise<void> =>
    {
        await queue.send(CLOCK_TICK_TOPIC, { tenantId });
    } : undefined;

    return Response.json(await tickClock(kernelEnv(), new Date(), dispatch));
}
