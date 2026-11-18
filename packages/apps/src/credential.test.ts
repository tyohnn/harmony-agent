import { describe, expect, it } from "vitest";

import { agentHolder, callChain, connectionView, credentialFits, fromLegacyScope, holderAgent, holderChain, holderPerson, noteShortfall, ownsConnection, personHolder, retiredKey, sealContext, shortfallAfterGrant, stepUpScope, validHolder, type AppCredential } from "./credential";

/**
 * 앱의 자격 증명 금고에서 화면이 보는 연결 상태. 봉인한 글은 화면에 나가지 않는다.
 */
const SERVER = "https://mcp.example.com/mcp";

const connected: AppCredential = {
    tenantId: "t",
    appId: "sample-todo",
    holder: "org",
    status: "connected",
    issuer: "https://auth.example.com",
    clientId: "c1",
    resource: SERVER,
    scope: "cards.read cards.write",
    expiresAt: "2026-11-05T10:00:00.000Z",
    sealed: "v1.abc.def.ghi",
    createdAt: "2026-11-05T09:00:00.000Z",
    updatedAt: "2026-11-05T09:00:00.000Z",
};

describe("연결 상태", () =>
{
    it("토큰이 없거나 흐름만 시작했으면 연결하지 않은 것이고, 토큰이 있으면 연결됨이며 봉인한 글은 싣지 않는다", () =>
    {
        expect(connectionView(undefined, SERVER)).toEqual({ state: "not-connected" });
        expect(connectionView({ ...connected, status: "pending", sealed: undefined, pending: "v1.x.y.z" }, SERVER)).toEqual({ state: "not-connected" });
        expect(connectionView(connected, SERVER)).toEqual({ state: "connected", scope: "cards.read cards.write", expiresAt: "2026-11-05T10:00:00.000Z" });
    });

    it("갱신이 거절되었으면 그 이유와 함께 다시 연결해야 한다", () =>
    {
        expect(connectionView({ ...connected, status: "needs-reconnect", reason: "revoked" }, SERVER)).toEqual({ state: "needs-reconnect", reason: "revoked", scope: "cards.read cards.write" });
    });

    it("앱의 서버 주소가 토큰의 자원 밖으로 바뀌면 다시 연결해야 하고, 그 토큰은 새 주소에 쓰지 않는다", () =>
    {
        expect(connectionView(connected, "https://other.example.com/mcp")).toEqual({ state: "needs-reconnect", reason: "server-changed", scope: "cards.read cards.write" });
        expect(credentialFits(connected, "https://other.example.com/mcp")).toBe(false);
        expect(credentialFits(connected, "https://mcp.example.com/mcp/")).toBe(true);
        expect(credentialFits({ resource: undefined }, SERVER)).toBe(false);
    });

    it("봉인의 문맥은 테넌트 · 앱 · 쓰임마다 다르다", () =>
    {
        expect(new Set([sealContext("t", "a", "tokens"), sealContext("t", "a", "pending"), sealContext("t", "b", "tokens"), sealContext("u", "a", "tokens")]).size).toBe(4);
    });

    it("봉인의 문맥은 주인마다 다르고, 조직 공개 줄은 주인을 싣기 전의 문맥 그대로다", () =>
    {
        expect(sealContext("t", "a", "tokens", "org")).toBe("os-playground/app-credential/t/a/tokens");
        expect(new Set([sealContext("t", "a", "tokens"), sealContext("t", "a", "tokens", "person:p1"), sealContext("t", "a", "tokens", "team:t1")]).size).toBe(3);
    });
});

describe("범위가 모자란 도구(2026-11-06 에 다시 정함)", () =>
{
    it("범위가 모자라다는 답을 받아도 연결됨 그대로이고, 연결 상태에 모자란 범위와 막힌 도구의 이름을 싣는다", () =>
    {
        const noted = { ...connected, scope: "cards.read", missingScope: "cards.write", blockedTools: [{ tool: "export_cards", scope: "cards.write" }] };

        expect(connectionView(noted, SERVER)).toEqual({ state: "connected", scope: "cards.read", expiresAt: "2026-11-05T10:00:00.000Z", missingScope: "cards.write", blockedTools: ["export_cards"] });
    });

    it("도전의 범위 가운데 받지 못한 것을 모자란 범위에 더하고, 도구 이름을 주면 그 도구만 막으며 같은 도구는 한 줄로 바꿔 적는다", () =>
    {
        const first = noteShortfall({ scope: "cards.read" }, { scope: "cards.read cards.write", tool: "export_cards" });

        expect(first).toEqual({ missingScope: "cards.write", blockedTools: [{ tool: "export_cards", scope: "cards.write" }] });
        expect(noteShortfall({ scope: "cards.read", ...first }, { scope: "cards.admin" })).toEqual({ missingScope: "cards.write cards.admin", blockedTools: [{ tool: "export_cards", scope: "cards.write" }] });
        expect(noteShortfall({ scope: "cards.read", ...first }, { tool: "export_cards" })).toEqual({ missingScope: "cards.write", blockedTools: [{ tool: "export_cards" }] });
    });

    it("다시 인가해 새 범위를 받으면 담긴 모자람과 막힌 도구를 삭제하고, 갱신은 받은 범위가 담은 도구만 푼다", () =>
    {
        const noted = { missingScope: "cards.write cards.admin", blockedTools: [{ tool: "export_cards", scope: "cards.write" }, { tool: "purge" }] };

        expect(shortfallAfterGrant(noted, "cards.read cards.write", true)).toEqual({ missingScope: "cards.admin" });
        expect(shortfallAfterGrant(noted, "cards.read cards.write", false)).toEqual({ missingScope: "cards.admin", blockedTools: [{ tool: "purge" }] });
        expect(shortfallAfterGrant(noted, "cards.read", false)).toEqual(noted);
    });

    it("다시 정하기 전의 「다시 연결(scope)」 줄은 연결됨으로, 더 필요하던 범위는 받은 범위와의 차이로 읽는다", () =>
    {
        const legacy = { ...connected, status: "needs-reconnect" as const, reason: "scope" as const, scope: "cards.read", requiredScope: "cards.read cards.write" };

        expect(fromLegacyScope(legacy)).toEqual({ ...connected, scope: "cards.read", missingScope: "cards.write" });
        expect(fromLegacyScope({ ...connected, status: "needs-reconnect", reason: "revoked" })).toEqual({ ...connected, status: "needs-reconnect", reason: "revoked" });
    });

    it("권한 더 받기는 받은 범위와 모자란 범위를 합쳐 청한다", () =>
    {
        expect(stepUpScope({ scope: "cards.read offline_access", missingScope: "cards.write" })).toBe("cards.read offline_access cards.write");
        expect(stepUpScope(undefined)).toBeUndefined();
    });
});

describe("자격 증명의 주인", () =>
{
    it("주인은 조직 공개 · 팀 · 프로젝트 · 사람 · 배포의 에이전트 계정의 키만 받는다", () =>
    {
        expect(["org", "team:t1", "project:p1", "person:u1", "agent:d1"].every(validHolder)).toBe(true);
        expect(["", "me", "team:", "person:a:b", "person:a/b", "org:1", "user:u1", "agent:"].some(validHolder)).toBe(false);
        expect(holderPerson(personHolder("u1"))).toBe("u1");
        expect(holderPerson("team:t1")).toBeUndefined();
        expect(holderAgent(agentHolder("d1"))).toBe("d1");
        expect(holderAgent("person:d1")).toBeUndefined();
    });

    it("부름은 주인의 줄을 먼저 보고 없으면 조직 공개 줄을 보며, 조직 공개 청중은 조직 공개 줄만 본다", () =>
    {
        expect(holderChain("person:u1")).toEqual(["person:u1", "org"]);
        expect(holderChain("team:t1")).toEqual(["team:t1", "org"]);
        expect(holderChain("org")).toEqual(["org"]);
    });

    it("배포가 채널 · 조직의 자리에서 호출하면 그 배포의 에이전트 계정을 먼저 보고, DM 에서는 에이전트 계정을 보지 않는다", () =>
    {
        expect(callChain("team:t1", "d1")).toEqual(["agent:d1", "team:t1", "org"]);
        expect(callChain("org", "d1")).toEqual(["agent:d1", "org"]);
        expect(callChain("person:u1", "d1")).toEqual(["person:u1", "org"]);
        expect(callChain("team:t1")).toEqual(["team:t1", "org"]);
    });

    it("에이전트 계정의 줄은 등록이 서 있으면 연결됨이고, 앱이 등록을 삭제했으면 다시 등록해야 한다", () =>
    {
        const agent: AppCredential = { tenantId: "t", appId: "cards", holder: "agent:d1", kind: "agent", status: "connected", resource: SERVER, clientId: "agent-1", sealed: "v1.k.i.c", createdAt: connected.createdAt, updatedAt: connected.updatedAt };

        expect(connectionView(agent, SERVER)).toEqual({ state: "connected" });
        expect(connectionView({ ...agent, scope: "cards.read" }, SERVER)).toEqual({ state: "connected", scope: "cards.read" });
        expect(connectionView({ ...agent, status: "needs-reconnect", reason: "revoked" }, SERVER)).toEqual({ state: "needs-reconnect", reason: "revoked" });
    });
});

describe("옛 API 키로 맺은 자격 증명(2026-11-18 에 걷었다)", () =>
{
    const token: AppCredential = { tenantId: "t", appId: "linear", holder: "org", kind: "token", status: "connected", resource: SERVER, sealed: "v1.k.i.c", createdAt: connected.createdAt, updatedAt: connected.updatedAt };

    it("키로 맺은 줄은 연결됨이 아니라 「다시 연결」이고 이유는 key-retired 다. 사람이 로그인으로 다시 잇는다", () =>
    {
        expect(connectionView(token, SERVER)).toEqual({ state: "needs-reconnect", reason: "key-retired" });
        expect(retiredKey(token)).toBe(true);
        expect(retiredKey(connected)).toBe(false);
    });

    it("서버 주소가 바뀌었거나 이미 다시 연결로 적힌 키의 줄도 key-retired 다. 주소를 바꿔도 키로는 다시 잇지 못한다", () =>
    {
        expect(connectionView(token, "https://other.example.com/mcp")).toEqual({ state: "needs-reconnect", reason: "key-retired" });
        expect(connectionView({ ...token, status: "needs-reconnect", reason: "unreadable" }, SERVER)).toEqual({ state: "needs-reconnect", reason: "key-retired" });
    });

    it("흐름만 시작한 줄과 봉인한 글이 없는 줄은 키의 줄이어도 연결하지 않은 것이다", () =>
    {
        const { sealed: _sealed, ...unsealed } = token;

        expect(connectionView(unsealed, SERVER)).toEqual({ state: "not-connected" });
        expect(connectionView({ ...token, status: "pending" }, SERVER)).toEqual({ state: "not-connected" });
    });
});

describe("연결을 다루는 사람", () =>
{
    it("조직 · 배포의 연결은 누구나 다룬다", () =>
    {
        expect(ownsConnection({ agent: false, holderPerson: undefined }, undefined, false)).toBe(true);
    });

    it("사람의 연결은 그 사람만 다룬다", () =>
    {
        expect(ownsConnection({ agent: false, holderPerson: "user_a" }, "user_a", false)).toBe(true);
        expect(ownsConnection({ agent: false, holderPerson: "user_a" }, "user_b", true)).toBe(false);
        expect(ownsConnection({ agent: false, holderPerson: "user_a" }, undefined, false)).toBe(false);
    });

    it("에이전트 계정의 연결은 에이전트를 등록할 수 있는 사람만 다룬다", () =>
    {
        expect(ownsConnection({ agent: true, holderPerson: undefined }, "user_a", true)).toBe(true);
        expect(ownsConnection({ agent: true, holderPerson: undefined }, "user_a", false)).toBe(false);
        expect(ownsConnection({ agent: true, holderPerson: undefined }, undefined, true)).toBe(false);
    });
});
