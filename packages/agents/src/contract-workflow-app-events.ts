import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import type { Store } from "./store";
import type { NewWorkflowAppSubscription, NewWorkflowVersion } from "./workflow-record";

/**
 * DB 계약 가운데 워크플로의 앱 이벤트 구독(2026-11-27). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 구독이 (워크플로, 앱, 이벤트)마다 하나인지와 줄이 그 조직의 것인지만 지킨다. 무엇을 구독하고 언제 앱에 신청할지는 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-27T02:${String(minute).padStart(2, "0")}:00.000Z`;

const projectIn = async (store: Store, tenantId: string): Promise<string> =>
    (await store.createProject(tenantId, { createdBy: await makerIn(store, tenantId), id: id(), name: "카드", createdAt: at(0), pinned: false, coordinator: await coordinatorIn(store, tenantId) }))?.id ?? "";

const flowIn = async (store: Store, tenantId: string): Promise<string> =>
{
    const draft: NewWorkflowVersion = {
        id: id(),
        projectId: await projectIn(store, tenantId),
        name: "카드 정리",
        source: "export default 1;\n",
        triggers: [{ kind: "app_event", app: "todo", event: "card.added" }],
        apps: [],
        now: at(1),
    };

    await store.deployWorkflow(tenantId, draft);

    return draft.id;
};

const wanted = (workflowId: string, patch: Partial<NewWorkflowAppSubscription> = {}): NewWorkflowAppSubscription =>
    ({ id: id(), workflowId, appId: "todo", event: "card.added", secret: `whsec_${id()}`, now: at(2), ...patch });

export const workflowAppEventContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("워크플로의 앱 이벤트 구독은 (워크플로, 앱, 이벤트)마다 하나이고, 다시 두면 처음 줄과 비밀을 돌려주며, 동시에 두어도 하나로 정해진다", async () =>
    {
        const store = await ready();
        const flow = await flowIn(store, a);
        const first = wanted(flow);

        const opened = await store.openWorkflowAppSubscription(a, first);

        expect(opened).toEqual({
            subscription: { id: first.id, tenantId: a, workflowId: flow, appId: "todo", event: "card.added", status: "pending", createdAt: at(2), updatedAt: at(2) },
            secret: first.secret,
        });
        expect(await store.openWorkflowAppSubscription(a, wanted(flow, { now: at(3) }))).toEqual(opened);

        const [left, right] = await Promise.all([
            store.openWorkflowAppSubscription(a, wanted(flow, { event: "card.completed" })),
            store.openWorkflowAppSubscription(a, wanted(flow, { event: "card.completed" })),
        ]);

        expect(left).toEqual(right);
        expect((await store.listWorkflowAppSubscriptions(a, flow)).map((row) => row.event)).toEqual(["card.added", "card.completed"]);
        expect(await store.openWorkflowAppSubscription(a, wanted(id()))).toBeUndefined();
    });

    it("앱이 받아 준 구독은 active 로 적히고, 지우면 목록과 번호 조회에서 사라진다", async () =>
    {
        const store = await ready();
        const flow = await flowIn(store, a);
        const first = wanted(flow);

        await store.openWorkflowAppSubscription(a, first);

        expect(await store.activateWorkflowAppSubscription(a, first.id, at(4))).toMatchObject({ id: first.id, status: "active", updatedAt: at(4) });
        expect(await store.getWorkflowAppSubscription(a, first.id)).toMatchObject({ subscription: { status: "active" }, secret: first.secret });
        expect(await store.dropWorkflowAppSubscription(a, first.id)).toBe(true);
        expect(await store.dropWorkflowAppSubscription(a, first.id)).toBe(false);
        expect(await store.getWorkflowAppSubscription(a, first.id)).toBeUndefined();
        expect(await store.activateWorkflowAppSubscription(a, first.id, at(5))).toBeUndefined();
        expect(await store.listWorkflowAppSubscriptions(a, flow)).toEqual([]);
    });

    it("두 조직: WorkflowAppEventStore.listWorkflowAppSubscriptions · WorkflowAppEventStore.getWorkflowAppSubscription · WorkflowAppEventStore.openWorkflowAppSubscription · WorkflowAppEventStore.activateWorkflowAppSubscription · WorkflowAppEventStore.dropWorkflowAppSubscription 는 다른 조직의 줄을 읽거나 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const flow = await flowIn(store, a);
        const mine = wanted(flow);

        await store.openWorkflowAppSubscription(a, mine);

        expect(await store.listWorkflowAppSubscriptions(b, flow)).toEqual([]);
        expect(await store.getWorkflowAppSubscription(b, mine.id)).toBeUndefined();
        expect(await store.openWorkflowAppSubscription(b, wanted(flow, { event: "card.moved" }))).toBeUndefined();
        expect(await store.activateWorkflowAppSubscription(b, mine.id, at(6))).toBeUndefined();
        expect(await store.dropWorkflowAppSubscription(b, mine.id)).toBe(false);
        expect(await store.getWorkflowAppSubscription(a, mine.id)).toMatchObject({ subscription: { status: "pending" }, secret: mine.secret });
        expect((await store.listWorkflowAppSubscriptions(a, flow)).map((row) => row.event)).toEqual(["card.added"]);
    });
};
