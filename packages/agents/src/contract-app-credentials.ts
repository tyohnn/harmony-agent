import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 앱의 자격 증명 금고(7b-2). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 봉인한 글은 DB 가 풀지 않는다. 계약은 받은 글을 그대로 돌려주는지만 잰다. 봉인과 풀기는 커널의 몫이다.
 * ⚠ 잠금(`lockAppCredential`)은 토큰 갱신이 서버 여럿에서 겹치지 않게 하는 자리다. Postgres 는 잠금마다 풀의 다른 연결을 쓰므로, 한 DB 로
 *    두 잠금을 함께 걸어도 서버 둘이 거는 것과 같이 DB 의 잠금을 잰다.
 */
const SEALED = "v1.1a2b3c4d.aXY.Y2lwaGVy";

/** 앞선 잠금이 들어간 뒤 뒤의 잠금이 들어오지 않았음을 볼 만큼 기다린다 */
const HOLD_MS = 150;

const pause = async (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const until = async (check: () => boolean): Promise<void> =>
{
    for (let tries = 0; tries < 200 && !check(); tries += 1)
    {
        await pause(10);
    }
};

export const appCredentialContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("앱의 자격 증명은 테넌트 하나 · 앱 하나 · 주인 하나에 한 줄이고, 다시 적으면 만든 때는 두고 받은 칸으로 바꾸며 봉인한 글은 받은 그대로 돌려준다", async () =>
    {
        const store = await ready();
        const pending = await store.saveAppCredential(A, { appId: "sample-todo", holder: "person:u1", status: "pending", pending: SEALED, now: "2026-11-05T01:00:00.000Z" });

        expect(pending).toEqual({ tenantId: A, appId: "sample-todo", holder: "person:u1", status: "pending", pending: SEALED, createdAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T01:00:00.000Z" });

        const connected = await store.saveAppCredential(A, {
            appId: "sample-todo",
            holder: "person:u1",
            status: "connected",
            issuer: "http://127.0.0.1:3920/oauth",
            clientId: "client-1",
            resource: "http://127.0.0.1:3920/secure/mcp",
            scope: "cards.read cards.write",
            expiresAt: "2026-11-05T03:00:00.000Z",
            sealed: `${SEALED}.tokens`,
            now: "2026-11-05T02:00:00.000Z",
        });

        expect(connected).toEqual({
            tenantId: A,
            appId: "sample-todo",
            holder: "person:u1",
            status: "connected",
            issuer: "http://127.0.0.1:3920/oauth",
            clientId: "client-1",
            resource: "http://127.0.0.1:3920/secure/mcp",
            scope: "cards.read cards.write",
            expiresAt: "2026-11-05T03:00:00.000Z",
            sealed: `${SEALED}.tokens`,
            createdAt: "2026-11-05T01:00:00.000Z",
            updatedAt: "2026-11-05T02:00:00.000Z",
        });
        expect(await store.getAppCredential(A, "sample-todo", "person:u1")).toEqual(connected);
    });

    it("다시 연결해야 하는 이유를 적고, 받지 않은 칸은 비운다", async () =>
    {
        const store = await ready();

        await store.saveAppCredential(A, { appId: "sample-todo", holder: "person:u1", status: "connected", scope: "cards.read", expiresAt: "2026-11-05T03:00:00.000Z", sealed: SEALED, pending: SEALED, now: "2026-11-05T01:00:00.000Z" });

        const marked = await store.saveAppCredential(A, { appId: "sample-todo", holder: "person:u1", status: "needs-reconnect", reason: "revoked", scope: "cards.read", sealed: SEALED, now: "2026-11-05T02:00:00.000Z" });

        expect(marked).toEqual({ tenantId: A, appId: "sample-todo", holder: "person:u1", status: "needs-reconnect", reason: "revoked", scope: "cards.read", sealed: SEALED, createdAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T02:00:00.000Z" });
        expect(await store.getAppCredential(A, "sample-todo", "person:u1")).toEqual(marked);
    });

    it("범위가 모자란 연결은 연결됨 그대로 모자란 범위와 막힌 도구를 적고, 막힌 도구를 비워 적으면 그 칸이 없어진다", async () =>
    {
        const store = await ready();
        const noted = await store.saveAppCredential(A, {
            appId: "sample-todo",
            holder: "person:u1",
            status: "connected",
            scope: "cards.read",
            missingScope: "cards.write",
            blockedTools: [{ tool: "export_cards", scope: "cards.write" }, { tool: "purge" }],
            sealed: SEALED,
            now: "2026-11-05T01:00:00.000Z",
        });

        expect(noted).toEqual({
            tenantId: A,
            appId: "sample-todo",
            holder: "person:u1",
            status: "connected",
            scope: "cards.read",
            missingScope: "cards.write",
            blockedTools: [{ tool: "export_cards", scope: "cards.write" }, { tool: "purge" }],
            sealed: SEALED,
            createdAt: "2026-11-05T01:00:00.000Z",
            updatedAt: "2026-11-05T01:00:00.000Z",
        });
        expect(await store.getAppCredential(A, "sample-todo", "person:u1")).toEqual(noted);

        const cleared = await store.saveAppCredential(A, { appId: "sample-todo", holder: "person:u1", status: "connected", scope: "cards.read cards.write", blockedTools: [], sealed: SEALED, now: "2026-11-05T02:00:00.000Z" });

        expect(cleared).not.toHaveProperty("missingScope");
        expect(cleared).not.toHaveProperty("blockedTools");
    });

    it("자격 증명의 목록은 그 테넌트의 것만 앱 번호 차례로 주고, 삭제한 줄은 다시 읽히지 않는다", async () =>
    {
        const store = await ready();

        await store.saveAppCredential(A, { appId: "zeta", holder: "person:u1", status: "pending", now: "2026-11-05T01:00:00.000Z" });
        await store.saveAppCredential(A, { appId: "alpha", holder: "person:u1", status: "connected", sealed: SEALED, now: "2026-11-05T02:00:00.000Z" });
        await store.saveAppCredential(B, { appId: "beta", holder: "person:u1", status: "connected", sealed: SEALED, now: "2026-11-05T03:00:00.000Z" });

        expect((await store.listAppCredentials(A)).map((row) => row.appId)).toEqual(["alpha", "zeta"]);
        expect(await store.deleteAppCredential(A, "alpha", "person:u1")).toBe(true);
        expect(await store.deleteAppCredential(A, "alpha", "person:u1")).toBe(false);
        expect(await store.getAppCredential(A, "alpha", "person:u1")).toBeUndefined();
        expect((await store.listAppCredentials(A)).map((row) => row.appId)).toEqual(["zeta"]);
    });

    it("자격 증명의 잠금은 테넌트 하나 · 앱 하나에 하나씩만 들이고, 기다린 쪽은 앞선 쪽이 적은 줄을 읽는다(갱신을 동시에 두 번 호출해도 겹치지 않는다)", async () =>
    {
        const store = await ready();
        const order: Array<string> = [];
        let release = (): void => undefined;
        const gate = new Promise<void>((resolve) =>
        {
            release = resolve;
        });

        await store.saveAppCredential(A, { appId: "sample-todo", holder: "person:u1", status: "connected", sealed: `${SEALED}.old`, now: "2026-11-05T01:00:00.000Z" });

        const first = store.lockAppCredential(A, "sample-todo", "person:u1", async () =>
        {
            order.push("first:in");
            await gate;
            await store.saveAppCredential(A, { appId: "sample-todo", holder: "person:u1", status: "connected", sealed: `${SEALED}.new`, now: "2026-11-05T02:00:00.000Z" });
            order.push("first:out");

            return "first";
        });

        await until(() => order.includes("first:in"));

        const second = store.lockAppCredential(A, "sample-todo", "person:u1", async () =>
        {
            order.push("second:in");

            return (await store.getAppCredential(A, "sample-todo", "person:u1"))?.sealed;
        });

        await pause(HOLD_MS);
        expect(order).toEqual(["first:in"]);

        release();

        expect(await first).toBe("first");
        expect(await second).toBe(`${SEALED}.new`);
        expect(order).toEqual(["first:in", "first:out", "second:in"]);
    });

    it("다른 앱이나 다른 테넌트의 잠금은 서로 기다리지 않고, 잠근 일이 던져도 잠금은 풀려 다음 쪽이 들어온다", async () =>
    {
        const store = await ready();
        let release = (): void => undefined;
        const gate = new Promise<void>((resolve) =>
        {
            release = resolve;
        });
        let entered = false;
        const held = store.lockAppCredential(A, "sample-todo", "person:u1", async () =>
        {
            entered = true;
            await gate;

            return "held";
        });

        await until(() => entered);

        expect(await store.lockAppCredential(A, "other-app", "person:u1", async () => "other")).toBe("other");
        expect(await store.lockAppCredential(B, "sample-todo", "person:u1", async () => "neighbor")).toBe("neighbor");

        release();

        expect(await held).toBe("held");
        await expect(store.lockAppCredential(A, "sample-todo", "person:u1", async () => Promise.reject(new Error("갱신 실패")))).rejects.toThrow("갱신 실패");
        expect(await store.lockAppCredential(A, "sample-todo", "person:u1", async () => "after")).toBe("after");
    });

    it("같은 앱 번호라도 테넌트마다 따로 두고, 다른 테넌트의 자격 증명은 읽거나 삭제하지 못한다", async () =>
    {
        const store = await ready();

        await store.saveAppCredential(A, { appId: "sample-todo", holder: "person:u1", status: "connected", clientId: "mine", sealed: SEALED, now: "2026-11-05T01:00:00.000Z" });

        expect(await store.getAppCredential(B, "sample-todo", "person:u1")).toBeUndefined();
        expect(await store.listAppCredentials(B)).toEqual([]);
        expect(await store.deleteAppCredential(B, "sample-todo", "person:u1")).toBe(false);

        await store.saveAppCredential(B, { appId: "sample-todo", holder: "person:u1", status: "pending", now: "2026-11-05T02:00:00.000Z" });

        expect(await store.getAppCredential(A, "sample-todo", "person:u1")).toMatchObject({ status: "connected", clientId: "mine" });
        expect(await store.getAppCredential(B, "sample-todo", "person:u1")).toMatchObject({ status: "pending" });
    });

    it("같은 앱이라도 주인마다 따로 두고, 목록은 앱 번호와 주인의 턴이며, 한 주인의 줄을 삭제해도 다른 주인의 줄은 남는다", async () =>
    {
        const store = await ready();

        await store.saveAppCredential(A, { appId: "sample-todo", holder: "person:u1", status: "connected", subject: "lawyer-17", sealed: `${SEALED}.u1`, now: "2026-11-05T01:00:00.000Z" });
        await store.saveAppCredential(A, { appId: "sample-todo", holder: "person:u2", status: "connected", sealed: `${SEALED}.u2`, now: "2026-11-05T02:00:00.000Z" });
        await store.saveAppCredential(A, { appId: "sample-todo", holder: "person:u3", status: "pending", pending: SEALED, now: "2026-11-05T03:00:00.000Z" });

        expect(await store.getAppCredential(A, "sample-todo", "person:u1")).toMatchObject({ holder: "person:u1", subject: "lawyer-17", sealed: `${SEALED}.u1` });
        expect(await store.getAppCredential(A, "sample-todo", "person:u2")).toMatchObject({ holder: "person:u2", sealed: `${SEALED}.u2` });
        expect(await store.getAppCredential(A, "sample-todo", "person:u4")).toBeUndefined();
        expect((await store.listAppCredentials(A)).map((row) => row.holder)).toEqual(["person:u1", "person:u2", "person:u3"]);
        expect(await store.deleteAppCredential(A, "sample-todo", "person:u1")).toBe(true);
        expect(await store.getAppCredential(A, "sample-todo", "person:u1")).toBeUndefined();
        expect((await store.listAppCredentials(A)).map((row) => row.holder)).toEqual(["person:u2", "person:u3"]);
    });

    it("주인이 다른 줄의 잠금은 서로 기다리지 않는다", async () =>
    {
        const store = await ready();
        let release = (): void => undefined;
        const gate = new Promise<void>((resolve) =>
        {
            release = resolve;
        });
        let entered = false;
        const held = store.lockAppCredential(A, "sample-todo", "person:u1", async () =>
        {
            entered = true;
            await gate;

            return "person";
        });

        await until(() => entered);

        expect(await store.lockAppCredential(A, "sample-todo", "person:u3", async () => "u3")).toBe("u3");
        expect(await store.lockAppCredential(A, "sample-todo", "person:u2", async () => "other")).toBe("other");

        release();

        expect(await held).toBe("person");
    });

    it("키를 넣은 자격 증명은 종류가 token 으로 돌아오고, 종류를 적지 않은 줄에는 종류 칸이 없다", async () =>
    {
        const store = await ready();
        const token = await store.saveAppCredential(A, { appId: "linear", holder: "person:u1", kind: "token", status: "connected", resource: "https://mcp.linear.app/mcp", sealed: SEALED, now: "2026-11-05T01:00:00.000Z" });

        expect(token).toEqual({ tenantId: A, appId: "linear", holder: "person:u1", kind: "token", status: "connected", resource: "https://mcp.linear.app/mcp", sealed: SEALED, createdAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T01:00:00.000Z" });
        expect(await store.getAppCredential(A, "linear", "person:u1")).toEqual(token);

        const oauth = await store.saveAppCredential(A, { appId: "linear", holder: "person:u1", kind: "oauth", status: "connected", resource: "https://mcp.linear.app/mcp", sealed: SEALED, now: "2026-11-05T02:00:00.000Z" });

        expect(oauth).not.toHaveProperty("kind");
    });

    it("금고의 주인은 사람의 줄 하나만 받는다. 조직 · 팀 · 프로젝트 · 에이전트 계정의 줄은 적지 않는다(2026-11-18)", async () =>
    {
        const store = await ready();

        for (const holder of ["org", "team:t1", "project:p1", "agent:d1", "person:", "person:a/b"])
        {
            await expect(store.saveAppCredential(A, { appId: "sample-todo", holder, status: "pending", pending: SEALED, now: "2026-11-06T01:00:00.000Z" })).rejects.toThrow();
        }

        expect(await store.listAppCredentials(A)).toEqual([]);
    });
};
