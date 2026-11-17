import { describe, expect, it } from "vitest";

import { cspOf, flavorOf, invocationTextOf, modelVisible, openAiGlobals, templateOf, widgetCallable, widgetDescriptionOf } from "./widget";

describe("화면 프레임", () =>
{
    it("도구 설명의 _meta.ui.resourceUri(MCP Apps)를 먼저 읽고, 없으면 openai/outputTemplate(ChatGPT)을 읽는다", () =>
    {
        const both = { ui: { resourceUri: "ui://todo/board.html" }, "openai/outputTemplate": "ui://todo/board.skybridge.html" };

        expect(templateOf(both)).toEqual({ uri: "ui://todo/board.html", flavor: "mcp-app" });
        expect(templateOf({ "openai/outputTemplate": "ui://todo/board.skybridge.html" })).toEqual({ uri: "ui://todo/board.skybridge.html", flavor: "openai" });
    });

    it("곧 없어질 평평한 키(ui/resourceUri)도 MCP Apps 로 읽는다", () =>
    {
        expect(templateOf({ "ui/resourceUri": "ui://todo/old.html" })).toEqual({ uri: "ui://todo/old.html", flavor: "mcp-app" });
    });

    it("ui:// 가 아닌 주소나 프레임이 없는 도구는 화면이 없다", () =>
    {
        expect(templateOf({ ui: { resourceUri: "https://evil.example/x.html" } })).toBeUndefined();
        expect(templateOf(undefined)).toBeUndefined();
        expect(templateOf({ ui: { visibility: ["model"] } })).toBeUndefined();
    });

    it("리소스의 mime 이 skybridge 면 ChatGPT 의 프레임, profile=mcp-app 이면 MCP Apps 의 프레임이다", () =>
    {
        expect(flavorOf("text/html+skybridge", "mcp-app")).toBe("openai");
        expect(flavorOf("text/html;profile=mcp-app", "openai")).toBe("mcp-app");
        expect(flavorOf("text/html", "openai")).toBe("openai");
    });

    it("화면에서 호출할 수 있는 도구는 visibility 에 app 이 있는 것이고, 적지 않았으면 호출할 수 있다", () =>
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

    it("ChatGPT 의 옛 이름 openai/visibility: private 는 visibility: [app] 과 같아 모델에게 숨기고 화면에서만 호출한다", () =>
    {
        expect(modelVisible({ "openai/visibility": "private" })).toBe(false);
        expect(widgetCallable({ "openai/visibility": "private" })).toBe(true);
        expect(modelVisible({ "openai/visibility": "public" })).toBe(true);
    });

    it("ui.visibility 를 적었으면 옛 이름 openai/visibility 보다 그것을 따른다", () =>
    {
        expect(modelVisible({ ui: { visibility: ["model", "app"] }, "openai/visibility": "private" })).toBe(true);
        expect(modelVisible({ ui: { visibility: ["app"] }, "openai/visibility": "public" })).toBe(false);
    });

    it("CSP 를 적지 않은 화면은 밖으로 나가는 연결을 모두 막는다", () =>
    {
        const csp = cspOf(undefined);

        expect(csp).toContain("default-src 'none'");
        expect(csp).toContain("connect-src 'none'");
        expect(csp).toContain("frame-src 'none'");
        expect(csp).toContain("object-src 'none'");
    });

    it("적은 도메인만 열고, ChatGPT 의 옛 키(openai/widgetCSP)도 읽는다", () =>
    {
        expect(cspOf({ ui: { csp: { connectDomains: ["https://api.example.com"], resourceDomains: ["https://cdn.example.com"] } } })).toContain("connect-src https://api.example.com");
        expect(cspOf({ "openai/widgetCSP": { connect_domains: ["https://legacy.example.com"] } })).toContain("connect-src https://legacy.example.com");
    });

    it("도메인 위치에 지시문을 끼워 넣으면 버린다", () =>
    {
        expect(cspOf({ ui: { csp: { connectDomains: ["https://a.example.com; script-src *"] } } })).toContain("connect-src 'none'");
    });

    it("와일드카드는 맨 앞 이름 하나만 받는다. 모든 호스트를 여는 값은 버린다", () =>
    {
        expect(cspOf({ ui: { csp: { connectDomains: ["https://*.example.com"] } } })).toContain("connect-src https://*.example.com");
        expect(cspOf({ ui: { csp: { connectDomains: ["http://*", "https://a.*.example.com"] } } })).toContain("connect-src 'none'");
    });

    it("앱이 적어도 셸의 출처(같은 포트)와 화면 출처들의 꼬리 아래는 열지 않는다. 같은 호스트의 다른 포트는 연다", () =>
    {
        const guard = { origins: ["http://127.0.0.1:3871"], hostSuffix: "sandbox.localhost" };
        const csp = cspOf({ ui: { csp: { connectDomains: ["http://127.0.0.1:3871", "ws://127.0.0.1:3871", "http://127.0.0.1:3820", "http://app--other.sandbox.localhost:3871", "http://*.localhost:3871"] } } }, guard);

        expect(csp).toContain("connect-src http://127.0.0.1:3820;");
        expect(csp).not.toContain("3871");
    });

    it("화면의 설명은 리소스의 openai/widgetDescription 에서 읽고, 비었으면 없다", () =>
    {
        expect(widgetDescriptionOf({ "openai/widgetDescription": " 할 일 카드 보드예요 " })).toBe("할 일 카드 보드예요");
        expect(widgetDescriptionOf({ "openai/widgetDescription": "  " })).toBeUndefined();
    });

    it("실행되는 동안과 끝난 뒤의 텍스트는 도구 설명의 openai/toolInvocation 에서 읽고 64자에서 자른다", () =>
    {
        const meta = { "openai/toolInvocation/invoking": "카드를 만드는 중", "openai/toolInvocation/invoked": "가".repeat(80) };

        expect(invocationTextOf(meta, "invoking")).toBe("카드를 만드는 중");
        expect(invocationTextOf(meta, "invoked")).toHaveLength(64);
        expect(invocationTextOf(undefined, "invoked")).toBeUndefined();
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

    it("크게 보기 · 작은 패널도 window.openai.view 는 inline 이다. 모달(view.mode: modal)은 requestModal 로 연 화면뿐이다", () =>
    {
        expect(openAiGlobals({ input: {}, result: {}, state: null, theme: "dark", displayMode: "fullscreen", maxHeight: 560, locale: "ko-KR" }).view).toEqual({ mode: "inline" });
    });
});
