import { describe, expect, it } from "vitest";

import { agentChoiceWidens, defaultToolPolicy, gateOfTools, narrowToolPolicy, orgLimitOf, orgLimitText, shownToolPolicy, toolKind, type AgentChoice, type ToolKind, type ToolPolicy } from "./tool-permission";

describe("도구 권한: 읽기와 쓰기 가르기", () =>
{
    it("readOnlyHint 가 참인 도구만 읽기이고, 힌트가 없거나 거짓이면 쓰기다", () =>
    {
        expect(toolKind({ annotations: { readOnlyHint: true } })).toBe("read");
        expect(toolKind({ annotations: { readOnlyHint: false } })).toBe("write");
        expect(toolKind({ annotations: { destructiveHint: true } })).toBe("write");
        expect(toolKind({})).toBe("write");
    });

    it("정하지 않은 도구는 읽기를 늘 허용, 쓰기를 승인 필요로 보인다", () =>
    {
        expect(shownToolPolicy("read", undefined)).toBe("allow");
        expect(shownToolPolicy("write", undefined)).toBe("ask");
        expect(shownToolPolicy("write", "block")).toBe("block");
        expect(defaultToolPolicy("read")).toBe("allow");
        expect(defaultToolPolicy("write")).toBe("ask");
    });
});

describe("도구 권한: 조직 한계 × 에이전트 선택", () =>
{
    type Row = readonly [org: ToolPolicy | undefined, kind: ToolKind, agent: AgentChoice, expected: ReturnType<typeof narrowToolPolicy>];

    const table: ReadonlyArray<Row> = [
        // 조직이 막으면 에이전트가 무엇을 골라도 막힌다
        ["block", "read", "auto", "block"],
        ["block", "write", "always_allow", "block"],
        ["block", "write", "always_ask", "block"],
        // 에이전트가 끄면 조직이 허용해도 막힌다
        ["allow", "read", "off", "block"],
        ["ask", "write", "off", "block"],
        [undefined, "write", "off", "block"],
        [undefined, "read", "off", "block"],
        // 조직이 승인 필요로 정하면 에이전트는 허용으로 넓히지 못한다
        ["ask", "write", "always_allow", "ask"],
        ["ask", "write", "auto", "ask"],
        ["ask", "read", "always_allow", "ask"],
        ["ask", "write", "always_ask", "ask"],
        // 조직이 허용하면 에이전트가 묻기로 좁힐 수 있다
        ["allow", "write", "always_ask", "ask"],
        ["allow", "read", "always_ask", "ask"],
        ["allow", "write", "always_allow", "allow"],
        ["allow", "write", "auto", "allow"],
        ["allow", "read", "auto", "allow"],
        // 정하지 않은 도구는 지금 동작 그대로다: 읽기는 묻지 않고, 쓰기는 에이전트의 선택과 대화의 권한 방식을 따른다
        [undefined, "read", "auto", "allow"],
        [undefined, "read", "always_allow", "allow"],
        [undefined, "read", "always_ask", "ask"],
        [undefined, "write", "auto", "mode"],
        [undefined, "write", "always_allow", "allow"],
        [undefined, "write", "always_ask", "ask"],
    ];

    it.each(table)("조직 %s · %s 도구 · 에이전트 %s 이면 %s", (org, kind, agent, expected) =>
    {
        expect(narrowToolPolicy(org, kind, agent)).toBe(expected);
    });
});

describe("도구 권한: 세션에 싣는 갈래", () =>
{
    const tools = [
        { name: "search", annotations: { readOnlyHint: true } },
        { name: "create", annotations: { readOnlyHint: false } },
        { name: "delete", annotations: { destructiveHint: true } },
        { name: "list", annotations: { readOnlyHint: true } },
    ];

    it("정한 것이 없으면 읽기만 묻지 않고 나머지는 대화의 권한 방식을 따른다(지금 동작)", () =>
    {
        expect(gateOfTools(tools, {})).toEqual({ allow: ["search", "list"], ask: [], block: [] });
    });

    it("조직이 정한 도구는 갈래대로 놓인다: 쓰기도 허용하면 묻지 않고, 읽기도 막거나 묻게 할 수 있다", () =>
    {
        expect(gateOfTools(tools, { create: "allow", search: "ask", list: "block", delete: "block" })).toEqual({ allow: ["create"], ask: ["search"], block: ["delete", "list"] });
    });

    it("정하지 않은 쓰기를 승인 필요로 정하면 묻기로 놓인다", () =>
    {
        expect(gateOfTools(tools, { delete: "ask" }).ask).toEqual(["delete"]);
    });

    it("도구 목록에 없는 이름의 정책은 무시한다", () =>
    {
        expect(gateOfTools(tools, { gone: "block" })).toEqual({ allow: ["search", "list"], ask: [], block: [] });
    });
});

describe("도구 권한: 에이전트 화면에 보일 조직 한계", () =>
{
    it("정한 정책만 세고, 허용은 한계가 아니다", () =>
    {
        expect(orgLimitOf({})).toEqual({ ask: 0, block: 0 });
        expect(orgLimitOf({ a: "allow", b: "ask", c: "block", d: "ask" })).toEqual({ ask: 2, block: 1 });
    });

    it("조직 한계 문구는 승인 필요와 막기가 있을 때만 선다", () =>
    {
        expect(orgLimitText({ ask: 0, block: 0 })).toBeUndefined();
        expect(orgLimitText({ ask: 2, block: 0 })).toBe("조직: 승인 필요 2");
        expect(orgLimitText({ ask: 0, block: 1 })).toBe("조직: 막기 1");
        expect(orgLimitText({ ask: 1, block: 3 })).toBe("조직: 승인 필요 1 · 막기 3");
    });

    it("한계에 승인 필요나 막기가 하나라도 있으면 에이전트는 늘 허용으로 넓히지 못하고, 나머지 선택은 늘 열려 있다", () =>
    {
        expect(agentChoiceWidens("always_allow", { ask: 1, block: 0 })).toBe(true);
        expect(agentChoiceWidens("always_allow", { ask: 0, block: 2 })).toBe(true);
        expect(agentChoiceWidens("always_allow", { ask: 0, block: 0 })).toBe(false);
        expect(agentChoiceWidens("auto", { ask: 3, block: 3 })).toBe(false);
        expect(agentChoiceWidens("always_ask", { ask: 3, block: 3 })).toBe(false);
        expect(agentChoiceWidens("off", { ask: 3, block: 3 })).toBe(false);
    });
});
