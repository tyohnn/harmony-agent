import type { AppManifest } from "@os-playground/apps";
import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 사람이 추가한 앱(2026-11-18, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`).
 * `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 줄은 (조직, 사람, 앱 번호)마다 하나이고 추가한 사람의 목록에만 선다. 조직 앱의 등록 줄은 `contract-org-apps.ts` 가 잰다.
 * ⚠ 매니페스트는 커널이 검사를 지난 것만 넘긴다. DB 는 받은 그대로 두고 돌려준다.
 */
const manifest = (id: string, extra: Partial<AppManifest> = {}): AppManifest => ({ id, name: id, server: { url: `http://127.0.0.1:3820/${id}/mcp` }, permissions: [], ...extra });

const fresh = (): string => crypto.randomUUID();

const person = async (store: Store, tenantId: string): Promise<string> => (await store.ensureMember(tenantId, { userId: fresh(), role: "member", name: "지수" })).userId;

export const appInstallationContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("추가한 앱은 (조직, 사람, 앱 번호)마다 한 줄이고, 다시 추가하면 처음 추가한 때는 두고 매니페스트와 고친 때를 바꾼다", async () =>
    {
        const store = await ready();
        const me = await person(store, A);
        const first = await store.saveAppInstallation(A, me, { manifest: manifest("sample-todo", { permissions: ["notify"] }), now: "2026-11-05T01:00:00.000Z" });

        expect(first).toEqual({ tenantId: A, userId: me, manifest: manifest("sample-todo", { permissions: ["notify"] }), installedAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T01:00:00.000Z" });

        const again = await store.saveAppInstallation(A, me, {
            manifest: manifest("sample-todo", { name: "할 일 카드", permissions: ["notify", "agent.wake"], webhook: { url: "http://127.0.0.1:3820/hooks", events: ["session.started"] }, oauth: { clientId: "pre-1" } }),
            now: "2026-11-05T02:00:00.000Z",
        });

        expect(again).toEqual({
            tenantId: A,
            userId: me,
            manifest: manifest("sample-todo", { name: "할 일 카드", permissions: ["notify", "agent.wake"], webhook: { url: "http://127.0.0.1:3820/hooks", events: ["session.started"] }, oauth: { clientId: "pre-1" } }),
            installedAt: "2026-11-05T01:00:00.000Z",
            updatedAt: "2026-11-05T02:00:00.000Z",
        });
        expect(await store.getAppInstallation(A, me, "sample-todo")).toEqual(again);
        expect(await store.listAppInstallations(A, me)).toEqual([again]);
    });

    it("추가한 앱의 목록은 그 사람의 것만 처음 추가한 차례로 주고(같은 때면 앱 번호 차례), 삭제한 앱은 다시 읽히지 않는다", async () =>
    {
        const store = await ready();
        const me = await person(store, A);

        await store.saveAppInstallation(A, me, { manifest: manifest("zeta"), now: "2026-11-05T01:00:00.000Z" });
        await store.saveAppInstallation(A, me, { manifest: manifest("beta"), now: "2026-11-05T02:00:00.000Z" });
        await store.saveAppInstallation(A, me, { manifest: manifest("alpha"), now: "2026-11-05T02:00:00.000Z" });
        await store.saveAppInstallation(A, me, { manifest: manifest("zeta", { name: "다시 추가한 제타" }), now: "2026-11-05T03:00:00.000Z" });

        expect((await store.listAppInstallations(A, me)).map((row) => row.manifest.id)).toEqual(["zeta", "alpha", "beta"]);
        expect(await store.deleteAppInstallation(A, me, "alpha")).toBe(true);
        expect(await store.deleteAppInstallation(A, me, "alpha")).toBe(false);
        expect(await store.getAppInstallation(A, me, "alpha")).toBeUndefined();
        expect((await store.listAppInstallations(A, me)).map((row) => row.manifest.id)).toEqual(["zeta", "beta"]);
    });

    it("두 사람: 「추가」한 앱은 추가한 사람의 목록에만 서고, 같은 조직의 다른 사람에게는 보이지 않는다", async () =>
    {
        const store = await ready();
        const me = await person(store, A);
        const colleague = await person(store, A);

        await store.saveAppInstallation(A, me, { manifest: manifest("sample-todo", { name: "내 할 일" }), now: "2026-11-05T01:00:00.000Z" });

        expect(await store.listAppInstallations(A, colleague)).toEqual([]);
        expect(await store.getAppInstallation(A, colleague, "sample-todo")).toBeUndefined();
        expect(await store.deleteAppInstallation(A, colleague, "sample-todo")).toBe(false);

        await store.saveAppInstallation(A, colleague, { manifest: manifest("sample-todo", { name: "동료의 할 일" }), now: "2026-11-05T02:00:00.000Z" });

        expect((await store.getAppInstallation(A, me, "sample-todo"))?.manifest.name).toBe("내 할 일");
        expect((await store.getAppInstallation(A, colleague, "sample-todo"))?.manifest.name).toBe("동료의 할 일");
        expect(await store.deleteAppInstallation(A, colleague, "sample-todo")).toBe(true);
        expect((await store.listAppInstallations(A, me)).map((row) => row.manifest.name)).toEqual(["내 할 일"]);
    });

    it("두 조직: AppLedgerStore.saveAppInstallation · AppLedgerStore.getAppInstallation · AppLedgerStore.listAppInstallations · AppLedgerStore.deleteAppInstallation · AppLedgerStore.listAppInstallers 는 그 조직의 사람 줄만 읽고 쓰며, 다른 조직의 사람에게는 적지 않는다", async () =>
    {
        const store = await ready();
        const mine = await person(store, A);
        const theirs = await person(store, B);

        await store.saveAppInstallation(A, mine, { manifest: manifest("sample-todo", { name: "가의 앱" }), now: "2026-11-05T01:00:00.000Z" });

        expect(await store.saveAppInstallation(A, theirs, { manifest: manifest("sample-todo"), now: "2026-11-05T01:00:00.000Z" })).toBeUndefined();
        expect(await store.saveAppInstallation(A, fresh(), { manifest: manifest("sample-todo"), now: "2026-11-05T01:00:00.000Z" })).toBeUndefined();
        expect(await store.getAppInstallation(B, mine, "sample-todo")).toBeUndefined();
        expect(await store.listAppInstallations(B, mine)).toEqual([]);
        expect(await store.deleteAppInstallation(B, mine, "sample-todo")).toBe(false);
        expect(await store.listAppInstallers(B, "sample-todo")).toEqual([]);
        expect((await store.listAppInstallers(A, "sample-todo")).map((row) => row.userId)).toContain(mine);
        expect((await store.getAppInstallation(A, mine, "sample-todo"))?.manifest.name).toBe("가의 앱");
    });

    it("그 조직에서 앱 하나를 추가한 사람들의 줄을 처음 추가한 차례로 준다", async () =>
    {
        const store = await ready();
        const app = `a-${fresh().slice(0, 8)}`;
        const [early, late] = [await person(store, A), await person(store, A)];

        await store.saveAppInstallation(A, late, { manifest: manifest(app), now: "2026-11-05T02:00:00.000Z" });
        await store.saveAppInstallation(A, early, { manifest: manifest(app), now: "2026-11-05T01:00:00.000Z" });
        await store.saveAppInstallation(A, early, { manifest: manifest(`${app}-x`), now: "2026-11-05T01:00:00.000Z" });

        expect((await store.listAppInstallers(A, app)).map((row) => row.userId)).toEqual([early, late]);
    });

    it("추가의 출처(커넥터 · 스토어의 목록)를 받은 그대로 돌려주고, 다시 추가하면 받은 출처로 바꾸며 주지 않으면 사설 앱이다", async () =>
    {
        const store = await ready();
        const me = await person(store, A);
        const fromConnector = await store.saveAppInstallation(A, me, { manifest: manifest("supabase"), source: { kind: "connector", connectorId: "conn_supabase", values: { project_ref: "abc" } }, now: "2026-11-05T01:00:00.000Z" });

        expect(fromConnector?.source).toEqual({ kind: "connector", connectorId: "conn_supabase", values: { project_ref: "abc" } });
        expect((await store.getAppInstallation(A, me, "supabase"))?.source).toEqual(fromConnector?.source);

        const fromListing = await store.saveAppInstallation(A, me, { manifest: manifest("supabase"), source: { kind: "listing", listingId: "l1", versionId: "v2" }, now: "2026-11-05T02:00:00.000Z" });

        expect(fromListing?.source).toEqual({ kind: "listing", listingId: "l1", versionId: "v2" });

        const pasted = await store.saveAppInstallation(A, me, { manifest: manifest("supabase"), now: "2026-11-05T03:00:00.000Z" });

        expect(pasted).not.toHaveProperty("source");
    });
};
