import { describe, expect, it } from "vitest";

import { connectionView, credentialFits, sealContext, type AppCredential } from "./credential";

/**
 * 앱의 자격 증명 금고에서 화면이 보는 연결 상태. 봉인한 글은 화면에 나가지 않는다.
 */
const SERVER = "https://mcp.example.com/mcp";

const connected: AppCredential = {
    tenantId: "t",
    appId: "sample-todo",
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
});

describe("키를 넣은 자격 증명(7c-1)", () =>
{
    it("token 종류의 연결 상태는 끝나는 때와 범위 없이 연결됨이고 방식이 api_key 다", () =>
    {
        const token: AppCredential = { tenantId: "t", appId: "linear", kind: "token", status: "connected", resource: SERVER, sealed: "v1.k.i.c", createdAt: connected.createdAt, updatedAt: connected.updatedAt };

        expect(connectionView(token, SERVER)).toEqual({ state: "connected", method: "api_key" });
    });

    it("token 종류도 서버 주소가 키를 넣은 자원 밖으로 바뀌면 다시 연결해야 한다", () =>
    {
        const token: AppCredential = { tenantId: "t", appId: "linear", kind: "token", status: "connected", resource: SERVER, sealed: "v1.k.i.c", createdAt: connected.createdAt, updatedAt: connected.updatedAt };

        expect(connectionView(token, "https://other.example.com/mcp")).toEqual({ state: "needs-reconnect", reason: "server-changed" });
    });
});
