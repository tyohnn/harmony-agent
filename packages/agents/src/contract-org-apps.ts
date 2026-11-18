import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 조직 앱(2026-11-16). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 조직 앱은 설치 표(`app_installation`)의 등록 줄 하나이고 출처가 `org` 다. 커넥터를 잇기 전에는 매니페스트에 서버가 없다. 2026-11-18 부터 사람이 추가한
 *    앱(`saveAppInstallation`)은 따로 사람마다 서고, 등록 줄은 `getOrgApp` · `listOrgApps` 로만 읽는다.
 * ⚠ DB 는 참조가 맞는지만 지킨다. 앱 번호가 앱 번호의 규칙을 지나는지(`orgAppIdFor`)와 누가 만들고 보관하는지는 도메인과 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-16T01:${String(minute).padStart(2, "0")}:00.000Z`;

const appId = (): string => `a-${id().slice(0, 8)}`;

const person = async (store: Store, tenantId: string): Promise<string> => (await store.ensureMember(tenantId, { userId: id(), role: "member", name: "지수" })).userId;

export const orgAppContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("두 조직: OrgSkillStore.createOrgApp · OrgSkillStore.archiveOrgApp · OrgSkillStore.getOrgApp · OrgSkillStore.listOrgApps 는 출처가 org 이고 서버 없는 설치 한 줄을 세우고 보관하며, 다른 조직의 목록 · 번호 조회 · 보관에는 나오지 않는다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const app = appId();
        const made = await store.createOrgApp(A, { id: app, name: "주간 브리핑", createdBy: userId, createdAt: at(1) });

        expect(made).toEqual({
            tenantId: A,
            manifest: { id: app, name: "주간 브리핑", permissions: [] },
            source: { kind: "org", createdBy: userId },
            installedAt: at(1),
            updatedAt: at(1),
        });
        expect(await store.getOrgApp(A, app)).toEqual(made);
        expect((await store.listOrgApps(A)).map((row) => row.manifest.id)).toContain(app);
        expect(await store.getOrgApp(B, app)).toBeUndefined();
        expect((await store.listOrgApps(B)).map((row) => row.manifest.id)).not.toContain(app);
        expect(await store.archiveOrgApp(B, app)).toBeUndefined();
        expect((await store.getOrgApp(A, app))?.source).toEqual({ kind: "org", createdBy: userId });
        expect(await store.getAppInstallation(A, userId, app)).toBeUndefined();
    });

    it("조직 앱의 번호는 그 조직의 조직 앱과 겹치지 못하고, 다른 조직과는 겹쳐도 된다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const app = appId();

        await store.createOrgApp(A, { id: app, name: "먼저", createdBy: userId, createdAt: at(1) });

        expect(await store.createOrgApp(A, { id: app, name: "겹침", createdBy: userId, createdAt: at(2) })).toBe("id-taken");
        expect((await store.getOrgApp(A, app))?.manifest.name).toBe("먼저");
        expect(typeof (await store.createOrgApp(B, { id: app, name: "다른 조직", createdBy: await person(store, B), createdAt: at(2) }))).toBe("object");
    });

    it("두 조직: OrgSkillStore.attachOrgAppServer 로 조직 앱에 커넥터를 이으면 등록 줄의 매니페스트에 서버가 서고 번호 · 이름 · 만든 사람은 그대로이며, 보관한 앱 · 다른 조직 · 조직 앱이 아닌 번호에는 잇지 않는다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const app = appId();
        const archived = appId();

        await store.createOrgApp(A, { id: app, name: "브리핑", createdBy: userId, createdAt: at(1) });
        await store.createOrgApp(A, { id: archived, name: "보관", createdBy: userId, createdAt: at(1) });
        await store.archiveOrgApp(A, archived);

        const server = { manifest: { id: "notion", name: "노션", server: { url: "https://mcp.notion.com/mcp" }, permissions: [] }, connectorId: "conn_notion", values: { space: "x" }, now: at(2) };
        const attached = await store.attachOrgAppServer(A, app, server);

        expect(attached).toEqual({
            tenantId: A,
            manifest: { id: app, name: "브리핑", server: { url: "https://mcp.notion.com/mcp" }, permissions: [] },
            source: { kind: "org", createdBy: userId, connectorId: "conn_notion", values: { space: "x" } },
            installedAt: at(1),
            updatedAt: at(2),
        });
        expect(await store.getOrgApp(A, app)).toEqual(attached);
        expect(await store.attachOrgAppServer(A, archived, server)).toBeUndefined();
        expect(await store.attachOrgAppServer(B, app, server)).toBeUndefined();
        expect(await store.attachOrgAppServer(A, appId(), server)).toBeUndefined();
    });

    it("조직 앱을 만든 사람은 이 조직의 사람이어야 한다", async () =>
    {
        const store = await ready();

        expect(await store.createOrgApp(A, { id: appId(), name: "앱", createdBy: id(), createdAt: at(1) })).toBeUndefined();
        expect(await store.createOrgApp(A, { id: appId(), name: "앱", createdBy: await person(store, B), createdAt: at(1) })).toBeUndefined();
    });

    it("스킬은 조직 앱 하나에 속하고, 다른 조직의 조직 앱 · 보관한 조직 앱 · 조직 앱이 아닌 설치 · 없는 앱에는 넣지 못한다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const mine = appId();
        const theirs = appId();
        const archived = appId();
        const connector = appId();

        await store.createOrgApp(A, { id: mine, name: "내 앱", createdBy: userId, createdAt: at(1) });
        await store.createOrgApp(B, { id: theirs, name: "남의 앱", createdBy: await person(store, B), createdAt: at(1) });
        await store.createOrgApp(A, { id: archived, name: "보관한 앱", createdBy: userId, createdAt: at(1) });
        await store.archiveOrgApp(A, archived);
        await store.saveAppInstallation(A, userId, { manifest: { id: connector, name: "노션", server: { url: "https://mcp.notion.com/mcp" }, permissions: [] }, source: { kind: "connector", connectorId: id() }, now: at(1) });

        const skill = (app: string) => ({ id: id(), appId: app, name: `s-${id().slice(0, 8)}`, createdBy: userId, createdAt: at(2) });
        const made = await store.createSkill(A, skill(mine));

        expect(typeof made === "object" ? made.appId : made).toBe(mine);
        expect(await store.createSkill(A, skill(theirs))).toBeUndefined();
        expect(await store.createSkill(A, skill(archived))).toBeUndefined();
        expect(await store.createSkill(A, skill(connector))).toBeUndefined();
        expect(await store.createSkill(A, skill(appId()))).toBeUndefined();
    });

    it("조직 앱을 보관하면 안의 스킬도 보관되고, 앱 번호는 보관한 뒤에도 쓰인 것으로 본다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const app = appId();

        await store.createOrgApp(A, { id: app, name: "보관할 앱", createdBy: userId, createdAt: at(1) });

        const skill = await store.createSkill(A, { id: id(), appId: app, name: `s-${id().slice(0, 8)}`, createdBy: userId, createdAt: at(2) });
        const archived = await store.archiveOrgApp(A, app);

        expect(archived?.source).toEqual({ kind: "org", createdBy: userId, archived: true });
        expect(await store.getSkill(A, typeof skill === "object" ? skill.id : "")).toMatchObject({ archived: true });
        expect(await store.createOrgApp(A, { id: app, name: "다시", createdBy: userId, createdAt: at(3) })).toBe("id-taken");
        expect((await store.archiveOrgApp(A, app))?.source).toEqual({ kind: "org", createdBy: userId, archived: true });
    });

    it("조직 앱이 아닌 설치는 보관하지 않는다 — 스토어 · 커넥터 · 붙여 넣은 앱은 사람의 줄을 삭제한다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const app = appId();

        await store.saveAppInstallation(A, userId, { manifest: { id: app, name: "사설 앱", server: { url: "https://example.com/mcp" }, permissions: [] }, now: at(1) });

        expect(await store.archiveOrgApp(A, app)).toBeUndefined();
        expect(await store.getOrgApp(A, app)).toBeUndefined();
        expect((await store.getAppInstallation(A, userId, app))?.source).toBeUndefined();
    });

    it("조직 앱의 등록 줄은 사람이 추가한 줄을 지워도 남는다 — 조직 앱은 보관만 하고 스킬의 버전을 잃지 않는다", async () =>
    {
        const store = await ready();
        const userId = await person(store, A);
        const app = appId();
        const made = await store.createOrgApp(A, { id: app, name: "지우지 않을 앱", createdBy: userId, createdAt: at(1) });

        await store.createSkill(A, { id: id(), appId: app, name: `s-${id().slice(0, 8)}`, createdBy: userId, createdAt: at(2) });
        await store.saveAppInstallation(A, userId, { manifest: { id: app, name: "지우지 않을 앱", permissions: [] }, source: { kind: "org", createdBy: userId }, now: at(2) });

        expect(await store.deleteAppInstallation(A, userId, app)).toBe(true);
        expect(await store.getAppInstallation(A, userId, app)).toBeUndefined();
        expect(await store.getOrgApp(A, app)).toEqual(made);
    });
};
