import type { NewConnector } from "@os-playground/apps";
import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 개발자가 콘솔에서 맺은 커넥터의 OAuth 연결(B2). 전역 표라 테스트마다 커넥터 · 프로필을 새로 짓는다.
 *
 * ⚠ 잠금은 Postgres 에서 풀의 다른 연결로 걸리므로, 한 DB 로 두 잠금을 함께 걸어도 서버 둘이 거는 것과 같이 DB 의 잠금을 확인한다.
 */
const SEALED = "v1.1a2b3c4d.aXY.Y2lwaGVy";

const pause = async (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const connector = (name: string, publisherId: string): NewConnector => ({
    id: `conn_${name}`,
    slug: `s-${name}`,
    name: "할 일 카드",
    url: `https://${name}.example.com/mcp`,
    owner: { kind: "publisher", publisherId },
    auth: { type: "oauth" },
    status: "registered",
    now: "2026-11-09T01:00:00.000Z",
});

/** 프로필 하나와 그 프로필의 커넥터 하나 */
const owned = async (store: Store): Promise<{ readonly connectorId: string; readonly publisherId: string }> =>
{
    const publisherId = crypto.randomUUID();

    await store.savePublisher({ id: publisherId, userId: crypto.randomUUID(), displayName: "개발자", now: "2026-11-09T01:00:00.000Z" });

    const saved = await store.saveConnector(connector(crypto.randomUUID().slice(0, 8), publisherId));

    return { connectorId: saved.ok ? saved.connector.id : "", publisherId };
};

export const connectorConnectionContract = (ready: () => Promise<Store>): void =>
{
    it("커넥터의 연결은 커넥터 하나 · 프로필 하나에 한 줄이고, 다시 적으면 만든 때는 두고 받은 칸으로 바꾸며 봉인한 텍스트는 받은 그대로 돌려준다", async () =>
    {
        const store = await ready();
        const { connectorId, publisherId } = await owned(store);
        const pending = await store.saveConnectorConnection({ connectorId, publisherId, status: "pending", pending: SEALED, now: "2026-11-09T01:00:00.000Z" });

        expect(pending).toEqual({ connectorId, publisherId, status: "pending", pending: SEALED, createdAt: "2026-11-09T01:00:00.000Z", updatedAt: "2026-11-09T01:00:00.000Z" });

        const connected = await store.saveConnectorConnection({
            connectorId,
            publisherId,
            status: "connected",
            issuer: "http://127.0.0.1:3920/oauth",
            clientId: "client-1",
            resource: "https://x.example.com/mcp",
            scope: "cards.read",
            expiresAt: "2026-11-09T03:00:00.000Z",
            sealed: `${SEALED}.tokens`,
            now: "2026-11-09T02:00:00.000Z",
        });

        expect(connected).toMatchObject({ status: "connected", sealed: `${SEALED}.tokens`, createdAt: "2026-11-09T01:00:00.000Z", updatedAt: "2026-11-09T02:00:00.000Z" });
        expect(connected?.pending).toBeUndefined();
        expect(await store.getConnectorConnection(connectorId, publisherId)).toEqual(connected);
        expect(await store.getConnectorConnection(connectorId, crypto.randomUUID())).toBeUndefined();
        expect(await store.saveConnectorConnection({ connectorId: "conn_none", publisherId, status: "pending", now: "2026-11-09T01:00:00.000Z" })).toBeUndefined();
    });

    it("커넥터의 연결을 삭제하면 다시 없고, 커넥터를 삭제하면 그 연결도 함께 삭제된다", async () =>
    {
        const store = await ready();
        const first = await owned(store);
        const second = await owned(store);

        await store.saveConnectorConnection({ ...first, status: "connected", sealed: SEALED, now: "2026-11-09T01:00:00.000Z" });
        await store.saveConnectorConnection({ ...second, status: "connected", sealed: SEALED, now: "2026-11-09T01:00:00.000Z" });

        expect(await store.deleteConnectorConnection(first.connectorId, first.publisherId)).toBe(true);
        expect(await store.deleteConnectorConnection(first.connectorId, first.publisherId)).toBe(false);

        await store.deleteConnector(second.connectorId);

        expect(await store.getConnectorConnection(second.connectorId, second.publisherId)).toBeUndefined();
    });

    it("커넥터의 연결 잠금은 같은 줄에 겹쳐 걸리지 않고, 다른 줄은 기다리지 않는다", async () =>
    {
        const store = await ready();
        const { connectorId, publisherId } = await owned(store);
        const order: Array<string> = [];
        const first = store.lockConnectorConnection(connectorId, publisherId, async () =>
        {
            order.push("first:in");
            await pause(150);
            order.push("first:out");
        });

        await pause(20);

        const other = store.lockConnectorConnection(connectorId, crypto.randomUUID(), async () => order.push("other"));
        const second = store.lockConnectorConnection(connectorId, publisherId, async () => order.push("second"));

        await Promise.all([first, other, second]);

        expect(order.indexOf("second")).toBeGreaterThan(order.indexOf("first:out"));
        expect(order.indexOf("other")).toBeLessThan(order.indexOf("first:out"));
    });
};
