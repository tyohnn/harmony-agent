import { describe, expect, it } from "vitest";

import { chainOf, nextRelay, RELAY_LIMIT, turnRef } from "./channel-relay";

/**
 * 에이전트끼리 전하는 말의 사슬(10c-4). 사람이 끼지 않은 채 에이전트끼리 전하는 차례는 사람의 말 하나 뒤에 세 번까지다. 전한 말에는
 * 처음 차례의 번호(`origin`)와 몇 번째로 전한 말인지(`hops`)가 실리고, 그 말로 시작한 차례가 다시 전하면 하나를 더한다.
 */
describe("에이전트끼리 전하는 말의 사슬", () =>
{
    it("차례의 번호는 그 세션과 그 세션에서 몇 번째 말로 시작한 차례인지로 짓는다", () =>
    {
        expect(turnRef("s1", 0)).toBe("s1#0");
        expect(turnRef("s1", 3)).toBe("s1#3");
    });

    it("전한 말로 시작하지 않은 차례(사람의 말 · 시계 · 웹훅)는 그 차례에서 새 사슬을 세우고 아직 한 번도 전하지 않았다", () =>
    {
        expect(chainOf(undefined, "s1#2")).toEqual({ origin: "s1#2", hops: 0 });
        expect(chainOf({}, "s1#2")).toEqual({ origin: "s1#2", hops: 0 });
    });

    it("전한 말로 시작한 차례는 그 꼬리표의 처음 차례와 횟수를 잇는다", () =>
    {
        expect(chainOf({ relay: { origin: "s0#1", hops: 2 } }, "s1#0")).toEqual({ origin: "s0#1", hops: 2 });
    });

    it("사람의 말 하나 뒤에 에이전트끼리는 세 번까지 전하고, 네 번째는 거절하며 지금 횟수와 상한을 알린다", () =>
    {
        const first = nextRelay(chainOf(undefined, "s1#0"));
        const second = first.kind === "ok" ? nextRelay(first.chain) : first;
        const third = second.kind === "ok" ? nextRelay(second.chain) : second;
        const fourth = third.kind === "ok" ? nextRelay(third.chain) : third;

        expect(RELAY_LIMIT).toBe(3);
        expect([first, second, third]).toEqual([
            { kind: "ok", chain: { origin: "s1#0", hops: 1 }, left: 2 },
            { kind: "ok", chain: { origin: "s1#0", hops: 2 }, left: 1 },
            { kind: "ok", chain: { origin: "s1#0", hops: 3 }, left: 0 },
        ]);
        expect(fourth).toEqual({ kind: "too_many", origin: "s1#0", hops: 3, limit: 3 });
    });

    it("한 차례에서 여럿에게 보내도 같은 깊이로 센다. 보낸 수가 아니라 사람의 말에서 몇 번 건너왔는지를 센다", () =>
    {
        const turn = chainOf({ relay: { origin: "s0#0", hops: 1 } }, "s1#0");

        expect([nextRelay(turn), nextRelay(turn)]).toEqual([
            { kind: "ok", chain: { origin: "s0#0", hops: 2 }, left: 1 },
            { kind: "ok", chain: { origin: "s0#0", hops: 2 }, left: 1 },
        ]);
    });
});
