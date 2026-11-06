import { live } from "./registry";

/**
 * 도는 차례와 대기열이 모두 끝날 때까지 기다린다. 이미 쉬고 있거나 이 프로세스에 없는 세션이면 곧바로 돌아온다.
 *
 * `sendMessage` 는 차례를 띄워 두고 돌아오므로, 서버리스 함수(큐 소비 라우트)는 이것을 기다려야 차례가 끝나기 전에 함수가 멈추지 않는다.
 */
export const whenIdle = async (id: string): Promise<void> =>
{
    const session = live().get(id);

    if (session === undefined || (session.turn === undefined && session.queue.length === 0))
    {
        return;
    }

    await new Promise<void>((resolve) => session.idleWaiters.push(resolve));
};
