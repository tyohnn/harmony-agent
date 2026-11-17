import { describe, expect, it } from "vitest";

import { SANDBOX_PROXY, sandboxDocument } from "./sandboxProxy";

const PARENT = "http://127.0.0.1:3871";
const OWN = "http://app--todo.sandbox.localhost:3871";

interface Sent
{
    readonly data: unknown;
    readonly target: string;
}

/** 프록시를 가짜 window 에서 실행한다. 부모와 안쪽 window 가 받은 메시지, 안쪽 문서에 쓴 텍스트, 메시지를 넣는 핸들을 돌려준다 */
const run = (allow = "") =>
{
    const toParent: Array<Sent> = [];
    const toInner: Array<Sent> = [];
    const written: Array<string> = [];
    const attributes: Record<string, string> = {};
    const listeners: Array<(event: { source: unknown; origin: string; data: unknown }) => void> = [];
    const parentWindow = { postMessage: (data: unknown, target: string) => toParent.push({ data, target }) };
    const innerWindow = { postMessage: (data: unknown, target: string) => toInner.push({ data, target }) };
    const iframe = {
        setAttribute: (key: string, value: string) =>
        {
            attributes[key] = value;
        },
        contentWindow: innerWindow,
        contentDocument: { open: () => undefined, write: (text: string) => written.push(text), close: () => undefined },
    };
    const win = { parent: parentWindow, location: { origin: OWN }, addEventListener: (_type: string, listener: (event: { source: unknown; origin: string; data: unknown }) => void) => listeners.push(listener) };
    const doc = { createElement: () => iframe, body: { appendChild: () => undefined } };

    new Function("window", "document", "parent", "allow", SANDBOX_PROXY)(win, doc, PARENT, allow);

    const fire = (source: unknown, origin: string, data: unknown) => listeners.forEach((listener) => listener({ source, origin, data }));

    return { toParent, toInner, written, attributes, fire, parentWindow, innerWindow };
};

const ready = (html: string) => ({ jsonrpc: "2.0", method: "ui/notifications/sandbox-resource-ready", params: { html } });

describe("샌드박스 프록시", () =>
{
    it("실행되면 부모의 출처로만 준비됐다고 알리고, 안쪽 iframe 에 sandbox 와 allow 를 준다", () =>
    {
        const { toParent, attributes } = run("camera");

        expect(toParent).toEqual([{ data: { jsonrpc: "2.0", method: "ui/notifications/sandbox-proxy-ready", params: {} }, target: PARENT }]);
        expect(attributes).toMatchObject({ sandbox: "allow-scripts allow-same-origin allow-forms", allow: "camera" });
    });

    it("화면의 HTML 은 부모가 처음 보낸 것 하나만 안쪽 문서에 쓴다. 다른 출처가 보낸 것과 두 번째 것은 버린다", () =>
    {
        const { written, fire, parentWindow } = run();

        fire(parentWindow, "http://evil.example", ready("<p>나쁜 화면</p>"));
        fire(parentWindow, PARENT, ready("<p>할 일</p>"));
        fire(parentWindow, PARENT, ready("<p>바꿔 넣기</p>"));

        expect(written).toEqual(["<p>할 일</p>"]);
    });

    it("부모의 메시지는 안쪽 window 에 제 출처로 건네고, 안쪽의 메시지는 부모에 부모의 출처로 건넨다. sandbox- 알림은 건네지 않는다", () =>
    {
        const { toParent, toInner, fire, parentWindow, innerWindow } = run();
        const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "x" } };

        fire(parentWindow, PARENT, { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: {} });
        fire(innerWindow, OWN, call);
        fire(innerWindow, OWN, { jsonrpc: "2.0", method: "ui/notifications/sandbox-proxy-ready", params: {} });
        fire(innerWindow, "null", call);

        expect(toInner).toEqual([{ data: { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: {} }, target: OWN }]);
        expect(toParent.slice(1)).toEqual([{ data: call, target: PARENT }]);
    });

    it("프록시 문서의 부모와 allow 는 텍스트 안의 </script> 로 문서를 깨지 못한다", () =>
    {
        expect(sandboxDocument("http://a.example</script><script>alert(1)", "")).not.toContain("</script><script>alert(1)");
    });
});
