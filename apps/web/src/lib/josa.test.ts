import { describe, expect, it } from "vitest";

import { hasFinal } from "./josa";

describe("받침", () =>
{
    it("받침은 한글은 글자로, 숫자는 읽는 소리로, 로마자는 l · m · n 으로 가린다", () =>
    {
        expect([hasFinal("기획자"), hasFinal("발행 담당"), hasFinal("GEO 검수자"), hasFinal("에이전트 3"), hasFinal("에이전트 2"), hasFinal("Sam"), hasFinal("Bob")]).toEqual([false, true, false, true, false, true, false]);
    });
});
