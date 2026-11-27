import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import type { Store } from "./store";
import type { NewWorkflowWait } from "./workflow-wait";

/**
 * DB 계약 가운데 워크플로 실행이 기다리는 자리(2026-11-26). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 그 조직 · 그 실행의 자리인지와, 기다림이 자리마다 한 번만 열리고 한 번만 닫히는지만 지킨다. 누가 답하는지는 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-26T02:${String(minute).padStart(2, "0")}:00.000Z`;

const SOURCE = "import { defineWorkflow } from \"harmony:workflow\";\nexport default defineWorkflow({ name: \"정산\", run: async () => 1 });\n";

/** 그 조직에 워크플로 하나를 올리고 실행 하나를 연다. 실행 번호를 돌려준다 */
const runIn = async (store: Store, tenantId: string): Promise<string> =>
{
    const project = await store.createProject(tenantId, { createdBy: await makerIn(store, tenantId), id: id(), name: "정산", createdAt: at(0), pinned: false, coordinator: await coordinatorIn(store, tenantId) });
    const deployed = await store.deployWorkflow(tenantId, { id: id(), projectId: project?.id ?? "", name: "월말 정산", source: SOURCE, triggers: [], apps: [], now: at(0) });
    const run = await store.startWorkflowRun(tenantId, { id: id(), workflowId: deployed?.workflow.id ?? "", startedBy: "manual", input: {}, now: at(1) });

    return run?.id ?? "";
};

const approval = (index: number, patch: Partial<NewWorkflowWait> = {}): NewWorkflowWait =>
    ({ index, kind: "approve", name: "송장을 보낼까요", detail: { 건수: 3 }, now: at(2), deadline: "2026-12-03T02:02:00.000Z", ...patch });

export const workflowWaitContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("기다림은 실행의 자리마다 한 번만 열리고, 같은 자리를 다시 열면 새로 열지 않고 있던 줄을 돌려준다", async () =>
    {
        const store = await ready();
        const runId = await runIn(store, a);

        const first = await store.openWorkflowWait(a, runId, approval(2));
        const again = await store.openWorkflowWait(a, runId, approval(2, { name: "다른 제목", now: at(5) }));
        const signal = await store.openWorkflowWait(a, runId, { index: 0, kind: "signal", name: "입금", now: at(3), deadline: at(30) });
        const agent = await store.openWorkflowWait(a, runId, { index: 1, kind: "agent", name: "리서처", detail: { 주제: "경쟁사" }, now: at(4), deadline: at(40) });

        expect(first).toEqual({ created: true, wait: { runId, tenantId: a, index: 2, kind: "approve", name: "송장을 보낼까요", detail: { 건수: 3 }, openedAt: at(2), deadline: "2026-12-03T02:02:00.000Z" } });
        expect(again).toEqual({ created: false, wait: first?.wait });
        expect(Object.keys(signal?.wait ?? {})).not.toContain("detail");
        expect(agent?.wait).toMatchObject({ kind: "agent", name: "리서처", detail: { 주제: "경쟁사" } });
        expect((await store.listWorkflowWaits(a, runId)).map((wait) => [wait.index, wait.kind])).toEqual([[0, "signal"], [1, "agent"], [2, "approve"]]);
        expect(await store.openWorkflowWait(a, id(), approval(0))).toBeUndefined();
    });

    it("기다림은 답이든 기한이든 한 번만 닫히고, 끝난 실행에는 열지도 닫지도 않는다", async () =>
    {
        const store = await ready();
        const runId = await runIn(store, a);

        await store.openWorkflowWait(a, runId, approval(0));
        await store.openWorkflowWait(a, runId, approval(1));
        await store.openWorkflowWait(a, runId, approval(2));

        const answered = await store.closeWorkflowWait(a, runId, 0, { answer: { approved: true }, answeredBy: "u-maker", now: at(10) });
        const expired = await store.closeWorkflowWait(a, runId, 1, { now: at(11) });

        expect(answered).toMatchObject({ index: 0, closedAt: at(10), answer: { approved: true }, answeredBy: "u-maker" });
        expect(Object.keys(expired ?? {})).not.toContain("answer");
        expect(expired).toMatchObject({ index: 1, closedAt: at(11) });
        expect(await store.closeWorkflowWait(a, runId, 0, { answer: { approved: false }, answeredBy: "u-other", now: at(12) })).toBeUndefined();
        expect(await store.closeWorkflowWait(a, runId, 9, { now: at(12) })).toBeUndefined();

        await store.finishWorkflowRun(a, runId, { status: "done", result: null }, at(13));

        expect(await store.closeWorkflowWait(a, runId, 2, { answer: { approved: true }, now: at(14) })).toBeUndefined();
        expect(await store.openWorkflowWait(a, runId, approval(3))).toBeUndefined();
        expect((await store.listWorkflowWaits(a, runId)).map((wait) => wait.closedAt)).toEqual([at(10), at(11), undefined]);
    });

    it("같은 실행에서 밖에서 넣은 같은 배달 번호(webhook:)로는 기다림을 하나만 닫는다", async () =>
    {
        const store = await ready();
        const runId = await runIn(store, a);
        const signal = (index: number): NewWorkflowWait => ({ index, kind: "signal", name: "입금", now: at(3), deadline: at(30) });

        await store.openWorkflowWait(a, runId, signal(0));
        await store.openWorkflowWait(a, runId, signal(1));
        await store.openWorkflowWait(a, runId, signal(2));

        const [first, second] = await Promise.all([
            store.closeWorkflowWait(a, runId, 0, { answer: 1, answeredBy: "webhook:msg_1", now: at(10) }),
            store.closeWorkflowWait(a, runId, 1, { answer: 1, answeredBy: "webhook:msg_1", now: at(10) }),
        ]);

        expect([first, second].filter((wait) => wait !== undefined)).toHaveLength(1);
        expect(await store.closeWorkflowWait(a, runId, 2, { answer: 2, answeredBy: "webhook:msg_2", now: at(11) })).toMatchObject({ index: 2, answeredBy: "webhook:msg_2" });
    });

    it("두 조직: WorkflowWaitStore.openWorkflowWait · WorkflowWaitStore.listWorkflowWaits · WorkflowWaitStore.closeWorkflowWait 는 다른 조직의 줄을 읽거나 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const runId = await runIn(store, a);

        await store.openWorkflowWait(a, runId, approval(0));

        expect(await store.openWorkflowWait(b, runId, approval(1))).toBeUndefined();
        expect(await store.listWorkflowWaits(b, runId)).toEqual([]);
        expect(await store.closeWorkflowWait(b, runId, 0, { answer: { approved: true }, now: at(5) })).toBeUndefined();
        expect(await store.listWorkflowWaits(a, runId)).toMatchObject([{ index: 0 }]);
        expect((await store.listWorkflowWaits(a, runId))[0]?.closedAt).toBeUndefined();
    });
};
