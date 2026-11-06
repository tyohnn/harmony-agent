import { describe, expect, it } from "vitest";

import { agentHolder, callChain, connectionView, credentialFits, holderAgent, holderChain, holderPerson, personHolder, sealContext, validHolder, type AppCredential } from "./credential";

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

    it("갱신이 거절되었으면 그 까닭과 함께 다시 연결해야 한다", () =>
    {
        expect(connectionView({ ...connected, status: "needs-reconnect", reason: "revoked" }, SERVER)).toEqual({ state: "needs-reconnect", reason: "revoked", scope: "cards.read cards.write" });
    });

    it("서버가 더 필요하다고 한 범위를 받은 범위가 담지 못하면 다시 연결해야 한다", () =>
    {
        expect(connectionView({ ...connected, scope: "cards.read", requiredScope: "cards.read cards.write" }, SERVER)).toEqual({ state: "needs-reconnect", reason: "scope", scope: "cards.read" });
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

describe("자격 증명의 주인", () =>
{
    it("주인은 조직 공개 · 팀 · 프로젝트 · 사람 · 배포의 에이전트 계정의 열쇠만 받는다", () =>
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

    it("배포가 채널 · 조직의 자리에서 부르면 그 배포의 에이전트 계정을 먼저 보고, DM 에서는 에이전트 계정을 보지 않는다", () =>
    {
        expect(callChain("team:t1", "d1")).toEqual(["agent:d1", "team:t1", "org"]);
        expect(callChain("org", "d1")).toEqual(["agent:d1", "org"]);
        expect(callChain("person:u1", "d1")).toEqual(["person:u1", "org"]);
        expect(callChain("team:t1")).toEqual(["team:t1", "org"]);
    });

    it("에이전트 계정의 줄은 등록이 서 있으면 연결됨이고, 앱이 등록을 지웠으면 다시 등록해야 한다", () =>
    {
        const agent: AppCredential = { tenantId: "t", appId: "cards", holder: "agent:d1", kind: "agent", status: "connected", resource: SERVER, clientId: "agent-1", sealed: "v1.k.i.c", createdAt: connected.createdAt, updatedAt: connected.updatedAt };

        expect(connectionView(agent, SERVER)).toEqual({ state: "connected" });
        expect(connectionView({ ...agent, scope: "cards.read" }, SERVER)).toEqual({ state: "connected", scope: "cards.read" });
        expect(connectionView({ ...agent, status: "needs-reconnect", reason: "revoked" }, SERVER)).toEqual({ state: "needs-reconnect", reason: "revoked" });
    });
});

describe("키를 넣은 자격 증명(7c-1)", () =>
{
    it("token 종류의 연결 상태는 끝나는 때와 범위 없이 연결됨이고 방식이 api_key 다", () =>
    {
        const token: AppCredential = { tenantId: "t", appId: "linear", holder: "org", kind: "token", status: "connected", resource: SERVER, sealed: "v1.k.i.c", createdAt: connected.createdAt, updatedAt: connected.updatedAt };

        expect(connectionView(token, SERVER)).toEqual({ state: "connected", method: "api_key" });
    });

    it("token 종류도 서버 주소가 키를 넣은 자원 밖으로 바뀌면 다시 연결해야 한다", () =>
    {
        const token: AppCredential = { tenantId: "t", appId: "linear", holder: "org", kind: "token", status: "connected", resource: SERVER, sealed: "v1.k.i.c", createdAt: connected.createdAt, updatedAt: connected.updatedAt };

        expect(connectionView(token, "https://other.example.com/mcp")).toEqual({ state: "needs-reconnect", reason: "server-changed" });
    });
});
