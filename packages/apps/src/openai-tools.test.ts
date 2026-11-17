import { describe, expect, it } from "vitest";

import { callHints, oauthScopesOf, profileToolOf, protectedByTools, readProfile, resultChallenge, securitySchemesOf, toolAccess, userLocationOf, withWidgetSession, WIDGET_SESSION_META } from "./openai-tools";

describe("도구의 인증 방식(securitySchemes)", () =>
{
    it("도구 설명의 securitySchemes 를 읽고, 없으면 _meta 의 같은 이름(뒤 호환 거울)을 읽는다", () =>
    {
        expect(securitySchemesOf({ securitySchemes: [{ type: "oauth2", scopes: ["docs.write"] }] })).toEqual({ noauth: false, oauth2: ["docs.write"] });
        expect(securitySchemesOf({ meta: { securitySchemes: [{ type: "noauth" }, { type: "oauth2", scopes: ["search.read"] }] } })).toEqual({ noauth: true, oauth2: ["search.read"] });
        expect(securitySchemesOf({ meta: { securitySchemes: [{ type: "noauth" }] } })).toEqual({ noauth: true });
    });

    it("적지 않았거나 모르는 방식뿐이면 도구는 서버의 기본을 따른다(undefined)", () =>
    {
        expect(securitySchemesOf({})).toBeUndefined();
        expect(securitySchemesOf({ meta: { securitySchemes: [{ type: "apiKey" }] } })).toBeUndefined();
        expect(securitySchemesOf({ securitySchemes: "oauth2" })).toBeUndefined();
    });

    it("연결하지 않은 앱의 oauth2 만 적은 도구는 연결부터 해야 하고, noauth 를 함께 적은 도구는 연결 없이 호출한다", () =>
    {
        expect(toolAccess({ noauth: false, oauth2: ["cards.write"] }, { connected: false })).toBe("connect");
        expect(toolAccess({ noauth: true, oauth2: ["cards.read"] }, { connected: false })).toBe("open");
        expect(toolAccess({ noauth: true }, { connected: false })).toBe("open");
        expect(toolAccess(undefined, { connected: false })).toBe("open");
    });

    it("연결한 앱이라도 받은 범위가 도구의 범위를 담지 못하면 단계 업로드(scope)로 잇는다", () =>
    {
        expect(toolAccess({ noauth: false, oauth2: ["cards.write"] }, { connected: true, scope: "cards.read" })).toBe("scope");
        expect(toolAccess({ noauth: false, oauth2: ["cards.write"] }, { connected: true, scope: "cards.read cards.write" })).toBe("open");
        expect(toolAccess({ noauth: false, oauth2: [] }, { connected: true })).toBe("open");
    });

    it("범위를 적지 않았는데 403 을 받아 막힌 도구는 그 도구만 단계 업로드이고, 같은 연결의 다른 도구는 그대로 호출한다", () =>
    {
        const connection = { connected: true, scope: "cards.read", blockedTools: ["export_cards"] };

        expect(toolAccess(undefined, connection, "export_cards")).toBe("scope");
        expect(toolAccess(undefined, connection, "read_conversation")).toBe("open");
        expect(toolAccess({ noauth: false, oauth2: ["cards.read"] }, connection, "whoami")).toBe("open");
        expect(toolAccess(undefined, { ...connection, connected: false }, "export_cards")).toBe("open");
    });

    it("noauth 를 함께 적은 도구는 범위가 모자라도 호출한다(서버가 익명으로 받는 몫을 한다)", () =>
    {
        expect(toolAccess({ noauth: true, oauth2: ["cards.write"] }, { connected: true, scope: "cards.read" })).toBe("open");
    });

    it("도구들이 청하는 oauth2 범위를 겹치지 않게 모으고, 하나라도 oauth2 를 적었으면 지켜지는 앱이다", () =>
    {
        const tools = [{ securitySchemes: [{ type: "noauth" }] }, { securitySchemes: [{ type: "oauth2", scopes: ["cards.read"] }] }, { meta: { securitySchemes: [{ type: "oauth2", scopes: ["cards.read", "cards.write"] }] } }];

        expect(oauthScopesOf(tools)).toBe("cards.read cards.write");
        expect(protectedByTools(tools)).toBe(true);
        expect(protectedByTools([{ securitySchemes: [{ type: "noauth" }] }, {}])).toBe(false);
        expect(oauthScopesOf([{}])).toBeUndefined();
    });
});

describe("도구 결과의 도전(mcp/www_authenticate)", () =>
{
    it("오류 결과의 _meta 에 담긴 WWW-Authenticate 도전(텍스트 하나나 배열)에서 첫 Bearer 도전을 읽는다", () =>
    {
        const challenge = "Bearer resource_metadata=\"https://app.example/.well-known/oauth-protected-resource\", error=\"insufficient_scope\", error_description=\"You need to login to continue\", scope=\"files:read\"";

        expect(resultChallenge({ isError: true, content: [], _meta: { "mcp/www_authenticate": [challenge] } })).toEqual({
            resourceMetadata: "https://app.example/.well-known/oauth-protected-resource",
            error: "insufficient_scope",
            errorDescription: "You need to login to continue",
            scope: "files:read",
        });
        expect(resultChallenge({ isError: true, _meta: { "mcp/www_authenticate": "Bearer error=\"invalid_token\"" } })).toEqual({ error: "invalid_token" });
    });

    it("오류가 아닌 결과와 Bearer 가 없는 도전은 OAuth 를 실행하지 않는다", () =>
    {
        expect(resultChallenge({ content: [], _meta: { "mcp/www_authenticate": "Bearer error=\"invalid_token\"" } })).toBeUndefined();
        expect(resultChallenge({ isError: true, _meta: { "mcp/www_authenticate": ["Basic realm=\"x\""] } })).toBeUndefined();
        expect(resultChallenge({ isError: true })).toBeUndefined();
        expect(resultChallenge("오류")).toBeUndefined();
    });
});

describe("화면 하나의 번호(openai/widgetSessionId)", () =>
{
    it("도구 결과의 _meta 에 화면 번호를 더하고 앱이 적은 _meta 는 둔다", () =>
    {
        expect(withWidgetSession({ content: [], _meta: { "sample/size": 1 } }, "ws_1")).toEqual({ content: [], _meta: { "sample/size": 1, [WIDGET_SESSION_META]: "ws_1" } });
        expect(withWidgetSession({ content: [] }, "ws_1")).toEqual({ content: [], _meta: { [WIDGET_SESSION_META]: "ws_1" } });
    });

    it("결과가 객체가 아니면 그대로 돌려준다", () =>
    {
        expect(withWidgetSession("텍스트", "ws_1")).toBe("텍스트");
    });
});

describe("연결한 계정(openai/profile)", () =>
{
    it("openai/profile 이 true 이고 읽기 전용인 도구를 찾고, 문자열 · 거짓 · 쓰는 도구는 선택하지 않는다", () =>
    {
        const tools = [
            { name: "write_profile", meta: { "openai/profile": true }, annotations: { readOnlyHint: false } },
            { name: "loose", meta: { "openai/profile": "true" }, annotations: { readOnlyHint: true } },
            { name: "whoami", meta: { "openai/profile": true }, annotations: { readOnlyHint: true } },
        ];

        expect(profileToolOf(tools)?.name).toBe("whoami");
        expect(profileToolOf([{ name: "x", meta: {} }])).toBeUndefined();
    });

    it("답의 structuredContent 에서 비지 않은 id 와 이름 · 이메일 · 별명을 읽고, 보일 이름은 이름 → 별명 → 이메일 → id 턴이다", () =>
    {
        expect(readProfile({ structuredContent: { id: "u1", name: "김하나", email: "a@example.com" } })).toEqual({ id: "u1", name: "김하나", email: "a@example.com", label: "김하나" });
        expect(readProfile({ structuredContent: { id: "u1", email: "a@example.com" } })?.label).toBe("a@example.com");
        expect(readProfile({ structuredContent: { id: "u1" } })?.label).toBe("u1");
    });

    it("id 가 없거나 비었거나 오류 결과면 계정을 모른다", () =>
    {
        expect(readProfile({ structuredContent: { name: "김하나" } })).toBeUndefined();
        expect(readProfile({ structuredContent: { id: "" } })).toBeUndefined();
        expect(readProfile({ isError: true, structuredContent: { id: "u1" } })).toBeUndefined();
    });
});

describe("도구 호출에 담는 힌트", () =>
{
    it("가명 · 세션 · 지역을 openai/ 이름의 _meta 칸으로 옮기고, 없는 값은 담지 않는다", () =>
    {
        expect(callHints({ subject: "s1", organization: "o1", session: "c1", userLocation: { timezone: "Asia/Seoul", country: "KR" } })).toEqual({
            "openai/subject": "s1",
            "openai/organization": "o1",
            "openai/session": "c1",
            "openai/userLocation": { timezone: "Asia/Seoul", country: "KR" },
        });
        expect(callHints({ subject: "s1" })).toEqual({ "openai/subject": "s1" });
    });

    it("사람의 지역은 좌표 없이 시간대와 locale 의 나라만 담는다", () =>
    {
        expect(userLocationOf("ko-KR", "Asia/Seoul")).toEqual({ timezone: "Asia/Seoul", country: "KR" });
        expect(userLocationOf("en", "Europe/Paris")).toEqual({ timezone: "Europe/Paris" });
        expect(userLocationOf("zh-Hant-TW", undefined)).toEqual({ country: "TW" });
        expect(userLocationOf(undefined, undefined)).toBeUndefined();
    });

    it("시간대 이름이 IANA 꼴이 아니면 버린다", () =>
    {
        expect(userLocationOf("ko-KR", "Asia/Seoul; drop")).toEqual({ country: "KR" });
    });
});
