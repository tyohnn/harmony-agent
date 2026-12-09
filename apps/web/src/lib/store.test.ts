import { describe, expect, it } from "vitest";

import { authLabel, issueText } from "./store";

describe("스토어의 글", () =>
{
    it("연결 방식은 「로그인」 · 「연결 없이 써요」 둘이다", () =>
    {
        expect(authLabel([])).toBe("연결 없이 써요");
        expect(authLabel(["oauth"])).toBe("로그인");
    });

    it("스캔이 든 것을 도구 이름과 함께 해요체로 적는다", () =>
    {
        expect(issueText({ kind: "missing-title", tool: "add_card" })).toBe("add_card에 제목이 없어요.");
        expect(issueText({ kind: "missing-hint", tool: "add_card", hint: "openWorldHint" })).toBe("add_card에 openWorldHint 주석이 없어요.");
        expect(issueText({ kind: "unreachable" })).toBe("연결 주소에 연결할 수 없어요.");
    });
});
