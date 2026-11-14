/** 키마다 일을 하나씩 차례로 실행한다. 앞선 일이 실패해도 다음 일은 실행되고, 다른 키는 기다리지 않는다 */
export const queued = (): (<T>(key: string, task: () => Promise<T>) => Promise<T>) =>
{
    const tails = new Map<string, Promise<void>>();

    return async <T>(key: string, task: () => Promise<T>): Promise<T> =>
    {
        const current = (tails.get(key) ?? Promise.resolve()).then(task);
        const tail = current.then(() => undefined, () => undefined);

        tails.set(key, tail);

        try
        {
            return await current;
        }
        finally
        {
            if (tails.get(key) === tail)
            {
                tails.delete(key);
            }
        }
    };
};
