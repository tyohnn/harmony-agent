import { describe, expect, it } from "vitest";

import { alwaysAllowNote, ruleLabel } from "./permissionRules";

describe("「항상 허용」의 규칙 글", () =>
{
    it("셸 규칙은 명령 그대로, 글이 있는 다른 도구는 도구 이름과 글, 글이 없으면 도구 이름만 선다", () =>
    {
        expect(ruleLabel({ toolName: "Bash", ruleContent: "node src/index.js" })).toBe("node src/index.js");
        expect(ruleLabel({ toolName: "WebFetch", ruleContent: "domain:example.com" })).toBe("WebFetch domain:example.com");
        expect(ruleLabel({ toolName: "mcp__todo__add_card" })).toBe("mcp__todo__add_card");
    });

    it("승인 카드는 받을 규칙이 하나면 그 규칙을, 여럿이면 수와 함께 규칙마다 한 줄을 세운다", () =>
    {
        expect(alwaysAllowNote([{ toolName: "Bash", ruleContent: "npm test" }])).toEqual({ text: "항상 허용하면 다음부터 이건 묻지 않아요.", items: ["npm test"] });
        expect(alwaysAllowNote([{ toolName: "Read", ruleContent: "//tmp/out/**" }, { toolName: "Read", ruleContent: "//var/log/**" }])).toEqual({
            text: "항상 허용하면 다음부터 이 2가지는 묻지 않아요.",
            items: ["Read //tmp/out/**", "Read //var/log/**"],
        });
    });

    it("받을 규칙이 없거나 규칙을 싣지 않은 옛 물음이면 안내가 서지 않는다", () =>
    {
        expect(alwaysAllowNote([])).toBeUndefined();
        expect(alwaysAllowNote(undefined)).toBeUndefined();
    });
});
