import type { Store } from "@os-playground/agents";

/** DB 를 오가는 수를 센다. 메서드 하나를 부르는 것이 Postgres 에서 한 번 이상 오가는 것이다 */
export const countingStore = (store: Store): { readonly store: Store; readonly calls: () => number } =>
{
    let calls = 0;
    const counted = new Proxy(store, {
        get: (target, key, receiver) =>
        {
            const value: unknown = Reflect.get(target, key, receiver);

            if (typeof value !== "function")
            {
                return value;
            }

            return (...args: ReadonlyArray<unknown>): unknown =>
            {
                calls += 1;

                return Reflect.apply(value, target, args);
            };
        },
    });

    return { store: counted, calls: () => calls };
};
