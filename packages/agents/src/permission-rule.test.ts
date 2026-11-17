import { describe, expect, it } from "vitest";

import { allowRulesOf, RULE_LIMITS, ruleText } from "./permission-rule";

/**
 * 「항상 허용」의 규칙(`docs/decisions/2026-11-11-턴은-작업-폴더의-설정을-읽지-않고-항상-허용은-DB에-자리와-사람마다-둔다.md`).
 * 실행기가 보낸 SDK 의 제안에서 DB 에 적을 규칙을 선택하고, 다음 턴의 설정에 담을 텍스트로 옮긴다.
 */
const allow = (...rules: ReadonlyArray<unknown>): unknown => ({ type: "addRules", behavior: "allow", destination: "localSettings", rules });

describe("「항상 허용」의 규칙", () =>
{
    it("SDK 의 제안 가운데 규칙을 더하는 허용만 선택한다. 거부 · 묻기의 규칙, 권한 방식 바꾸기, 폴더 더하기는 받지 않는다", () =>
    {
        const suggestions = [
            allow({ toolName: "Bash", ruleContent: "node src/index.js" }),
            { type: "addRules", behavior: "deny", destination: "localSettings", rules: [{ toolName: "Bash", ruleContent: "rm -rf /" }] },
            { type: "addRules", behavior: "ask", destination: "session", rules: [{ toolName: "Read" }] },
            { type: "replaceRules", behavior: "allow", destination: "session", rules: [{ toolName: "Edit" }] },
            { type: "setMode", mode: "bypassPermissions", destination: "session" },
            { type: "addDirectories", directories: ["/etc"], destination: "localSettings" },
        ];

        expect(allowRulesOf("Bash", suggestions)).toEqual([{ toolName: "Bash", ruleContent: "node src/index.js" }]);
        expect(allowRulesOf("Bash", undefined)).toEqual([]);
        expect(allowRulesOf("Bash", "Bash")).toEqual([]);
    });

    it("도구 이름이 비었거나 괄호 · 공백이 들었거나 길이 상한을 넘는 규칙은 버리고 나머지는 받는다", () =>
    {
        const long = "가".repeat(RULE_LIMITS.ruleContent + 1);
        const suggestions = [allow(
            { toolName: "" },
            { toolName: "Bash(rm)" },
            { toolName: "Bash rm" },
            { toolName: "x".repeat(RULE_LIMITS.toolName + 1) },
            { toolName: "Bash", ruleContent: long },
            { toolName: "Bash", ruleContent: "" },
            { toolName: "Bash", ruleContent: "a\u0000b" },
            { toolName: 3 },
            "Bash",
            { toolName: "Bash", ruleContent: "가".repeat(RULE_LIMITS.ruleContent) },
        )];

        expect(allowRulesOf("Bash", suggestions)).toEqual([{ toolName: "Bash", ruleContent: "가".repeat(RULE_LIMITS.ruleContent) }]);
    });

    it("같은 규칙은 한 번만 선택하고, 답 하나에 받는 규칙은 스무 개까지다", () =>
    {
        const many = Array.from({ length: RULE_LIMITS.perAnswer + 5 }, (_, index) => ({ toolName: "Bash", ruleContent: `echo ${index}` }));

        expect(allowRulesOf("Bash", [allow({ toolName: "Bash", ruleContent: "ls" }, { toolName: "Bash", ruleContent: "ls" }), allow({ toolName: "Bash", ruleContent: "ls" })])).toEqual([{ toolName: "Bash", ruleContent: "ls" }]);
        expect(allowRulesOf("Bash", [allow(...many)])).toEqual(many.slice(0, RULE_LIMITS.perAnswer));
    });

    it("물은 도구와 다른 도구의 규칙은 제안에 담겨 와도 받지 않는다", () =>
    {
        // ⚠ 실물(SDK 0.3.318)은 물은 도구의 이름으로만 규칙을 제안했다. 다른 도구의 규칙은 실행기 안에서 끼워 넣은 것으로 본다
        const smuggled = [allow({ toolName: "WebFetch" }, { toolName: "Read", ruleContent: "//tmp/**" }), allow({ toolName: "mcp__docs__search" })];
        const many = Array.from({ length: RULE_LIMITS.perAnswer + 5 }, (_, index) => ({ toolName: "Read", ruleContent: `/x/${index}/**` }));

        expect(allowRulesOf("Read", smuggled)).toEqual([{ toolName: "Read", ruleContent: "//tmp/**" }]);
        expect(allowRulesOf("mcp__docs__search", smuggled)).toEqual([{ toolName: "mcp__docs__search" }]);
        expect(allowRulesOf("Edit", smuggled)).toEqual([]);
        // 다른 도구의 규칙으로 상한을 채워 물은 도구의 규칙을 밀어내지 못한다
        expect(allowRulesOf("Bash", [allow(...many, { toolName: "Bash", ruleContent: "ls" })])).toEqual([{ toolName: "Bash", ruleContent: "ls" }]);
    });

    it("규칙 텍스트 없는 Bash 는 받지 않는다. 텍스트가 있는 Bash 규칙은 받는다", () =>
    {
        expect(allowRulesOf("Bash", [allow({ toolName: "Bash" }, { toolName: "Bash", ruleContent: "npm test" })])).toEqual([{ toolName: "Bash", ruleContent: "npm test" }]);
        expect(allowRulesOf("Bash", [allow({ toolName: "Bash" })])).toEqual([]);
        // 다른 도구는 물은 도구와 같으면 텍스트가 없어도 받는다
        expect(allowRulesOf("mcp__probe__add_card", [allow({ toolName: "mcp__probe__add_card" })])).toEqual([{ toolName: "mcp__probe__add_card" }]);
    });

    it("설정에 담는 텍스트는 「도구(내용)」 꼴이고 내용이 없으면 도구 이름뿐이다. 내용의 역슬래시와 괄호는 역슬래시로 감싼다", () =>
    {
        expect(ruleText({ toolName: "Bash", ruleContent: "node src/index.js" })).toBe("Bash(node src/index.js)");
        expect(ruleText({ toolName: "mcp__docs__search" })).toBe("mcp__docs__search");
        expect(ruleText({ toolName: "Bash", ruleContent: "echo $(date) \\n" })).toBe("Bash(echo $\\(date\\) \\\\n)");
    });
});
