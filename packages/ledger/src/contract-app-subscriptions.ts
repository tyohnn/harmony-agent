import { expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";
import type { Store } from "./store";

/**
 * 장부 계약 가운데 앱이 배포를 깨우는 MCP Events 구독(8b). `storeContract` 가 같은 묶음 안에서 부른다.
 */
const id = (): string => crypto.randomUUID();

const SECRET = `whsec_${"A".repeat(43)}=`;

const hireOne = async (store: Store, tenantId: string, name: string): Promise<string> =>
{
    const agent = await store.createAgent(tenantId, { id: id(), config: blankConfig(name), now: "2026-11-05T00:00:00.000Z" });
    const memory = await store.createMemoryStore(tenantId, { id: id(), name, createdAt: "2026-11-05T00:00:00.000Z" });
    const hired = await store.hire(tenantId, { id: id(), agentId: agent.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: "2026-11-05T00:00:00.000Z" });

    expect(hired).toBeDefined();

    return hired?.id ?? "";
};

export const appSubscriptionContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("앱의 구독은 앱 하나 · 배포 하나에 하나이고, 다시 세우면 번호와 만든 때는 두고 사건 이름 · 비밀 · 상태를 바꾼다", async () =>
    {
        const store = await ready();
        const deploymentId = await hireOne(store, A, "카드 정리");
        const first = await store.saveAppSubscription(A, { id: id(), appId: "sample-todo", deploymentId, eventNames: ["card.added"], secret: SECRET, status: "pending", now: "2026-11-05T01:00:00.000Z" });

        expect(first).toEqual({
            id: first?.id,
            tenantId: A,
            appId: "sample-todo",
            deploymentId,
            eventNames: ["card.added"],
            secret: SECRET,
            status: "pending",
            createdAt: "2026-11-05T01:00:00.000Z",
            updatedAt: "2026-11-05T01:00:00.000Z",
        });

        const again = await store.saveAppSubscription(A, { id: id(), appId: "sample-todo", deploymentId, eventNames: ["card.added", "card.completed"], secret: `whsec_${"B".repeat(43)}=`, status: "active", now: "2026-11-05T02:00:00.000Z" });

        expect(again).toMatchObject({ id: first?.id, eventNames: ["card.added", "card.completed"], secret: `whsec_${"B".repeat(43)}=`, status: "active", createdAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T02:00:00.000Z" });
        expect(await store.getAppSubscription(A, first?.id ?? "")).toEqual(again);
        expect(await store.listAppSubscriptions(A, { deploymentId })).toHaveLength(1);
    });

    it("구독의 목록은 앱이나 배포로 좁히고 만든 차례이며, 지운 구독은 다시 읽히지 않는다", async () =>
    {
        const store = await ready();
        const one = await hireOne(store, A, "하나");
        const two = await hireOne(store, A, "둘");
        const save = (appId: string, deploymentId: string, now: string) =>
            store.saveAppSubscription(A, { id: id(), appId, deploymentId, eventNames: ["card.added"], secret: SECRET, status: "active", now });
        const first = await save("sample-todo", one, "2026-11-05T01:00:00.000Z");
        const second = await save("sample-todo", two, "2026-11-05T02:00:00.000Z");
        const third = await save("other-app", one, "2026-11-05T03:00:00.000Z");

        expect((await store.listAppSubscriptions(A, { appId: "sample-todo" })).map((row) => row.id)).toEqual([first?.id, second?.id]);
        expect((await store.listAppSubscriptions(A, { deploymentId: one })).map((row) => row.id)).toEqual([first?.id, third?.id]);
        expect((await store.listAppSubscriptions(A, { appId: "other-app", deploymentId: two }))).toEqual([]);
        expect(await store.deleteAppSubscription(A, first?.id ?? "")).toBe(true);
        expect(await store.deleteAppSubscription(A, first?.id ?? "")).toBe(false);
        expect(await store.getAppSubscription(A, first?.id ?? "")).toBeUndefined();
        expect((await store.listAppSubscriptions(A, { deploymentId: one })).map((row) => row.id)).toEqual([third?.id]);
    });

    it("다른 테넌트의 배포에는 구독을 세우지 못하고, 구독을 읽거나 지우지도 못한다", async () =>
    {
        const store = await ready();
        const deploymentId = await hireOne(store, A, "남의 배포");
        const mine = await store.saveAppSubscription(A, { id: id(), appId: "sample-todo", deploymentId, eventNames: ["card.added"], secret: SECRET, status: "active", now: "2026-11-05T01:00:00.000Z" });

        expect(await store.saveAppSubscription(B, { id: id(), appId: "sample-todo", deploymentId, eventNames: ["card.added"], secret: SECRET, status: "active", now: "2026-11-05T01:00:00.000Z" })).toBeUndefined();
        expect(await store.saveAppSubscription(A, { id: id(), appId: "sample-todo", deploymentId: id(), eventNames: ["card.added"], secret: SECRET, status: "active", now: "2026-11-05T01:00:00.000Z" })).toBeUndefined();
        expect(await store.getAppSubscription(B, mine?.id ?? "")).toBeUndefined();
        expect(await store.listAppSubscriptions(B)).toEqual([]);
        expect(await store.deleteAppSubscription(B, mine?.id ?? "")).toBe(false);
        expect(await store.getAppSubscription(A, mine?.id ?? "")).toMatchObject({ id: mine?.id });
    });

    it("앱 이벤트가 깨운 실행은 웹훅 실행으로 잡히며 어느 앱의 어느 사건인지 남고, 같은 사건 번호는 한 번만 잡힌다", async () =>
    {
        const store = await ready();
        const deploymentId = await hireOne(store, A, "앱 이벤트");
        const source = { type: "app_event", appId: "sample-todo", appName: "할 일 카드", event: "card.added", subscriptionId: id() } as const;
        const start = () => store.startRun(A, { id: id(), deploymentId, trigger: "webhook", eventId: "sample-todo/evt_1", source, startedAt: "2026-11-05T01:00:00.000Z" });
        const run = await start();

        expect(run).toMatchObject({ trigger: "webhook", eventId: "sample-todo/evt_1", source, status: "started" });
        expect(await start()).toBeUndefined();
        expect(await store.settleRun(A, run?.id ?? "", { error: { type: "x", message: "실패" } }, "2026-11-05T01:00:01.000Z")).toMatchObject({ source });

        const [listed] = await store.listRuns(A, deploymentId);
        const plain = await store.startRun(A, { id: id(), deploymentId, trigger: "manual", startedAt: "2026-11-05T02:00:00.000Z" });

        expect(listed).toMatchObject({ id: run?.id, source });
        expect(plain === undefined || "source" in plain).toBe(false);
    });
};
