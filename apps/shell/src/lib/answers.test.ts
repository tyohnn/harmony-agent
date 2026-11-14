import { describe, expect, it } from "vitest";

import { lockAnswer, settleAnswer } from "./answers";

describe("승인 카드의 잠금", () =>
{
    it("답을 넘기기 시작하면 그 질문을 잠그고, 잠긴 질문은 다시 넘기지 않는다", () =>
    {
        const locked = lockAnswer(new Set(), "req-1");

        expect(locked).toEqual(new Set(["req-1"]));
        expect(lockAnswer(locked ?? new Set(), "req-1")).toBeUndefined();
    });

    it("답을 넘겼으면 응답이 와도 잠금을 풀지 않는다. 카드는 이벤트가 와야 거두어진다", () =>
    {
        const locked = new Set(["req-1"]);

        expect(settleAnswer(locked, "req-1", true)).toEqual(new Set(["req-1"]));
    });

    it("답을 넘기지 못하면 그 질문만 풀어 다시 누를 수 있게 한다", () =>
    {
        const locked = new Set(["req-1", "req-2"]);

        expect(settleAnswer(locked, "req-2", false)).toEqual(new Set(["req-1"]));
        expect(locked).toEqual(new Set(["req-1", "req-2"]));
    });

    it("다른 질문은 잠그지 않는다", () =>
    {
        expect(lockAnswer(new Set(["req-1"]), "req-2")).toEqual(new Set(["req-1", "req-2"]));
    });
});
