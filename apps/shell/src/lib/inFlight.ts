/**
 * 답을 기다리는 같은 요청을 하나로 나눈다. 같은 키로 다시 호출하면 새로 호출하지 않고 기다리는 답을 함께 받는다.
 * 답이 오면(실패해도) 비워 다음 부름은 새로 간다.
 *
 * ⚠ 사이드 패널이 다시 서거나(개발의 Strict Mode 포함) 연결을 다시 잡을 때 같은 창구를 거의 동시에 두 번 호출하는 일을 막는다.
 */
export const sharedInFlight = <A>(): ((key: string, task: () => Promise<A>) => Promise<A>) =>
{
    const waiting = new Map<string, Promise<A>>();

    return (key, task) =>
    {
        const existing = waiting.get(key);

        if (existing !== undefined)
        {
            return existing;
        }

        const started = task().finally(() => waiting.delete(key));

        waiting.set(key, started);

        return started;
    };
};
