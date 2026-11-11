import { describe, expect, it } from "vitest";

import { alwaysAllowNote, HIDDEN_PLACE, ruleGroups, ruleLabel } from "./permissionRules";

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
        expect(alwaysAllowNote([{ toolName: "Bash", ruleContent: "npm test" }])).toEqual({ text: "항상 허용하면 다음부터 아래 일은 묻지 않아요.", items: ["npm test"] });
        expect(alwaysAllowNote([{ toolName: "Read", ruleContent: "//tmp/out/**" }, { toolName: "Read", ruleContent: "//var/log/**" }])).toEqual({
            text: "항상 허용하면 다음부터 아래 일 2개는 묻지 않아요.",
            items: ["Read //tmp/out/**", "Read //var/log/**"],
        });
    });

    it("받을 규칙이 없거나 규칙을 싣지 않은 옛 물음이면 안내가 서지 않는다", () =>
    {
        expect(alwaysAllowNote([])).toBeUndefined();
        expect(alwaysAllowNote(undefined)).toBeUndefined();
    });
});

describe("항상 허용한 것의 묶음과 줄", () =>
{
    const at = (minute: number): string => new Date(Date.UTC(2026, 10, 11, 9, minute)).toISOString();
    const rule = (seat: string, toolName: string, ruleContent: string | undefined, minute: number) => ({ seat, toolName, ...(ruleContent === undefined ? {} : { ruleContent }), createdAt: at(minute) });

    it("규칙은 자리마다 묶이고, 묶음은 에이전트 이름과 자리의 이름으로 그 자리에서 처음 허락한 차례로 선다", () =>
    {
        const groups = ruleGroups(
            [rule("a/team:t", "Bash", "npm test", 1), rule("a/dm:me", "Bash", "node src/index.js", 2), rule("a/team:t", "mcp__todo__add_card", undefined, 3), rule("session/s", "WebFetch", "domain:example.com", 4), rule("b/project:p", "Read", "//tmp/**", 5)],
            {
                "a/team:t": { kind: "team", agent: "작가", name: "콘텐츠" },
                "a/dm:me": { kind: "dm", agent: "작가" },
                "session/s": { kind: "session", name: "README 고치기" },
                "b/project:p": { kind: "project", agent: "조사", name: "가을 캠페인" },
            },
        );

        expect(groups.map((group) => [group.title, group.place, group.rows.map((row) => row.label)])).toEqual([
            ["작가", "콘텐츠 팀", ["npm test", "mcp__todo__add_card"]],
            ["작가", "다이렉트 메시지", ["node src/index.js"]],
            ["README 고치기", "대화", ["WebFetch domain:example.com"]],
            ["조사", "가을 캠페인 프로젝트", ["Read //tmp/**"]],
        ]);
        expect(groups[0]?.rows[1]?.rule).toEqual(rule("a/team:t", "mcp__todo__add_card", undefined, 3));
    });

    it("지금 볼 수 없는 자리의 규칙은 이름 없이 한 묶음으로 맨 끝에 서고, 거둘 규칙은 그대로 든다", () =>
    {
        const hidden = rule("x/team:secret", "Bash", "ls", 1);
        const groups = ruleGroups([hidden, rule("a/dm:me", "Bash", "pwd", 2), rule("gone/dm:me", "Bash", "env", 3)], { "x/team:secret": { kind: "hidden" }, "a/dm:me": { kind: "dm", agent: "작가" } });

        expect(groups.map((group) => [group.hidden, group.title, group.place, group.rows.length])).toEqual([[false, "작가", "다이렉트 메시지", 1], [true, "", HIDDEN_PLACE, 2]]);
        expect(groups[1]?.rows[0]?.rule).toEqual(hidden);
    });

    it("규칙이 없으면 묶음도 없다", () =>
    {
        expect(ruleGroups([], {})).toEqual([]);
    });
});
