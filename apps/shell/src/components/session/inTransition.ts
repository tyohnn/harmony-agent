import { startTransition } from "react";

/**
 * Server Action 을 transition 안에서 호출하고 답을 돌려준다(`.claude/rules/data-fetching.md`). 입력칸의 `onSubmit` 처럼 약속을 기다리는 자리가 쓴다.
 *
 * ⚠ 던지면 호출한 쪽으로 다시 던진다.
 */
export const inTransition = <A,>(run: () => Promise<A>): Promise<A> =>
    new Promise((resolve, reject) =>
    {
        startTransition(async () =>
        {
            try
            {
                resolve(await run());
            }
            catch (error)
            {
                reject(error);
            }
        });
    });
