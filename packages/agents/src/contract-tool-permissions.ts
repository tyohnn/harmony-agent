import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 커넥터의 도구 권한(2026-11-08). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 줄을 적고 읽기만 한다. 누가 고칠 수 있는지(조직 소유자)와 읽기 · 쓰기 가르기는 커널과 도메인이 정한다.
 */
const at = (minute: number): string => new Date(Date.UTC(2026, 10, 8, 9, minute)).toISOString();

export const toolPermissionContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    const app = (): string => `notion-${crypto.randomUUID().slice(0, 8)}`;

    it("도구 정책은 조직 · 앱 · 도구마다 한 줄이고, 다시 적으면 정책과 고친 때를 바꾼다", async () =>
    {
        const store = await ready();
        const appId = app();
        const person = crypto.randomUUID();

        const first = await store.changeToolPermissions(A, appId, [{ tool: "create_page", policy: "ask" }, { tool: "search", policy: "allow" }], at(1), person);

        expect(first).toEqual([
            { tenantId: A, appId, tool: "create_page", policy: "ask", updatedBy: person, updatedAt: at(1) },
            { tenantId: A, appId, tool: "search", policy: "allow", updatedBy: person, updatedAt: at(1) },
        ]);

        const again = await store.changeToolPermissions(A, appId, [{ tool: "create_page", policy: "block" }], at(2));

        expect(again).toEqual([
            { tenantId: A, appId, tool: "create_page", policy: "block", updatedAt: at(2) },
            { tenantId: A, appId, tool: "search", policy: "allow", updatedBy: person, updatedAt: at(1) },
        ]);
        expect(await store.listToolPermissions(A, appId)).toEqual(again);
    });

    it("정책 없이 바꾸면 그 줄을 삭제해 정하지 않은 상태로 돌아가고, 같은 요청의 나머지는 적힌다", async () =>
    {
        const store = await ready();
        const appId = app();

        await store.changeToolPermissions(A, appId, [{ tool: "a", policy: "block" }, { tool: "b", policy: "ask" }], at(1));

        const left = await store.changeToolPermissions(A, appId, [{ tool: "a" }, { tool: "c", policy: "allow" }, { tool: "none" }], at(2));

        expect(left.map((row) => [row.tool, row.policy])).toEqual([["b", "ask"], ["c", "allow"]]);
    });

    it("앱의 줄을 도구 이름 차례로 나열하고, 다른 앱의 줄은 싣지 않는다", async () =>
    {
        const store = await ready();
        const first = app();
        const second = app();

        await store.changeToolPermissions(A, first, [{ tool: "z", policy: "ask" }, { tool: "m", policy: "block" }], at(1));
        await store.changeToolPermissions(A, second, [{ tool: "q", policy: "allow" }], at(1));

        expect((await store.listToolPermissions(A, first)).map((row) => row.tool)).toEqual(["m", "z"]);
        expect((await store.listToolPermissions(A, second)).map((row) => row.tool)).toEqual(["q"]);
        expect(await store.listToolPermissions(A, app())).toEqual([]);
        expect((await store.listTenantToolPermissions(A)).filter((row) => row.appId === first || row.appId === second)).toHaveLength(3);
    });

    it("앱의 줄을 모두 삭제하면 삭제한 수를 돌려주고 다시 읽히지 않는다", async () =>
    {
        const store = await ready();
        const appId = app();

        await store.changeToolPermissions(A, appId, [{ tool: "a", policy: "ask" }, { tool: "b", policy: "ask" }], at(1));

        expect(await store.deleteToolPermissions(A, appId)).toBe(2);
        expect(await store.deleteToolPermissions(A, appId)).toBe(0);
        expect(await store.listToolPermissions(A, appId)).toEqual([]);
    });

    it("두 조직: ToolPermissionStore.listToolPermissions · ToolPermissionStore.listTenantToolPermissions 는 다른 조직의 줄을 싣지 않는다", async () =>
    {
        const store = await ready();
        const appId = app();

        await store.changeToolPermissions(A, appId, [{ tool: "search", policy: "block" }], at(1));
        await store.changeToolPermissions(B, appId, [{ tool: "search", policy: "allow" }, { tool: "other", policy: "ask" }], at(2));

        expect((await store.listToolPermissions(A, appId)).map((row) => [row.tool, row.policy])).toEqual([["search", "block"]]);
        expect((await store.listToolPermissions(B, appId)).map((row) => [row.tool, row.policy])).toEqual([["other", "ask"], ["search", "allow"]]);
        expect((await store.listTenantToolPermissions(A)).filter((row) => row.appId === appId).map((row) => row.tenantId)).toEqual([A]);
    });

    it("두 조직: ToolPermissionStore.changeToolPermissions · ToolPermissionStore.deleteToolPermissions 는 다른 조직의 줄을 고치거나 삭제하지 못한다", async () =>
    {
        const store = await ready();
        const appId = app();

        await store.changeToolPermissions(B, appId, [{ tool: "search", policy: "block" }], at(1));
        await store.changeToolPermissions(A, appId, [{ tool: "search" }], at(2));

        expect(await store.deleteToolPermissions(A, appId)).toBe(0);
        expect((await store.listToolPermissions(B, appId)).map((row) => row.policy)).toEqual(["block"]);
    });
};
