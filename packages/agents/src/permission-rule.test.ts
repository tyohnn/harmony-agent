import { describe, expect, it } from "vitest";

import { allowRulesOf, RULE_LIMITS, ruleText } from "./permission-rule";

/**
 * 「항상 허용」의 규칙(`docs/decisions/2026-11-11-차례는-작업-폴더의-설정을-읽지-않고-항상-허용은-장부에-자리와-사람마다-둔다.md`).
 * 실행기가 보낸 SDK 의 제안에서 장부에 적을 규칙을 고르고, 다음 차례의 설정에 실을 글로 옮긴다.
 */
const allow = (...rules: ReadonlyArray<unknown>): unknown => ({ type: "addRules", behavior: "allow", destination: "localSettings", rules });

describe("「항상 허용」의 규칙", () =>
{
    it("SDK 의 제안 가운데 규칙을 더하는 허용만 고른다. 거부 · 묻기의 규칙, 권한 방식 바꾸기, 폴더 더하기는 받지 않는다", () =>
    {
        const suggestions = [
            allow({ toolName: "Bash", ruleContent: "node src/index.js" }, { toolName: "WebFetch" }),
            { type: "addRules", behavior: "deny", destination: "localSettings", rules: [{ toolName: "Bash", ruleContent: "rm -rf /" }] },
            { type: "addRules", behavior: "ask", destination: "session", rules: [{ toolName: "Read" }] },
            { type: "replaceRules", behavior: "allow", destination: "session", rules: [{ toolName: "Edit" }] },
            { type: "setMode", mode: "bypassPermissions", destination: "session" },
            { type: "addDirectories", directories: ["/etc"], destination: "localSettings" },
        ];

        expect(allowRulesOf(suggestions)).toEqual([{ toolName: "Bash", ruleContent: "node src/index.js" }, { toolName: "WebFetch" }]);
        expect(allowRulesOf(undefined)).toEqual([]);
        expect(allowRulesOf("Bash")).toEqual([]);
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

        expect(allowRulesOf(suggestions)).toEqual([{ toolName: "Bash", ruleContent: "가".repeat(RULE_LIMITS.ruleContent) }]);
    });

    it("같은 규칙은 한 번만 고르고, 답 하나에 받는 규칙은 스무 개까지다", () =>
    {
        const many = Array.from({ length: RULE_LIMITS.perAnswer + 5 }, (_, index) => ({ toolName: "Bash", ruleContent: `echo ${index}` }));

        expect(allowRulesOf([allow({ toolName: "Bash", ruleContent: "ls" }, { toolName: "Bash", ruleContent: "ls" }), allow({ toolName: "Bash", ruleContent: "ls" })])).toEqual([{ toolName: "Bash", ruleContent: "ls" }]);
        expect(allowRulesOf([allow(...many)])).toEqual(many.slice(0, RULE_LIMITS.perAnswer));
    });

    it("설정에 싣는 글은 「도구(내용)」 꼴이고 내용이 없으면 도구 이름뿐이다. 내용의 역슬래시와 괄호는 역슬래시로 감싼다", () =>
    {
        expect(ruleText({ toolName: "Bash", ruleContent: "node src/index.js" })).toBe("Bash(node src/index.js)");
        expect(ruleText({ toolName: "mcp__docs__search" })).toBe("mcp__docs__search");
        expect(ruleText({ toolName: "Bash", ruleContent: "echo $(date) \\n" })).toBe("Bash(echo $\\(date\\) \\\\n)");
    });
});
