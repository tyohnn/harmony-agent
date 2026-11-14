import type { AppManifest } from "@os-playground/apps";
import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 조직이 설치한 앱. `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 매니페스트는 커널이 검사를 지난 것만 넘긴다. DB 는 받은 그대로 두고 돌려준다.
 */
const manifest = (id: string, extra: Partial<AppManifest> = {}): AppManifest => ({ id, name: id, server: { url: `http://127.0.0.1:3820/${id}/mcp` }, permissions: [], ...extra });

export const appInstallationContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("설치한 앱은 테넌트 하나 · 앱 번호 하나에 한 줄이고, 다시 설치하면 처음 설치한 때는 두고 매니페스트와 고친 때를 바꾼다", async () =>
    {
        const store = await ready();
        const first = await store.saveAppInstallation(A, { manifest: manifest("sample-todo", { permissions: ["notify"] }), now: "2026-11-05T01:00:00.000Z" });

        expect(first).toEqual({ tenantId: A, manifest: manifest("sample-todo", { permissions: ["notify"] }), installedAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T01:00:00.000Z" });

        const again = await store.saveAppInstallation(A, {
            manifest: manifest("sample-todo", { name: "할 일 카드", permissions: ["notify", "agent.wake"], webhook: { url: "http://127.0.0.1:3820/hooks", events: ["session.started"] }, oauth: { clientId: "pre-1" } }),
            now: "2026-11-05T02:00:00.000Z",
        });

        expect(again).toEqual({
            tenantId: A,
            manifest: manifest("sample-todo", { name: "할 일 카드", permissions: ["notify", "agent.wake"], webhook: { url: "http://127.0.0.1:3820/hooks", events: ["session.started"] }, oauth: { clientId: "pre-1" } }),
            installedAt: "2026-11-05T01:00:00.000Z",
            updatedAt: "2026-11-05T02:00:00.000Z",
        });
        expect(await store.getAppInstallation(A, "sample-todo")).toEqual(again);
        expect(await store.listAppInstallations(A)).toEqual([again]);
    });

    it("설치한 앱의 목록은 그 테넌트의 것만 처음 설치한 차례로 주고(같은 때면 앱 번호 차례), 삭제한 앱은 다시 읽히지 않는다", async () =>
    {
        const store = await ready();

        await store.saveAppInstallation(A, { manifest: manifest("zeta"), now: "2026-11-05T01:00:00.000Z" });
        await store.saveAppInstallation(A, { manifest: manifest("beta"), now: "2026-11-05T02:00:00.000Z" });
        await store.saveAppInstallation(A, { manifest: manifest("alpha"), now: "2026-11-05T02:00:00.000Z" });
        await store.saveAppInstallation(A, { manifest: manifest("zeta", { name: "다시 설치한 제타" }), now: "2026-11-05T03:00:00.000Z" });
        await store.saveAppInstallation(B, { manifest: manifest("gamma"), now: "2026-11-05T00:00:00.000Z" });

        expect((await store.listAppInstallations(A)).map((row) => row.manifest.id)).toEqual(["zeta", "alpha", "beta"]);
        expect(await store.deleteAppInstallation(A, "alpha")).toBe(true);
        expect(await store.deleteAppInstallation(A, "alpha")).toBe(false);
        expect(await store.getAppInstallation(A, "alpha")).toBeUndefined();
        expect((await store.listAppInstallations(A)).map((row) => row.manifest.id)).toEqual(["zeta", "beta"]);
    });

    it("같은 앱 번호라도 테넌트마다 따로 두고, 다른 테넌트의 앱은 읽거나 삭제하지 못한다", async () =>
    {
        const store = await ready();

        await store.saveAppInstallation(A, { manifest: manifest("sample-todo", { name: "가의 앱" }), now: "2026-11-05T01:00:00.000Z" });

        expect(await store.getAppInstallation(B, "sample-todo")).toBeUndefined();
        expect(await store.listAppInstallations(B)).toEqual([]);
        expect(await store.deleteAppInstallation(B, "sample-todo")).toBe(false);

        await store.saveAppInstallation(B, { manifest: manifest("sample-todo", { name: "나의 앱" }), now: "2026-11-05T02:00:00.000Z" });

        expect((await store.getAppInstallation(A, "sample-todo"))?.manifest.name).toBe("가의 앱");
        expect((await store.getAppInstallation(B, "sample-todo"))?.manifest.name).toBe("나의 앱");
    });

    it("설치의 출처(커넥터 · 스토어의 목록)를 받은 그대로 돌려주고, 다시 설치하면 받은 출처로 바꾸며 주지 않으면 사설 앱이다", async () =>
    {
        const store = await ready();
        const fromConnector = await store.saveAppInstallation(A, { manifest: manifest("supabase"), source: { kind: "connector", connectorId: "conn_supabase", values: { project_ref: "abc" } }, now: "2026-11-05T01:00:00.000Z" });

        expect(fromConnector.source).toEqual({ kind: "connector", connectorId: "conn_supabase", values: { project_ref: "abc" } });
        expect((await store.getAppInstallation(A, "supabase"))?.source).toEqual(fromConnector.source);

        const fromListing = await store.saveAppInstallation(A, { manifest: manifest("supabase"), source: { kind: "listing", listingId: "l1", versionId: "v2" }, now: "2026-11-05T02:00:00.000Z" });

        expect(fromListing.source).toEqual({ kind: "listing", listingId: "l1", versionId: "v2" });

        const pasted = await store.saveAppInstallation(A, { manifest: manifest("supabase"), now: "2026-11-05T03:00:00.000Z" });

        expect(pasted).not.toHaveProperty("source");
    });
};
