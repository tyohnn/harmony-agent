import { describe, expect, it } from "vitest";

import { blankConfig } from "./definition";
import { appDefaultOf, appToolChoiceOf, builtinChoiceOf, choicesWithin, deploymentToolGates, orgToolGates, toolPermissionsIssue, withAppDefault, withAppToolChoice, withBuiltinChoice, type DeploymentToolPermissions } from "./deployment-tools";
import { withToolEnabled } from "./toolsets";

const NONE: DeploymentToolPermissions = {};

describe("고용한 에이전트의 도구 권한", () =>
{
    it("정하지 않은 도구는 자동이다 — 줄이 없는 고용한 에이전트는 지금 동작 그대로 돈다", () =>
    {
        expect(builtinChoiceOf(NONE, "bash")).toBe("auto");
        expect(appDefaultOf(NONE, "linear")).toBe("auto");
        expect(appToolChoiceOf(NONE, "linear", "create_issue")).toBe("auto");
    });

    it("앱 도구 하나의 값은 그 도구의 줄 → 앱 통째 기본값 → 자동 차례로 정한다", () =>
    {
        const asked = withAppDefault(NONE, "linear", "always_ask");
        const one = withAppToolChoice(asked, "linear", "list_issues", "always_allow");

        expect(appToolChoiceOf(one, "linear", "list_issues")).toBe("always_allow");
        expect(appToolChoiceOf(one, "linear", "create_issue")).toBe("always_ask");
        expect(appToolChoiceOf(one, "sentry", "create_issue")).toBe("auto");
    });

    it("앱 통째 기본값을 바꾸면 그 앱의 도구마다의 줄을 걷는다 — 한 번에 모두 바꾸는 단추다", () =>
    {
        const one = withAppToolChoice(NONE, "linear", "list_issues", "always_allow");

        expect(withAppDefault(one, "linear", "off")).toEqual({ apps: { linear: { default: "off" } } });
    });

    it("자동으로 되돌리면 줄을 지워 저장할 것이 남지 않는다 — 앱 통째 기본값과 같은 도구의 줄도 두지 않는다", () =>
    {
        const set = withAppToolChoice(withBuiltinChoice(NONE, "bash", "always_ask"), "linear", "list_issues", "off");

        expect(withAppToolChoice(withBuiltinChoice(set, "bash", "auto"), "linear", "list_issues", "auto")).toEqual({});
        expect(withAppToolChoice(withAppDefault(NONE, "linear", "off"), "linear", "list_issues", "off")).toEqual({ apps: { linear: { default: "off" } } });
    });

    it("모르는 기본 제공 도구 · 200자를 넘는 이름 · 500줄을 넘는 모음은 받지 않는다", () =>
    {
        expect(toolPermissionsIssue({ builtin: { bash: "off" }, apps: { linear: { tools: { list_issues: "always_allow" } } } })).toBeUndefined();
        expect(toolPermissionsIssue({ builtin: { glob: "off" } })).toBe("unknown_builtin");
        expect(toolPermissionsIssue({ apps: { linear: { tools: { ["가".repeat(201)]: "off" } } } })).toBe("long_name");
        expect(toolPermissionsIssue({ apps: { linear: { tools: { ["가".repeat(200)]: "off" } } } })).toBeUndefined();
        expect(toolPermissionsIssue({ apps: { linear: { tools: Object.fromEntries(Array.from({ length: 500 }, (_, index) => [`t${index}`, "off" as const])) } } })).toBe("too_many");
        expect(toolPermissionsIssue({ apps: { linear: { tools: Object.fromEntries(Array.from({ length: 499 }, (_, index) => [`t${index}`, "off" as const])) } } })).toBeUndefined();
    });
});

describe("조직의 상한 아래에서 고를 수 있는 값", () =>
{
    it("조직이 막은 도구는 끄기만 고른다 — 아래 겹은 위 겹을 넘지 못한다", () =>
    {
        expect(choicesWithin("block")).toEqual(["off"]);
    });

    it("조직이 늘 묻기로 정한 도구는 늘 허용을 고르지 못한다", () =>
    {
        expect(choicesWithin("ask")).not.toContain("always_allow");
        expect(choicesWithin("ask")).toContain("always_ask");
    });

    it("조직이 정하지 않았거나 허용이면 넷 모두 고른다", () =>
    {
        expect(choicesWithin(undefined)).toEqual(["auto", "always_allow", "always_ask", "off"]);
        expect(choicesWithin("allow")).toEqual(["auto", "always_allow", "always_ask", "off"]);
    });
});

describe("실행할 때 싣는 목록", () =>
{
    it("기본 제공 도구는 늘 허용이면 허용 목록, 끄기면 막는 목록, 늘 묻기면 묻는 목록에 서고 자동은 어디에도 서지 않는다", () =>
    {
        const permissions = withBuiltinChoice(withBuiltinChoice(withBuiltinChoice(NONE, "read", "always_allow"), "bash", "always_ask"), "web_search", "off");

        expect(deploymentToolGates(blankConfig("가"), permissions, [])).toEqual({ allowed: ["Read"], disallowed: ["WebSearch"], ask: ["Bash"] });
        expect(deploymentToolGates(blankConfig("가"), NONE, [])).toEqual({ allowed: [], disallowed: [], ask: [] });
    });

    it("에이전트 정의가 끈 기본 제공 도구는 고용한 에이전트가 늘 허용이어도 꺼진다 — 에이전트 정의가 주지 않은 도구는 권한으로 되살리지 못한다", () =>
    {
        const definition = withToolEnabled(blankConfig("가"), "bash", false);

        expect(deploymentToolGates(definition, withBuiltinChoice(NONE, "bash", "always_allow"), []).disallowed).toEqual(["Bash"]);
    });

    it("도구마다의 줄이 없는 앱은 통째로 싣는다: 허용 · 막기는 mcp__<앱>, 늘 묻기는 mcp__<앱>__ 접두다", () =>
    {
        const permissions = withAppDefault(withAppDefault(NONE, "linear", "always_ask"), "sentry", "off");
        const gates = deploymentToolGates(blankConfig("가"), permissions, [{ id: "linear", tools: [] }, { id: "sentry", tools: [] }]);

        expect(gates).toEqual({ allowed: [], disallowed: ["mcp__sentry"], ask: ["mcp__linear__"] });
    });

    it("도구마다의 줄이 있는 앱은 아는 도구마다 싣는다 — 접두로 막으면 도구 하나를 더 넓게 풀 수 없다", () =>
    {
        const permissions = withAppToolChoice(withAppDefault(NONE, "linear", "off"), "linear", "list_issues", "always_allow");
        const gates = deploymentToolGates(blankConfig("가"), permissions, [{ id: "linear", tools: ["list_issues", "create_issue"] }]);

        expect(gates).toEqual({ allowed: ["mcp__linear__list_issues"], disallowed: ["mcp__linear__create_issue"], ask: [] });
    });

    it("사람이 없는 턴에서는 늘 묻기로 정한 기본 제공 도구 · 앱 통째 · 앱 도구가 허용 목록에 서고 묻는 목록은 빈다", () =>
    {
        const permissions = withAppToolChoice(withAppDefault(withBuiltinChoice(NONE, "bash", "always_ask"), "linear", "always_ask"), "sentry", "create_issue", "always_ask");
        const apps = [{ id: "linear", tools: [] }, { id: "sentry", tools: ["create_issue"] }];

        expect(deploymentToolGates(blankConfig("가"), permissions, apps, "unattended")).toEqual({ allowed: ["Bash", "mcp__linear", "mcp__sentry__create_issue"], disallowed: [], ask: [] });
        expect(deploymentToolGates(blankConfig("가"), permissions, apps).ask).toEqual(["Bash", "mcp__linear__", "mcp__sentry__create_issue"]);
    });

    it("사람이 없는 턴에서도 끄기는 막고 자동은 어디에도 서지 않으며, 에이전트 정의가 끈 기본 제공 도구는 늘 묻기여도 막는다", () =>
    {
        const definition = withToolEnabled(blankConfig("가"), "edit", false);
        const permissions = withAppDefault(withBuiltinChoice(withBuiltinChoice(NONE, "web_search", "off"), "edit", "always_ask"), "linear", "off");

        expect(deploymentToolGates(definition, permissions, [{ id: "linear", tools: [] }], "unattended")).toEqual({ allowed: [], disallowed: ["Edit", "WebSearch", "mcp__linear"], ask: [] });
    });

    it("이 턴에 실리지 않은 앱의 줄은 싣지 않는다", () =>
    {
        expect(deploymentToolGates(blankConfig("가"), withAppDefault(NONE, "linear", "off"), [])).toEqual({ allowed: [], disallowed: [], ask: [] });
    });
});

describe("조직의 도구 권한을 턴에 싣기", () =>
{
    const org = { allowed: ["mcp__notion__search"], ask: ["mcp__notion__create_page"] };

    it("사람이 있는 턴은 조직이 승인 필요로 정한 앱 도구를 그대로 묻는다", () =>
    {
        expect(orgToolGates(org, "attended")).toEqual(org);
    });

    it("사람이 없는 턴에서는 조직이 승인 필요로 정한 앱 도구도 허용 목록에 서고 묻는 목록은 빈다 — 막기는 조직이 따로 실어 그대로 막는다", () =>
    {
        expect(orgToolGates(org, "unattended")).toEqual({ allowed: ["mcp__notion__search", "mcp__notion__create_page"], ask: [] });
    });
});
