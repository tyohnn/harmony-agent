import { expect, it } from "vitest";

import { blankConfig } from "./definition";
import type { Store } from "./store";

/**
 * DB 계약 가운데 앱 접근(9단계): 동의 · 앱이 한 일 · 재실행 · 받은편지함. `storeContract` 가 같은 묶음 안에서 호출한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 5, 9, minute)).toISOString();

const person = async (store: Store, tenantId: string): Promise<string> => (await store.ensureMember(tenantId, { userId: id(), role: "member", name: "지수" })).userId;

const hireOne = async (store: Store, tenantId: string, name: string): Promise<string> =>
{
    const agent = await store.createAgent(tenantId, { id: id(), config: blankConfig(name), now: at(0) });
    const memory = await store.createMemoryStore(tenantId, { id: id(), name, createdAt: at(0) });
    const hired = await store.hire(tenantId, { id: id(), agentId: agent.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: at(0) });

    expect(hired).toBeDefined();

    return hired?.id ?? "";
};

export const appAccessContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("앱 동의는 (조직, 사람, 앱)마다 하나이고, 다시 적으면 처음 동의한 때는 두고 권한과 고친 때를 바꾸며, 다른 사람의 동의와 섞이지 않는다", async () =>
    {
        const store = await ready();
        const [mine, theirs] = [await person(store, A), await person(store, A)];
        const first = await store.saveAppGrant(A, { userId: mine, appId: "sample-todo", permissions: ["memory.read", "memory.write", "notify"], now: at(1) });

        expect(first).toEqual({ tenantId: A, userId: mine, appId: "sample-todo", permissions: ["memory.read", "memory.write", "notify"], shareConversations: false, grantedAt: at(1), updatedAt: at(1) });

        const narrowed = await store.saveAppGrant(A, { userId: mine, appId: "sample-todo", permissions: ["memory.read"], now: at(2) });

        expect(narrowed).toEqual({ tenantId: A, userId: mine, appId: "sample-todo", permissions: ["memory.read"], shareConversations: false, grantedAt: at(1), updatedAt: at(2) });
        expect(await store.getAppGrant(A, mine, "sample-todo")).toEqual(narrowed);
        expect(await store.saveAppGrant(A, { userId: mine, appId: "other-app", permissions: [], now: at(3) })).toMatchObject({ permissions: [] });
        expect((await store.listAppGrants(A, mine)).map((grant) => grant.appId)).toEqual(["other-app", "sample-todo"]);

        // 다른 사람: 내 동의는 그 사람의 것이 아니고, 그 사람의 동의를 적고 지워도 내 줄은 그대로다
        expect(await store.getAppGrant(A, theirs, "sample-todo")).toBeUndefined();
        expect(await store.listAppGrants(A, theirs)).toEqual([]);
        await store.saveAppGrant(A, { userId: theirs, appId: "sample-todo", permissions: ["notify"], now: at(4) });
        expect(await store.deleteAppGrant(A, theirs, "sample-todo")).toBe(true);
        expect(await store.getAppGrant(A, mine, "sample-todo")).toEqual(narrowed);
    });

    it("앱 동의는 그 조직의 사람만 적는다", async () =>
    {
        const store = await ready();

        await expect(store.saveAppGrant(A, { userId: id(), appId: "sample-todo", permissions: ["notify"], now: at(1) })).rejects.toThrow();
        await expect(store.saveAppGrant(A, { userId: await person(store, B), appId: "sample-todo", permissions: ["notify"], now: at(1) })).rejects.toThrow();
    });

    it("대화 공유는 처음 적는 동의면 꺼짐이고, 켠 뒤에 권한만 고치면 켠 채로 남으며, 끄면 꺼진다(7d-3)", async () =>
    {
        const store = await ready();
        const mine = await person(store, A);

        expect(await store.saveAppGrant(A, { userId: mine, appId: "share-app", permissions: ["conversation.read"], now: at(1) })).toMatchObject({ shareConversations: false });
        expect(await store.saveAppGrant(A, { userId: mine, appId: "share-app", permissions: ["conversation.read"], shareConversations: true, now: at(2) })).toMatchObject({ shareConversations: true });
        expect(await store.saveAppGrant(A, { userId: mine, appId: "share-app", permissions: [], now: at(3) })).toMatchObject({ shareConversations: true, permissions: [] });
        expect(await store.saveAppGrant(A, { userId: mine, appId: "share-app", permissions: [], shareConversations: false, now: at(4) })).toMatchObject({ shareConversations: false });
        expect(await store.getAppGrant(A, mine, "share-app")).toMatchObject({ shareConversations: false });
    });

    it("두 조직: AppLedgerStore.saveAppGrant · AppLedgerStore.getAppGrant · AppLedgerStore.listAppGrants · AppLedgerStore.deleteAppGrant 는 그 조직의 동의만 읽고 지우며, 삭제한 동의는 다시 읽히지 않는다", async () =>
    {
        const store = await ready();
        const mine = await person(store, A);

        await store.saveAppGrant(A, { userId: mine, appId: "sample-todo", permissions: ["notify"], now: at(1) });

        expect(await store.getAppGrant(B, mine, "sample-todo")).toBeUndefined();
        expect(await store.listAppGrants(B, mine)).toEqual([]);
        expect(await store.deleteAppGrant(B, mine, "sample-todo")).toBe(false);
        expect(await store.deleteAppGrant(A, mine, "sample-todo")).toBe(true);
        expect(await store.deleteAppGrant(A, mine, "sample-todo")).toBe(false);
        expect(await store.getAppGrant(A, mine, "sample-todo")).toBeUndefined();
    });

    it("앱이 쓴 메모리와 드라이브의 버전은 앱을 쓴 이로 남기고, 메모리에는 앱을 호출한 세션도 함께 남긴다", async () =>
    {
        const store = await ready();
        const sessionId = id();
        const memory = await store.createMemoryStore(A, { id: id(), name: "앱 메모", createdAt: at(0) });
        const space = await store.ensureSpace(A, { id: id(), scope: { kind: "org" }, createdAt: at(0) });
        const remembered = await store.writeMemory(A, memory.id, { id: id(), path: "apps/sample-todo/preferences.md", content: "아침형", actor: { type: "app_actor", appId: "sample-todo", sessionId }, now: at(1) });
        const saved = await store.writeDriveFile(A, space?.id ?? "", { id: id(), fileId: id(), path: "cards.md", blob: { key: `drive/${A}/${space?.id ?? ""}/${"c".repeat(64)}/${id()}`, size: 13, sha256: "d".repeat(64), mediaType: "text/markdown" }, author: { type: "app_actor", appId: "sample-todo" }, now: at(1) });

        expect(remembered).toMatchObject({ operation: "created", actor: { type: "app_actor", appId: "sample-todo", sessionId } });
        expect((await store.memoryVersions(A, memory.id))[0]?.actor).toEqual({ type: "app_actor", appId: "sample-todo", sessionId });
        expect(saved).toMatchObject({ version: 1, author: { type: "app_actor", appId: "sample-todo" } });
    });

    it("앱이 한 일은 덧붙이기만 하고 최근 것이 앞이며, 앱 · 세션 · API 로 좁히고 수를 자를 수 있다", async () =>
    {
        const store = await ready();
        const sessionId = id();
        const deploymentId = await hireOne(store, A, "기록");
        const written = await store.recordAppCall(A, { id: id(), appId: "sample-todo", api: "memory.write", status: 200, permission: "memory.write", sessionId, deploymentId, detail: { path: "apps/sample-todo/a.md" }, at: at(1) });

        await store.recordAppCall(A, { id: id(), appId: "sample-todo", api: "notify", status: 403, permission: "notify", sessionId, at: at(2) });
        await store.recordAppCall(A, { id: id(), appId: "other-app", api: "widget.tool", status: 200, detail: { tool: "list" }, at: at(3) });

        expect(written).toEqual({ id: written.id, tenantId: A, appId: "sample-todo", api: "memory.write", status: 200, permission: "memory.write", sessionId, deploymentId, detail: { path: "apps/sample-todo/a.md" }, at: at(1) });
        expect((await store.listAppCalls(A)).map((call) => call.api)).toEqual(["widget.tool", "notify", "memory.write"]);
        expect((await store.listAppCalls(A, { appId: "sample-todo" })).map((call) => call.api)).toEqual(["notify", "memory.write"]);
        expect((await store.listAppCalls(A, { sessionId, api: "memory.write" })).map((call) => call.id)).toEqual([written.id]);
        expect(await store.listAppCalls(A, { limit: 1 })).toHaveLength(1);
        expect(await store.listAppCalls(B)).toEqual([]);
    });

    it("앱이 청한 재실행은 기다리는 채로 서고, 때가 온 것만 이른 차례로 나오며, 다른 조직의 배포에는 서지 않는다", async () =>
    {
        const store = await ready();
        const deploymentId = await hireOne(store, A, "실행하기");
        const later = await store.scheduleAppWake(A, { id: id(), appId: "sample-todo", appName: "할 일 카드", deploymentId, sessionId: id(), at: at(30), note: "다시 봐 줘", createdAt: at(1) });
        const sooner = await store.scheduleAppWake(A, { id: id(), appId: "sample-todo", appName: "할 일 카드", deploymentId, at: at(10), createdAt: at(1) });

        expect(later).toMatchObject({ tenantId: A, status: "pending", at: at(30), note: "다시 봐 줘" });
        expect(sooner !== undefined && "note" in sooner).toBe(false);
        expect((await store.dueAppWakes(A, at(9))).map((wake) => wake.id)).toEqual([]);
        expect((await store.dueAppWakes(A, at(10))).map((wake) => wake.id)).toEqual([sooner?.id]);
        expect((await store.dueAppWakes(A, at(40))).map((wake) => wake.id)).toEqual([sooner?.id, later?.id]);
        expect((await store.listAppWakes(A, { deploymentId })).map((wake) => wake.id)).toEqual([sooner?.id, later?.id]);
        expect(await store.scheduleAppWake(B, { id: id(), appId: "sample-todo", appName: "할 일 카드", deploymentId, at: at(10), createdAt: at(1) })).toBeUndefined();
        expect(await store.dueAppWakes(B, at(40))).toEqual([]);
    });

    it("재실행은 한 번만 끝나고, 끝난 것은 때가 와도 다시 나오지 않으며, 실행한 실행이 남는다", async () =>
    {
        const store = await ready();
        const deploymentId = await hireOne(store, A, "한 번");
        const wake = await store.scheduleAppWake(A, { id: id(), appId: "sample-todo", appName: "할 일 카드", deploymentId, at: at(10), createdAt: at(1) });
        const runId = id();

        expect(await store.settleAppWake(B, wake?.id ?? "", { status: "fired", runId, now: at(11) })).toBeUndefined();
        expect(await store.settleAppWake(A, wake?.id ?? "", { status: "fired", runId, now: at(11) })).toMatchObject({ status: "fired", runId, settledAt: at(11) });
        expect(await store.settleAppWake(A, wake?.id ?? "", { status: "skipped", now: at(12) })).toBeUndefined();
        expect(await store.dueAppWakes(A, at(40))).toEqual([]);
        expect(await store.listAppWakes(A, { appId: "sample-todo" })).toMatchObject([{ status: "fired", runId }]);
    });

    it("앱이 청한 재실행이 실행한 실행은 웹훅 실행으로 잡히며 어느 앱의 어느 재실행인지 남고, 같은 이벤트 번호는 한 번만 잡힌다", async () =>
    {
        const store = await ready();
        const deploymentId = await hireOne(store, A, "앱 일정");
        const source = { type: "app_schedule", appId: "sample-todo", appName: "할 일 카드", wakeId: id() } as const;
        const start = () => store.startRun(A, { id: id(), deploymentId, trigger: "webhook", eventId: `app-schedule/${source.wakeId}`, source, startedAt: at(10) });

        expect(await start()).toMatchObject({ trigger: "webhook", source, status: "started" });
        expect(await start()).toBeUndefined();
        expect((await store.listRuns(A, deploymentId))[0]).toMatchObject({ source });
    });

    it("받은편지함은 최근 것이 앞이고, 읽음은 한 번만 적히며, 읽지 않은 것만 선택해 읽을 수 있다", async () =>
    {
        const store = await ready();
        const reader = id();
        const source = { type: "app_actor", appId: "sample-todo", appName: "할 일 카드", sessionId: id() } as const;
        const first = await store.addNotification(A, { id: id(), title: "카드를 끝냈어요", body: "우유 사기", source, createdAt: at(1) });
        const second = await store.addNotification(A, { id: id(), title: "카드를 만들었어요", source, createdAt: at(2) });

        expect(first).toEqual({ id: first.id, tenantId: A, title: "카드를 끝냈어요", body: "우유 사기", source, createdAt: at(1) });
        expect((await store.listNotifications(A, { reader })).map((row) => row.id)).toEqual([second.id, first.id]);
        expect(await store.markNotificationRead(A, first.id, at(3), reader)).toMatchObject({ readAt: at(3) });
        expect(await store.markNotificationRead(A, first.id, at(4), reader)).toMatchObject({ readAt: at(3) });
        expect((await store.listNotifications(A, { reader, unread: true })).map((row) => row.id)).toEqual([second.id]);
        expect(await store.listNotifications(A, { reader, limit: 1 })).toHaveLength(1);
    });

    it("읽는 사람 없이 읽은 받은편지함에는 누구의 읽음도 실리지 않는다", async () =>
    {
        const store = await ready();
        const notice = await store.addNotification(A, { id: id(), title: "카드를 끝냈어요", source: { type: "app_actor", appId: "sample-todo", appName: "할 일 카드" }, createdAt: at(1) });

        await store.markNotificationRead(A, notice.id, at(2), id());
        expect((await store.listNotifications(A)).find((row) => row.id === notice.id)?.readAt).toBeUndefined();
        expect((await store.listNotifications(A, { unread: true })).map((row) => row.id)).toContain(notice.id);
    });

    it("다른 조직의 받은편지함은 읽지 못하고, 그 알림을 읽음으로 적지도 못한다", async () =>
    {
        const store = await ready();
        const reader = id();
        const deploymentId = await hireOne(store, A, "보고");
        const mine = await store.addNotification(A, { id: id(), title: "보고", source: { type: "session_actor", sessionId: id(), instanceId: deploymentId }, createdAt: at(1) });

        expect(await store.listNotifications(B, { reader })).toEqual([]);
        expect(await store.markNotificationRead(B, mine.id, at(2), reader)).toBeUndefined();
        expect((await store.listNotifications(A, { reader, unread: true })).map((row) => row.id)).toEqual([mine.id]);
    });

    it("에이전트의 보고는 보낸 세션 · 배포와 그 세션이 선 채널 · 스레드를 그대로 돌려준다", async () =>
    {
        const store = await ready();
        const deploymentId = await hireOne(store, A, "팀장");
        const source = { type: "session_actor", sessionId: id(), instanceId: deploymentId, channel: { kind: "team", teamId: id() }, threadId: id() } as const;
        const posted = await store.addNotification(A, { id: id(), title: "카피를 정했어요", source, createdAt: at(1) });

        expect(posted.source).toEqual(source);
        expect((await store.listNotifications(A)).find((row) => row.id === posted.id)?.source).toEqual(source);
    });

    it("받는 사람이 정해진 알림은 그 사람의 목록에만 나오고, 다른 사람은 읽음으로 적지 못한다", async () =>
    {
        const store = await ready();
        const [minji, seojun] = [id(), id()];
        const source = { type: "channel_mention", channel: { kind: "team", teamId: id() }, messageId: id(), by: { userId: minji, name: "민지" } } as const;
        const everyone = await store.addNotification(A, { id: id(), title: "보고", source: { type: "app_actor", appId: "sample-todo", appName: "할 일 카드" }, createdAt: at(1) });
        const mention = await store.addNotification(A, { id: id(), title: "민지 님이 #마케팅에서 호출했어요", source, recipient: seojun, createdAt: at(2) });

        expect(mention).toMatchObject({ recipient: seojun, source });
        expect((await store.listNotifications(A, { reader: seojun })).map((row) => row.id)).toEqual([mention.id, everyone.id]);
        expect((await store.listNotifications(A, { reader: minji })).map((row) => row.id)).toEqual([everyone.id]);
        expect(await store.markNotificationRead(A, mention.id, at(3), minji)).toBeUndefined();
    });

    it("읽음은 사람마다 따로 적히고, 한 사람이 다시 읽어도 처음 읽은 때가 남는다", async () =>
    {
        const store = await ready();
        const [minji, seojun] = [id(), id()];
        const notice = await store.addNotification(A, { id: id(), title: "카드를 끝냈어요", source: { type: "app_actor", appId: "sample-todo", appName: "할 일 카드" }, createdAt: at(1) });

        expect(await store.markNotificationRead(A, notice.id, at(2), minji)).toMatchObject({ readAt: at(2) });
        expect(await store.markNotificationRead(A, notice.id, at(3), minji)).toMatchObject({ readAt: at(2) });
        expect((await store.listNotifications(A, { reader: minji, unread: true })).map((row) => row.id)).toEqual([]);
        expect((await store.listNotifications(A, { reader: seojun, unread: true })).map((row) => row.id)).toEqual([notice.id]);
        expect((await store.listNotifications(A, { reader: seojun }))[0]?.readAt).toBeUndefined();
    });

    it("두 조직: 남의 조직의 사람마다의 읽음과 받는 사람이 정해진 알림은 목록 · 읽음 어디에도 나오지 않는다", async () =>
    {
        const store = await ready();
        const reader = id();
        const mention = await store.addNotification(A, { id: id(), title: "호출했어요", source: { type: "channel_mention", channel: { kind: "team", teamId: id() }, messageId: id(), by: { userId: id(), name: "민지" } }, recipient: reader, createdAt: at(1) });

        expect(await store.listNotifications(B, { reader })).toEqual([]);
        expect(await store.markNotificationRead(B, mention.id, at(2), reader)).toBeUndefined();
        expect((await store.listNotifications(A, { reader, unread: true })).map((row) => row.id)).toEqual([mention.id]);
    });
};
