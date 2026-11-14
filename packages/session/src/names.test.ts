import { describe, expect, it } from "vitest";

import { objectOf, personName, subjectOf } from "./names";

describe("화면의 글이 이름을 호출하는 법", () =>
{
    it("사람은 「{이름} 님」으로 호출하고, 이름 앞뒤의 빈칸은 걷는다", () =>
    {
        expect(personName("주환")).toBe("주환 님");
        expect(personName(" 나 ")).toBe("나 님");
    });

    it("주격 조사는 이름의 받침을 따른다. 받침이 있으면 「이」, 없거나 한글이 아니면 「가」이고, 사람의 「님」에는 「이」가 붙는다", () =>
    {
        expect(subjectOf("카피")).toBe("카피가");
        expect(subjectOf("팀장")).toBe("팀장이");
        expect(subjectOf("Claude")).toBe("Claude가");
        expect(subjectOf(personName("나"))).toBe("나 님이");
    });

    it("목적격 조사는 이름의 받침을 따른다. 받침이 있으면 「을」, 없거나 한글이 아니면 「를」이다", () =>
    {
        expect(objectOf("리서처")).toBe("리서처를");
        expect(objectOf("카피 봇")).toBe("카피 봇을");
        expect(objectOf("Claude")).toBe("Claude를");
    });
});
