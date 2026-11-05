import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * 장부 계약 가운데 앱의 자격 증명 금고(7b-2). `storeContract` 가 같은 묶음 안에서 부른다.
 *
 * ⚠ 봉인한 글은 장부가 풀지 않는다. 계약은 받은 글을 그대로 돌려주는지만 잰다. 봉인과 풀기는 커널의 몫이다.
 */
const SEALED = "v1.1a2b3c4d.aXY.Y2lwaGVy";

export const appCredentialContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("앱의 자격 증명은 테넌트 하나 · 앱 하나에 한 줄이고, 다시 적으면 만든 때는 두고 받은 칸으로 바꾸며 봉인한 글은 받은 그대로 돌려준다", async () =>
    {
        const store = await ready();
        const pending = await store.saveAppCredential(A, { appId: "sample-todo", status: "pending", pending: SEALED, now: "2026-11-05T01:00:00.000Z" });

        expect(pending).toEqual({ tenantId: A, appId: "sample-todo", status: "pending", pending: SEALED, createdAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T01:00:00.000Z" });

        const connected = await store.saveAppCredential(A, {
            appId: "sample-todo",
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
        expect(await store.getAppCredential(A, "sample-todo")).toEqual(connected);
    });

    it("다시 연결해야 하는 까닭과 더 필요한 범위를 적고, 받지 않은 칸은 비운다", async () =>
    {
        const store = await ready();

        await store.saveAppCredential(A, { appId: "sample-todo", status: "connected", scope: "cards.read", expiresAt: "2026-11-05T03:00:00.000Z", sealed: SEALED, pending: SEALED, now: "2026-11-05T01:00:00.000Z" });

        const marked = await store.saveAppCredential(A, { appId: "sample-todo", status: "needs-reconnect", reason: "scope", scope: "cards.read", requiredScope: "cards.read cards.write", sealed: SEALED, now: "2026-11-05T02:00:00.000Z" });

        expect(marked).toEqual({ tenantId: A, appId: "sample-todo", status: "needs-reconnect", reason: "scope", scope: "cards.read", requiredScope: "cards.read cards.write", sealed: SEALED, createdAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T02:00:00.000Z" });
        expect(await store.getAppCredential(A, "sample-todo")).toEqual(marked);
    });

    it("자격 증명의 목록은 그 테넌트의 것만 앱 번호 차례로 주고, 지운 줄은 다시 읽히지 않는다", async () =>
    {
        const store = await ready();

        await store.saveAppCredential(A, { appId: "zeta", status: "pending", now: "2026-11-05T01:00:00.000Z" });
        await store.saveAppCredential(A, { appId: "alpha", status: "connected", sealed: SEALED, now: "2026-11-05T02:00:00.000Z" });
        await store.saveAppCredential(B, { appId: "beta", status: "connected", sealed: SEALED, now: "2026-11-05T03:00:00.000Z" });

        expect((await store.listAppCredentials(A)).map((row) => row.appId)).toEqual(["alpha", "zeta"]);
        expect(await store.deleteAppCredential(A, "alpha")).toBe(true);
        expect(await store.deleteAppCredential(A, "alpha")).toBe(false);
        expect(await store.getAppCredential(A, "alpha")).toBeUndefined();
        expect((await store.listAppCredentials(A)).map((row) => row.appId)).toEqual(["zeta"]);
    });

    it("같은 앱 번호라도 테넌트마다 따로 두고, 다른 테넌트의 자격 증명은 읽거나 지우지 못한다", async () =>
    {
        const store = await ready();

        await store.saveAppCredential(A, { appId: "sample-todo", status: "connected", clientId: "mine", sealed: SEALED, now: "2026-11-05T01:00:00.000Z" });

        expect(await store.getAppCredential(B, "sample-todo")).toBeUndefined();
        expect(await store.listAppCredentials(B)).toEqual([]);
        expect(await store.deleteAppCredential(B, "sample-todo")).toBe(false);

        await store.saveAppCredential(B, { appId: "sample-todo", status: "pending", now: "2026-11-05T02:00:00.000Z" });

        expect(await store.getAppCredential(A, "sample-todo")).toMatchObject({ status: "connected", clientId: "mine" });
        expect(await store.getAppCredential(B, "sample-todo")).toMatchObject({ status: "pending" });
    });
};
