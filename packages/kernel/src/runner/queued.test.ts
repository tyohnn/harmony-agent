import { describe, expect, it } from "vitest";

import { queued } from "./queued";

describe("열쇠마다 줄 세우기", () =>
{
    it("같은 열쇠의 일은 앞선 일이 끝난 뒤에 시작하고, 앞선 일이 실패해도 다음 일은 돈다", async () =>
    {
        const inTurn = queued();
        const order: Array<string> = [];
        const first = inTurn("a", async () =>
        {
            order.push("1 시작");
            await Promise.resolve();
            order.push("1 끝");
            throw new Error("실패");
        });
        const second = inTurn("a", async () =>
        {
            order.push("2 시작");

            return 2;
        });

        await expect(first).rejects.toThrow("실패");
        expect(await second).toBe(2);
        expect(order).toEqual(["1 시작", "1 끝", "2 시작"]);
    });

    it("다른 열쇠의 일은 기다리지 않는다", async () =>
    {
        const inTurn = queued();
        const order: Array<string> = [];
        let release = (): void => undefined;
        const blocked = inTurn("a", () => new Promise<void>((resolve) =>
        {
            release = resolve;
        }));

        await inTurn("b", async () =>
        {
            order.push("b");
        });
        expect(order).toEqual(["b"]);
        release();
        await blocked;
    });
});
