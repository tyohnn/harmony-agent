import { describe, expect, it } from "vitest";

import { allowOf, labelOfHost, mergeResourceMeta, permissionsOf, prefersBorderOf, resourceReady, sandboxLabel, sandboxOrigin, sandboxSuffix, VIEW_SANDBOX, widgetDomainOf } from "./sandbox";

describe("화면의 출처", () =>
{
    it("앱이 자기 출처를 적지 않으면 앱 번호로 지은 이름(app--<번호>)을 받는다. 앱 번호에는 하이픈 둘이 없어서 다른 앱과 겹치지 않는다", () =>
    {
        expect(sandboxLabel("sample-todo", undefined)).toBe("app--sample-todo");
        expect(sandboxLabel("sample-todo", { ui: { prefersBorder: true } })).toBe("app--sample-todo");
    });

    it("ui.domain 을 먼저 읽고, 없으면 ChatGPT 의 openai/widgetDomain 을 읽어 그 주소의 점을 하이픈으로 바꾼 이름을 준다", () =>
    {
        expect(widgetDomainOf({ ui: { domain: "https://todo.example.com" }, "openai/widgetDomain": "https://other.example.com" })).toBe("https://todo.example.com");
        expect(sandboxLabel("sample-todo", { ui: { domain: "https://todo.example.com" } })).toBe("todo-example-com--sample-todo");
        expect(sandboxLabel("sample-todo", { "openai/widgetDomain": "https://www.example.com:8443" })).toBe("www-example-com--sample-todo");
        expect(sandboxLabel("sample-todo", { ui: { domain: "a904794854a047f6.claudemcpcontent.com" } })).toBe("a904794854a047f6-claudemcpcontent-com--sample-todo");
    });

    it("하이픈 둘이 든 이름이나 DNS 이름이 될 수 없는 출처는 버리고 앱 번호의 이름을 쓴다. 다른 앱의 기본 이름을 빌리지 못한다", () =>
    {
        expect(sandboxLabel("sample-todo", { ui: { domain: "https://app--other.example.com" } })).toBe("app--sample-todo");
        expect(sandboxLabel("sample-todo", { ui: { domain: "https://exa mple.com" } })).toBe("app--sample-todo");
        expect(sandboxLabel("sample-todo", { ui: { domain: `https://${"a".repeat(70)}.com` } })).toBe("app--sample-todo");
        expect(sandboxLabel("sample-todo", { ui: { domain: 42 } })).toBe("app--sample-todo");
    });

    it("두 앱이 같은 ui.domain 을 적어도 이름은 앱 번호로 갈린다. 악의적인 앱이 다른 앱의 출처를 빌리지 못한다", () =>
    {
        const meta = { ui: { domain: "https://todo.example.com" } };

        expect(sandboxLabel("sample-todo", meta)).not.toBe(sandboxLabel("evil-app", meta));
        expect(sandboxLabel("evil-app", meta)).toBe("todo-example-com--evil-app");
    });

    it("출처의 프레임에 이름과 포트를 넣어 화면의 출처를 짓고, 프레임에서 화면 출처들의 공통 꼬리를 읽는다", () =>
    {
        expect(sandboxOrigin("http://{label}.sandbox.localhost:{port}", "app--sample-todo", "3871")).toBe("http://app--sample-todo.sandbox.localhost:3871");
        expect(sandboxOrigin("https://{label}.usercontent.example.com", "todo-example-com", "443")).toBe("https://todo-example-com.usercontent.example.com");
        expect(sandboxSuffix("http://{label}.sandbox.localhost:{port}")).toBe("sandbox.localhost");
        expect(sandboxSuffix("https://{label}.usercontent.example.com")).toBe("usercontent.example.com");
    });

    it("요청의 Host 가 화면 출처의 꼬리 아래 이름 하나일 때만 그 이름을 돌려준다", () =>
    {
        expect(labelOfHost("app--sample-todo.sandbox.localhost:3871", "sandbox.localhost")).toBe("app--sample-todo");
        expect(labelOfHost("127.0.0.1:3871", "sandbox.localhost")).toBeUndefined();
        expect(labelOfHost("a.b.sandbox.localhost:3871", "sandbox.localhost")).toBeUndefined();
        expect(labelOfHost("sandbox.localhost:3871", "sandbox.localhost")).toBeUndefined();
        expect(labelOfHost("evilsandbox.localhost", "sandbox.localhost")).toBeUndefined();
    });

    it("ui.permissions 를 iframe 의 allow 로 옮긴다. 모르는 권한은 버린다", () =>
    {
        const meta = { ui: { permissions: { camera: {}, clipboardWrite: {}, usb: {} } } };

        expect(permissionsOf(meta)).toEqual({ camera: {}, clipboardWrite: {} });
        expect(allowOf(meta)).toBe("camera; clipboard-write");
        expect(allowOf(undefined)).toBe("");
    });

    it("테두리는 ui.prefersBorder 를 먼저 보고, 없으면 ChatGPT 의 openai/widgetPrefersBorder 를 본다. 둘 다 없으면 정하지 않는다", () =>
    {
        expect(prefersBorderOf({ ui: { prefersBorder: false }, "openai/widgetPrefersBorder": true })).toBe(false);
        expect(prefersBorderOf({ "openai/widgetPrefersBorder": true })).toBe(true);
        expect(prefersBorderOf({})).toBeUndefined();
    });

    it("리소스를 읽은 답의 _meta.ui 가 목록(resources/list)의 _meta.ui 보다 앞선다. 읽은 답에 없으면 목록의 것을 쓴다", () =>
    {
        const listing = { ui: { csp: { connectDomains: ["https://a.example.com"] }, prefersBorder: true }, "openai/widgetDescription": "목록의 설명" };

        expect(mergeResourceMeta(listing, { ui: { prefersBorder: false } })).toEqual({ ui: { prefersBorder: false }, "openai/widgetDescription": "목록의 설명" });
        expect(mergeResourceMeta(listing, undefined)).toEqual(listing);
        expect(mergeResourceMeta(undefined, { ui: { domain: "x" } })).toEqual({ ui: { domain: "x" } });
    });

    it("샌드박스 프록시에 보내는 리소스 알림은 HTML 과 안쪽 iframe 의 sandbox · 권한을 담는다", () =>
    {
        expect(resourceReady("<p>hi</p>", { camera: {} })).toEqual({
            jsonrpc: "2.0",
            method: "ui/notifications/sandbox-resource-ready",
            params: { html: "<p>hi</p>", sandbox: VIEW_SANDBOX, permissions: { camera: {} } },
        });
        expect(VIEW_SANDBOX).toBe("allow-scripts allow-same-origin allow-forms");
    });
});
