import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import { blankConfig } from "./definition";
import type { Store } from "./store";

/**
 * DB 계약 가운데 조직을 가리지 않는 읽기(12단계)와 두 조직의 격리. `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 조직을 가리지 않는 읽기는 관문과 사람 없이 실행되는 길만 쓴다. 나머지 읽기는 모두 조직으로 좁히고, 다른 조직의 행은 없는 것으로 답한다.
 *    마지막 테스트가 표마다 그것을 한 번에 잰다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-05T01:${String(minute).padStart(2, "0")}:00.000Z`;

export const identityContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("조직 목록은 세운 조직을 번호 차례로 모두 준다", async () =>
    {
        const store = await ready();
        const ids = (await store.listTenants()).map((tenant) => tenant.id);

        expect(ids).toEqual(expect.arrayContaining([A, B]));
        expect(ids).toEqual([...ids].sort());
        expect((await store.listTenants()).find((tenant) => tenant.id === A)?.name).toBe("가");
    });

    it("사람의 소속은 그 사람이 구성원인 조직만 조직 번호 차례로 주고, 조직의 이름과 그 조직에서의 역할 · 이름을 함께 준다", async () =>
    {
        const store = await ready();
        const both = id();
        const onlyB = id();

        await store.ensureMember(B, { userId: both, role: "member", name: "둘 다" });
        await store.ensureMember(A, { userId: both, role: "owner", name: "둘 다" });
        await store.ensureMember(B, { userId: onlyB, role: "owner", name: "나만" });

        expect(await store.listMemberships(both)).toEqual([
            { tenantId: A, tenantName: "가", userId: both, role: "owner", name: "둘 다" },
            { tenantId: B, tenantName: "나", userId: both, role: "member", name: "둘 다" },
        ]);
        expect((await store.listMemberships(onlyB)).map((membership) => membership.tenantId)).toEqual([B]);
        expect(await store.listMemberships(id())).toEqual([]);
    });

    it("줄의 조직 찾기는 배포와 앱 이벤트 구독의 번호로 그 줄의 조직을 찾고, 없는 번호는 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const agent = await store.createAgent(B, { id: id(), config: blankConfig("비서"), now: at(0) });
        const memory = await store.createMemoryStore(B, { id: id(), name: "비서", createdAt: at(0) });
        const deploymentId = (await store.hire(B, { id: id(), agentId: agent.id, name: "비서", home: "/homes/b", memoryStoreId: memory.id, hiredAt: at(0) }))?.id ?? "";
        const subscription = await store.saveAppSubscription(B, { id: id(), appId: "sample-todo", deploymentId, eventNames: ["card.added"], secret: `whsec_${"A".repeat(43)}=`, status: "active", now: at(1) });

        expect(await store.locateTenant({ kind: "deployment", id: deploymentId })).toBe(B);
        expect(await store.locateTenant({ kind: "app_subscription", id: subscription?.id ?? "" })).toBe(B);
        expect(await store.locateTenant({ kind: "deployment", id: id() })).toBeUndefined();
        expect(await store.locateTenant({ kind: "app_subscription", id: id() })).toBeUndefined();
    });

    it("로컬 계정은 이메일 하나에 하나이고, 다시 세워도 처음 것을 덮지 않으며, 없는 이메일은 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const email = `${id()}@playground.local`;
        const first = await store.ensureLocalAccount({ userId: id(), email, name: "나", passwordHash: "scrypt$16384$8$1$c2FsdA$aGFzaA", createdAt: at(0) });
        const again = await store.ensureLocalAccount({ userId: id(), email, name: "가짜", passwordHash: "scrypt$16384$8$1$eA$eA", createdAt: at(1) });

        expect(again).toEqual(first);
        expect(await store.findLocalAccount(email)).toEqual(first);
        expect(await store.findLocalAccount(`${id()}@playground.local`)).toBeUndefined();
    });

    it("로컬 계정의 이름 바꾸기는 이름만 바꾸고 번호 · 이메일 · 비밀번호는 그대로 두며, 없는 이메일은 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const email = `${id()}@playground.local`;
        const first = await store.ensureLocalAccount({ userId: id(), email, name: "나", passwordHash: "scrypt$16384$8$1$c2FsdA$aGFzaA", createdAt: at(0) });

        expect(await store.renameLocalAccount(email, "김지수")).toEqual({ ...first, name: "김지수" });
        expect(await store.findLocalAccount(email)).toEqual({ ...first, name: "김지수" });
        expect(await store.findLocalAccountByUser(first.userId)).toEqual({ ...first, name: "김지수" });
        expect(await store.renameLocalAccount(`${id()}@playground.local`, "없음")).toBeUndefined();
    });

    it("세션은 연 사람을 적어 두고 그대로 돌려주며, 사람 없이 연 세션에는 연 사람이 없다", async () =>
    {
        const store = await ready();
        const userId = id();
        const header = { kind: "header", version: 1, prompt: "안녕", model: "m", recordedAt: at(0), sdkVersion: "0" } as const;
        const opened = await store.createSession({ id: id(), tenantId: A, header, createdAt: at(0), openedBy: userId });
        const woken = await store.createSession({ id: id(), tenantId: A, header, createdAt: at(0) });

        expect(await store.getSession(A, opened.id)).toMatchObject({ openedBy: userId });
        expect(Object.keys(await store.getSession(A, woken.id) ?? {})).not.toContain("openedBy");
    });

    it("두 조직의 팀 · 프로젝트 · 채널 · 배포 · 세션 · 드라이브 공간 · 앱의 동의와 금고 · 받은편지함은 섞이지 않는다. 목록에서 빠지고 번호로 찾아도 없다", async () =>
    {
        const store = await ready();
        const header = { kind: "header", version: 1, prompt: "가의 일", model: "m", recordedAt: at(0), sdkVersion: "0" } as const;
        const author = id();

        await store.ensureMember(A, { userId: author, role: "owner", name: "가의 사람" });

        const team = await store.createTeam(A, { id: id(), name: "가 팀", createdAt: at(0) });
        const project = await store.createProject(A, { createdBy: await makerIn(store, A), id: id(), name: "가 프로젝트", createdAt: at(0), pinned: false, coordinator: await coordinatorIn(store, A) });
        const message = await store.addChannelMessage(A, { id: id(), channel: { kind: "team", teamId: team.id }, author: { type: "user", userId: author }, text: "가의 말", at: at(1) });
        const agent = await store.createAgent(A, { id: id(), config: blankConfig("가 비서"), now: at(0) });
        const memory = await store.createMemoryStore(A, { id: id(), name: "가 비서", createdAt: at(0) });
        const deployment = await store.hire(A, { id: id(), agentId: agent.id, name: "가 비서", home: "/homes/a", memoryStoreId: memory.id, hiredAt: at(0) });
        const session = await store.createSession({ id: id(), tenantId: A, header, createdAt: at(0) });
        const space = await store.ensureSpace(A, { id: id(), scope: { kind: "team", teamId: team.id }, createdAt: at(0) });
        const notice = await store.addNotification(A, { id: id(), title: "가의 알림", source: { type: "session_actor", sessionId: session.id, instanceId: deployment?.id ?? "" }, createdAt: at(2) });

        await store.saveAppGrant(A, { userId: author, appId: "sample-todo", permissions: ["notify"], now: at(3) });
        await store.saveAppCredential(A, { appId: "sample-todo", holder: `person:${author}`, status: "pending", pending: "v1.x.y.z", now: at(3) });

        expect((await store.listTeams(B)).map((row) => row.id)).not.toContain(team.id);
        expect(await store.getTeam(B, team.id)).toBeUndefined();
        expect((await store.listProjects(B)).map((row) => row.id)).not.toContain(project?.id);
        expect(await store.getProject(B, project?.id ?? "")).toBeUndefined();
        expect(message).toBeDefined();
        expect(await store.listChannelMessages(B, { kind: "team", teamId: team.id })).toEqual([]);
        expect(await store.getChannelMessage(B, message?.id ?? "")).toBeUndefined();
        expect((await store.listInstances(B)).map((row) => row.id)).not.toContain(deployment?.id);
        expect(await store.getInstance(B, deployment?.id ?? "")).toBeUndefined();
        expect(await store.getAgent(B, agent.id)).toBeUndefined();
        expect((await store.listSessions(B)).map((row) => row.id)).not.toContain(session.id);
        expect(await store.getSession(B, session.id)).toBeUndefined();
        expect(await store.getSpace(B, { kind: "team", teamId: team.id })).toBeUndefined();
        expect(await store.listDriveFiles(B, space?.id ?? "")).toEqual([]);
        expect((await store.listNotifications(B)).map((row) => row.id)).not.toContain(notice.id);
        expect(await store.getAppGrant(B, author, "sample-todo")).toBeUndefined();
        expect(await store.getAppCredential(B, "sample-todo", `person:${author}`)).toBeUndefined();
    });
};
