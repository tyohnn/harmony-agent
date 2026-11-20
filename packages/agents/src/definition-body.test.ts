import { describe, expect, it } from "vitest";

import { blankConfig, decodeAgentConfig } from "./definition";
import { expandedBody, type BodyApp } from "./definition-body";
import { withAppToolChoice, withBuiltinChoice } from "./deployment-tools";
import { withToolEnabled, withWebFetchDomains } from "./toolsets";

const CARDS: BodyApp = { appId: "cards", url: "https://cards.example.com/mcp", skills: ["tidy"], tools: ["list_cards", "add_card"] };
const BOARD: BodyApp = { appId: "board", url: "https://board.example.com/mcp", skills: [] };

describe("원본: Managed Agents 의 요청 본문으로 펼치기", () =>
{
    it("에이전트 정의의 앱을 mcp_servers · mcp_toolset · skills 로 펼친다 — 저장하지 않고 보일 때 짓는다", () =>
    {
        const body = expandedBody({ ...blankConfig("가"), apps: ["cards"] }, [CARDS, BOARD]);

        expect(body.mcp_servers).toEqual([{ type: "url", name: "cards", url: "https://cards.example.com/mcp" }]);
        expect(body.tools).toEqual([{ type: "agent_toolset_20260401", default_config: expect.objectContaining({ enabled: true }) }, { type: "mcp_toolset", mcp_server_name: "cards" }]);
        expect(body.skills).toEqual([{ type: "custom", skill_id: "cards:tidy" }]);
        expect(body.apps).toEqual(["cards"]);
    });

    it("설치하지 않은 앱은 펼치지 않는다 — 실행할 때도 싣지 않는다", () =>
    {
        expect(expandedBody({ ...blankConfig("가"), apps: ["linear"] }, [CARDS]).mcp_servers).toEqual([]);
    });

    it("앱 칸이 없는 옛 에이전트 정의는 설치한 앱을 모두 펼친다 — 세션이 싣는 앱과 같다", () =>
    {
        expect(expandedBody(blankConfig("가"), [CARDS, BOARD]).mcp_servers.map((server) => server.name)).toEqual(["cards", "board"]);
    });

    it("고용한 에이전트의 도구 권한을 주면 도구마다 permission_policy 로 펼치고, 끈 도구와 에이전트 정의가 끈 도구는 enabled: false 다. 허용 도메인은 남는다", () =>
    {
        const definition = withWebFetchDomains(withToolEnabled({ ...blankConfig("가"), apps: ["cards"] }, "edit", false), ["example.com"]);
        const permissions = withAppToolChoice(withBuiltinChoice({}, "bash", "always_ask"), "cards", "add_card", "off");
        const body = expandedBody(definition, [CARDS], permissions);
        const [builtin, cards] = body.tools;

        expect(builtin?.configs).toEqual(expect.arrayContaining([
            { name: "bash", enabled: true, permission_policy: { type: "always_ask" } },
            { name: "read", enabled: true, permission_policy: { type: "auto" } },
            { name: "edit", enabled: false },
            { name: "web_fetch", enabled: true, permission_policy: { type: "auto" }, allowed_domains: ["example.com"] },
        ]));
        expect(cards?.configs).toEqual([{ name: "list_cards", enabled: true, permission_policy: { type: "auto" } }, { name: "add_card", enabled: false }]);
    });

    it("펼친 본문을 다시 에이전트 정의로 읽으면 펼친 칸은 버려지고 에이전트 정의가 그대로다 — 원본에서 고쳐도 앱 칸만 남는다", () =>
    {
        const definition = withWebFetchDomains({ ...blankConfig("가"), apps: ["cards"] }, ["example.com"]);
        const read = decodeAgentConfig(JSON.parse(JSON.stringify(expandedBody(definition, [CARDS]))));

        expect(read._tag === "Some" ? read.value : undefined).toEqual(definition);
    });
});
