import { live } from "./registry";

/**
 * 실행되는 턴과 대기열이 모두 끝날 때까지 기다린다. 이미 쉬고 있거나 이 프로세스에 없는 세션이면 곧바로 돌아온다.
 *
 * `sendMessage` 는 턴을 실행해 두고 돌아오므로, 서버리스 함수(큐 소비 라우트)는 이것을 기다려야 턴이 끝나기 전에 함수가 멈추지 않는다.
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
