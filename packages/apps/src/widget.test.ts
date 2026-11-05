import { describe, expect, it } from "vitest";

import { cspOf, flavorOf, modelVisible, openAiGlobals, templateOf, widgetCallable } from "./widget";

describe("화면 틀", () =>
{
    it("도구 설명의 _meta.ui.resourceUri(MCP Apps)를 먼저 읽고, 없으면 openai/outputTemplate(ChatGPT)을 읽는다", () =>
    {
        const both = { ui: { resourceUri: "ui://todo/board.html" }, "openai/outputTemplate": "ui://todo/board.skybridge.html" };

        expect(templateOf(both)).toEqual({ uri: "ui://todo/board.html", flavor: "mcp-app" });
        expect(templateOf({ "openai/outputTemplate": "ui://todo/board.skybridge.html" })).toEqual({ uri: "ui://todo/board.skybridge.html", flavor: "openai" });
    });

    it("곧 없어질 평평한 열쇠(ui/resourceUri)도 MCP Apps 로 읽는다", () =>
    {
        expect(templateOf({ "ui/resourceUri": "ui://todo/old.html" })).toEqual({ uri: "ui://todo/old.html", flavor: "mcp-app" });
    });

    it("ui:// 가 아닌 주소나 틀이 없는 도구는 화면이 없다", () =>
    {
        expect(templateOf({ ui: { resourceUri: "https://evil.example/x.html" } })).toBeUndefined();
        expect(templateOf(undefined)).toBeUndefined();
        expect(templateOf({ ui: { visibility: ["model"] } })).toBeUndefined();
    });

    it("리소스의 mime 이 skybridge 면 ChatGPT 의 틀, profile=mcp-app 이면 MCP Apps 의 틀이다", () =>
    {
        expect(flavorOf("text/html+skybridge", "mcp-app")).toBe("openai");
        expect(flavorOf("text/html;profile=mcp-app", "openai")).toBe("mcp-app");
        expect(flavorOf("text/html", "openai")).toBe("openai");
    });

    it("화면에서 부를 수 있는 도구는 visibility 에 app 이 있는 것이고, 적지 않았으면 부를 수 있다", () =>
    {
        expect(widgetCallable({ ui: { visibility: ["model", "app"] } })).toBe(true);
        expect(widgetCallable({ ui: { visibility: ["model"] } })).toBe(false);
        expect(widgetCallable(undefined)).toBe(true);
    });

    it("모델이 보는 도구는 visibility 에 model 이 있거나 visibility 를 적지 않은 것이다", () =>
    {
        expect(modelVisible({ ui: { visibility: ["model", "app"] } })).toBe(true);
        expect(modelVisible({ ui: { visibility: ["app"] } })).toBe(false);
        expect(modelVisible(undefined)).toBe(true);
    });

    it("CSP 를 적지 않은 화면은 밖으로 나가는 연결을 모두 막는다", () =>
    {
        const csp = cspOf(undefined);

        expect(csp).toContain("default-src 'none'");
        expect(csp).toContain("connect-src 'none'");
        expect(csp).toContain("frame-src 'none'");
        expect(csp).toContain("object-src 'none'");
    });

    it("적은 도메인만 열고, ChatGPT 의 옛 열쇠(openai/widgetCSP)도 읽는다", () =>
    {
        expect(cspOf({ ui: { csp: { connectDomains: ["https://api.example.com"], resourceDomains: ["https://cdn.example.com"] } } })).toContain("connect-src https://api.example.com");
        expect(cspOf({ "openai/widgetCSP": { connect_domains: ["https://legacy.example.com"] } })).toContain("connect-src https://legacy.example.com");
    });

    it("도메인 자리에 지시문을 끼워 넣으면 버린다", () =>
    {
        expect(cspOf({ ui: { csp: { connectDomains: ["https://a.example.com; script-src *"] } } })).toContain("connect-src 'none'");
    });

    it("window.openai 의 값은 도구의 넣은 값 · structuredContent · _meta · 저장한 화면 상태에서 온다", () =>
    {
        const globals = openAiGlobals({
            input: { title: "우유 사기" },
            result: { content: [{ type: "text", text: "만들었어요" }], structuredContent: { cards: [] }, _meta: { ids: ["c1"] } },
            state: { selected: "c1" },
            theme: "dark",
            displayMode: "inline",
            maxHeight: 560,
            locale: "ko-KR",
        });

        expect(globals).toMatchObject({ toolInput: { title: "우유 사기" }, toolOutput: { cards: [] }, toolResponseMetadata: { ids: ["c1"] }, widgetState: { selected: "c1" }, theme: "dark", displayMode: "inline", maxHeight: 560, locale: "ko-KR" });
        expect(openAiGlobals({ input: {}, result: {}, state: undefined, theme: "light", displayMode: "pip", maxHeight: 400, locale: "ko-KR" })).toMatchObject({ toolOutput: null, toolResponseMetadata: null, widgetState: null });
    });
});
