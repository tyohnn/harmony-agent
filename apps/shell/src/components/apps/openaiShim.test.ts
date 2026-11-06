import { describe, expect, it } from "vitest";

import { OPENAI_SHIM, widgetDocument } from "./openaiShim";

interface Posted
{
    readonly jsonrpc: string;
    readonly id?: string;
    readonly method?: string;
    readonly params?: unknown;
}

/** 흉내를 가짜 창에서 돌린다. 호스트가 받은 메시지와, 호스트가 화면에 메시지를 보내는 손잡이를 돌려준다 */
/** 가짜 창의 기록. pushState · replaceState · go 를 적는다 */
const fakeHistory = () =>
{
    const calls: Array<readonly [string, unknown, string | undefined]> = [];

    return {
        calls,
        history: {
            state: null as unknown,
            pushState: (state: unknown, _title: string, url?: string) => calls.push(["push", state, url]),
            replaceState: (state: unknown, _title: string, url?: string) => calls.push(["replace", state, url]),
            go: (delta: number) => calls.push(["go", delta, undefined]),
        },
    };
};

const run = (initial: Record<string, unknown>, history?: ReturnType<typeof fakeHistory>["history"]) =>
{
    const posted: Array<Posted> = [];
    type Listener = (event: { readonly data?: unknown; readonly source?: unknown; readonly state?: unknown }) => void;
    const listeners: Array<Listener> = [];
    const popListeners: Array<Listener> = [];
    const announced: Array<unknown> = [];
    const host = { postMessage: (message: Posted) => posted.push(message) };
    const win: Record<string, unknown> = {
        parent: host,
        addEventListener: (type: string, listener: Listener) => (type === "popstate" ? popListeners.push(listener) : listeners.push(listener)),
        ...(history === undefined ? {} : { history }),
        dispatchEvent: (event: { detail: unknown }) => announced.push(event.detail),
        CustomEvent: class
        {
            readonly detail: unknown;

            constructor(_type: string, init: { detail: unknown })
            {
                this.detail = init.detail;
            }
        },
    };

    new Function("window", "initial", OPENAI_SHIM)(win, initial);

    const openai = win.openai as Record<string, (...args: Array<unknown>) => Promise<unknown>> & Record<string, unknown>;
    const send = (data: unknown) => listeners.forEach((listener) => listener({ data, source: host }));

    const pop = (state: unknown) => popListeners.forEach((listener) => listener({ state }));

    return { posted, announced, openai, send, pop };
};

describe("window.openai 흉내", () =>
{
    it("처음 값(toolInput · toolOutput · widgetState · displayMode)을 그대로 싣는다", () =>
    {
        const { openai } = run({ toolInput: { title: "우유 사기" }, toolOutput: { cards: [] }, widgetState: null, displayMode: "inline" });

        expect(openai.toolInput).toEqual({ title: "우유 사기" });
        expect(openai.toolOutput).toEqual({ cards: [] });
        expect(openai.displayMode).toBe("inline");
    });

    it("callTool 은 MCP Apps 의 tools/call 로 나가고, 답에 글을 모은 result 를 더해 돌려준다", async () =>
    {
        const { posted, openai, send } = run({});
        const answer = openai.callTool("complete_card", { id: "c1" });

        expect(posted[0]).toEqual({ jsonrpc: "2.0", id: "openai:1", method: "tools/call", params: { name: "complete_card", arguments: { id: "c1" } } });
        send({ jsonrpc: "2.0", id: "openai:1", result: { content: [{ type: "text", text: "끝냈어요" }], structuredContent: { ok: true } } });
        await expect(answer).resolves.toEqual({ content: [{ type: "text", text: "끝냈어요" }], structuredContent: { ok: true }, result: "끝냈어요" });
    });

    it("sendFollowUpMessage · requestDisplayMode · openExternal · notifyIntrinsicHeight 는 MCP Apps 의 이름으로 나간다", () =>
    {
        const { posted, openai } = run({});

        void openai.sendFollowUpMessage({ prompt: "정리해 줘" });
        void openai.requestDisplayMode({ mode: "fullscreen" });
        void openai.openExternal({ href: "https://example.com" });
        void openai.notifyIntrinsicHeight(320);

        expect(posted.map((message) => [message.method, message.params])).toEqual([
            ["ui/message", { role: "user", content: [{ type: "text", text: "정리해 줘" }] }],
            ["ui/request-display-mode", { mode: "fullscreen" }],
            ["ui/open-link", { url: "https://example.com", _meta: { "openai/redirectUrl": true } }],
            ["ui/notifications/size-changed", { height: 320 }],
        ]);
    });

    it("openExternal({ redirectUrl: false }) 는 되돌아올 곳을 붙이지 말라고 알린다", () =>
    {
        const { posted, openai } = run({});

        void openai.openExternal({ href: "https://example.com/pay", redirectUrl: false });

        expect(posted[0]?.params).toEqual({ url: "https://example.com/pay", _meta: { "openai/redirectUrl": false } });
    });

    it("setOpenInAppUrl 은 앱에서 열기의 주소를 openai/setOpenInAppUrl 알림으로 보낸다", () =>
    {
        const { posted, openai } = run({});

        void openai.setOpenInAppUrl({ href: "https://todo.example/board" });

        expect(posted[0]).toEqual({ jsonrpc: "2.0", method: "openai/setOpenInAppUrl", params: { href: "https://todo.example/board" } });
    });

    it("화면의 pushState 는 깊이를 상태에 적고 openai/navigation 으로 알리며, 뒤로 간 popstate 는 상태의 깊이를 알린다", () =>
    {
        const fake = fakeHistory();
        const { posted, pop } = run({}, fake.history);

        fake.history.pushState({ idx: 1 }, "", "?card=milk");
        fake.history.replaceState(null, "", "?card=milk&tab=2");
        pop(null);

        expect(fake.calls).toEqual([["push", { idx: 1, __openaiDepth: 1 }, "?card=milk"], ["replace", { __openaiDepth: 1 }, "?card=milk&tab=2"]]);
        expect(posted.map((message) => [message.method, message.params])).toEqual([["openai/navigation", { depth: 1 }], ["openai/navigation", { depth: 0 }]]);
    });

    it("호스트의 openai/navigate 는 화면의 history.go 를 부른다", () =>
    {
        const fake = fakeHistory();
        const { send } = run({}, fake.history);

        send({ jsonrpc: "2.0", method: "openai/navigate", params: { delta: -1 } });

        expect(fake.calls).toEqual([["go", -1, undefined]]);
    });

    it("setWidgetState 는 바로 값을 바꾸고 호스트에 알리며 openai:set_globals 를 낸다", () =>
    {
        const { posted, announced, openai } = run({ widgetState: null });

        void openai.setWidgetState({ cards: ["c1"] });

        expect(openai.widgetState).toEqual({ cards: ["c1"] });
        expect(posted).toEqual([{ jsonrpc: "2.0", method: "openai/setWidgetState", params: { state: { cards: ["c1"] } } }]);
        expect(announced).toEqual([{ globals: { widgetState: { cards: ["c1"] } } }]);
    });

    it("호스트가 바꾼 값은 openai/set_globals 로 와서 실리고, 오류로 답한 요청은 거절된다", async () =>
    {
        const { openai, send, announced } = run({ displayMode: "inline" });

        send({ jsonrpc: "2.0", method: "openai/set_globals", params: { globals: { displayMode: "fullscreen" } } });
        expect(openai.displayMode).toBe("fullscreen");
        expect(announced).toEqual([{ globals: { displayMode: "fullscreen" } }]);

        const answer = openai.callTool("nothing", {});

        send({ jsonrpc: "2.0", id: "openai:1", error: { code: -32000, message: "없는 도구예요" } });
        await expect(answer).rejects.toThrow("없는 도구예요");
    });

    it("selectFiles · getFileDownloadUrl · requestModal 은 openai/ 이름의 요청으로 나가고 ChatGPT 의 답 모양으로 돌려준다", async () =>
    {
        const { openai, posted, send } = run({});
        const picked = openai.selectFiles();
        const url = openai.getFileDownloadUrl({ fileId: "file_1" });
        const modal = openai.requestModal({ template: "ui://todo/detail.html", params: { id: "c1" } });

        expect(posted.map((message) => [message.method, message.params])).toEqual([
            ["openai/selectFiles", {}],
            ["openai/getFileDownloadUrl", { fileId: "file_1" }],
            ["openai/requestModal", { template: "ui://todo/detail.html", params: { id: "c1" } }],
        ]);
        send({ jsonrpc: "2.0", id: "openai:1", result: [{ fileId: "file_1", fileName: "memo.txt", mimeType: "text/plain" }] });
        send({ jsonrpc: "2.0", id: "openai:2", result: { downloadUrl: "https://os.local/api/files/file_1" } });
        send({ jsonrpc: "2.0", id: "openai:3", result: {} });
        await expect(picked).resolves.toEqual([{ fileId: "file_1", fileName: "memo.txt", mimeType: "text/plain" }]);
        await expect(url).resolves.toEqual({ downloadUrl: "https://os.local/api/files/file_1" });
        await expect(modal).resolves.toBeUndefined();
    });

    it("uploadFile 은 파일 없이 부르면 거절한다. 파일은 base64 로 읽어 openai/uploadFile 로 보낸다", async () =>
    {
        const { openai } = run({});

        await expect(openai.uploadFile(undefined)).rejects.toThrow("Invalid file");
    });
});

describe("화면의 문서", () =>
{
    it("CSP 와 흉내를 <head> 맨 앞에 넣어 화면의 스크립트보다 먼저 돈다", () =>
    {
        const html = widgetDocument("<!doctype html><html><head><script>app()</script></head><body></body></html>", "default-src 'none'", { toolInput: {} });

        expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("app()"));
        expect(html.indexOf("window.openai = openai")).toBeLessThan(html.indexOf("app()"));
    });

    it("처음 값에 </script> 가 있어도 문서를 깨지 않는다", () =>
    {
        const html = widgetDocument("<html><head></head></html>", "default-src 'none'", { toolInput: { title: "</script><script>alert(1)</script>" } });

        expect(html.match(/<\/script>/g)).toHaveLength(1);
    });
});
