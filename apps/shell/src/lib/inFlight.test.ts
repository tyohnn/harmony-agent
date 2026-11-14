import { describe, expect, it } from "vitest";

import { sharedInFlight } from "./inFlight";

/** 호출할 때마다 수를 세고, 시험이 답을 놓아 줄 때까지 기다리는 일 */
const pending = () =>
{
    const calls: Array<(value: string) => void> = [];

    return {
        calls,
        task: (): Promise<string> => new Promise<string>((resolve) =>
        {
            calls.push(resolve);
        }),
    };
};

describe("같은 요청 나누기", () =>
{
    it("같은 키로 답을 기다리는 동안 다시 호출하면 새로 호출하지 않고 같은 답을 나눈다", async () =>
    {
        const shared = sharedInFlight<string>();
        const work = pending();
        const first = shared("s1", work.task);
        const second = shared("s1", work.task);

        expect(work.calls).toHaveLength(1);
        work.calls[0]?.("답");
        expect(await Promise.all([first, second])).toEqual(["답", "답"]);
    });

    it("답이 온 뒤에 호출하면 새로 호출한다", async () =>
    {
        const shared = sharedInFlight<string>();
        const work = pending();
        const first = shared("s1", work.task);

        work.calls[0]?.("하나");
        await first;

        const second = shared("s1", work.task);

        work.calls[1]?.("둘");
        expect(await second).toBe("둘");
        expect(work.calls).toHaveLength(2);
    });

    it("실패한 요청도 끝나면 비워 다음에 새로 호출한다", async () =>
    {
        const shared = sharedInFlight<string>();
        let count = 0;

        await expect(shared("s1", async () =>
        {
            count += 1;
            throw new Error("끊김");
        })).rejects.toThrow("끊김");
        expect(await shared("s1", async () =>
        {
            count += 1;

            return "다시";
        })).toBe("다시");
        expect(count).toBe(2);
    });

    it("다른 키는 따로 호출한다", () =>
    {
        const shared = sharedInFlight<string>();
        const work = pending();

        void shared("s1", work.task);
        void shared("s2", work.task);

        expect(work.calls).toHaveLength(2);
    });
});
