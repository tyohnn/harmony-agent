import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import type { Store } from "./store";
import type { NewTriggeredRun, NewWorkflowVersion } from "./workflow-record";

/**
 * DB 계약 가운데 워크플로의 트리거(2026-11-27): 실행의 트리거 번호 · 일정이 걸린 워크플로 · 웹훅 비밀. `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 같은 번호의 실행이 한 번만 열리는지와 줄이 그 조직의 것인지만 지킨다. 언제 실행하고 서명이 맞는지는 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-27T01:${String(minute).padStart(2, "0")}:00.000Z`;

const SCHEDULE = { kind: "schedule", cron: "0 9 * * *", timeZone: "Asia/Seoul" } as const;

const projectIn = async (store: Store, tenantId: string): Promise<string> =>
    (await store.createProject(tenantId, { createdBy: await makerIn(store, tenantId), id: id(), name: "알림", createdAt: at(0), pinned: false, coordinator: await coordinatorIn(store, tenantId) }))?.id ?? "";

const draft = (projectId: string, patch: Partial<NewWorkflowVersion> = {}): NewWorkflowVersion =>
    ({ id: id(), projectId, name: "아침 알림", source: "export default 1;\n", triggers: [SCHEDULE, { kind: "webhook" }], apps: [], now: at(1), ...patch });

const run = (workflowId: string, triggerKey: string, patch: Partial<NewTriggeredRun> = {}): NewTriggeredRun =>
    ({ id: id(), workflowId, startedBy: "schedule", input: {}, triggerKey, maxRunning: 10, now: at(5), ...patch });

export const workflowTriggerContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("트리거의 실행은 같은 워크플로의 같은 번호면 한 번만 열리고(duplicate), 다른 번호 · 다른 워크플로 · 손으로 연 실행은 막지 않는다", async () =>
    {
        const store = await ready();
        const projectId = await projectIn(store, a);
        const flow = draft(projectId);
        const other = draft(projectId, { name: "저녁 알림" });

        await store.deployWorkflow(a, flow);
        await store.deployWorkflow(a, other);

        const first = await store.startTriggeredWorkflowRun(a, run(flow.id, "schedule/2026-11-27T00:00:00.000Z"));

        expect(first).toMatchObject({ kind: "ok", run: { triggerKey: "schedule/2026-11-27T00:00:00.000Z", startedBy: "schedule", version: 1, status: "running" } });
        expect(await store.getWorkflowRun(a, first.kind === "ok" ? first.run.id : "")).toEqual(first.kind === "ok" ? first.run : undefined);
        expect(await store.startTriggeredWorkflowRun(a, run(flow.id, "schedule/2026-11-27T00:00:00.000Z"))).toEqual({ kind: "duplicate" });
        expect((await store.startTriggeredWorkflowRun(a, run(flow.id, "schedule/2026-11-28T00:00:00.000Z"))).kind).toBe("ok");
        expect((await store.startTriggeredWorkflowRun(a, run(other.id, "schedule/2026-11-27T00:00:00.000Z"))).kind).toBe("ok");

        const manual = await store.startWorkflowRun(a, { id: id(), workflowId: flow.id, startedBy: "manual", input: {}, now: at(6) });

        expect(Object.keys(manual ?? {})).not.toContain("triggerKey");
        expect(await store.listWorkflowRuns(a, flow.id, 10)).toHaveLength(3);
    });

    it("트리거의 실행은 도는 실행이 상한만큼이면 busy, 끝난 실행은 세지 않고, 꺼진 워크플로는 disabled, 없는 워크플로는 missing 이다", async () =>
    {
        const store = await ready();
        const flow = draft(await projectIn(store, a));

        await store.deployWorkflow(a, flow);

        const opened = await store.startTriggeredWorkflowRun(a, run(flow.id, "webhook/1", { maxRunning: 2 }));
        await store.startTriggeredWorkflowRun(a, run(flow.id, "webhook/2", { maxRunning: 2 }));

        expect(await store.startTriggeredWorkflowRun(a, run(flow.id, "webhook/3", { maxRunning: 2 }))).toEqual({ kind: "busy" });
        expect(await store.startTriggeredWorkflowRun(a, run(flow.id, "webhook/1", { maxRunning: 2 }))).toEqual({ kind: "duplicate" });

        await store.finishWorkflowRun(a, opened.kind === "ok" ? opened.run.id : "", { status: "done", result: null }, at(7));

        expect((await store.startTriggeredWorkflowRun(a, run(flow.id, "webhook/3", { maxRunning: 2 }))).kind).toBe("ok");

        await store.setWorkflowEnabled(a, flow.id, false, at(8));

        expect(await store.startTriggeredWorkflowRun(a, run(flow.id, "webhook/4"))).toEqual({ kind: "disabled" });
        expect(await store.startTriggeredWorkflowRun(a, run(id(), "webhook/4"))).toEqual({ kind: "missing" });
    });

    it("일정 목록은 켜진 워크플로의 지금 버전에 schedule 이 있는 것만 싣는다(꺼진 워크플로와 지난 버전의 일정은 빠진다)", async () =>
    {
        const store = await ready();
        const projectId = await projectIn(store, a);
        const daily = draft(projectId, { name: "가" });
        const off = draft(projectId, { name: "나" });
        const dropped = draft(projectId, { name: "다" });
        const hookOnly = draft(projectId, { name: "라", triggers: [{ kind: "webhook" }] });

        for (const flow of [daily, off, dropped, hookOnly])
        {
            await store.deployWorkflow(a, flow);
        }
        await store.setWorkflowEnabled(a, off.id, false, at(2));
        await store.deployWorkflow(a, draft(projectId, { name: "다", triggers: [{ kind: "webhook" }], now: at(3) }));

        const listed = await store.listScheduledWorkflows(a);

        expect(listed.map((row) => row.workflow.id)).toEqual([daily.id]);
        expect(listed[0]).toEqual({ workflow: await store.getWorkflow(a, daily.id), schedules: [SCHEDULE] });
    });

    it("웹훅 비밀은 워크플로마다 하나이고 다시 두면 바뀐다. 없는 워크플로에는 두지 못한다", async () =>
    {
        const store = await ready();
        const flow = draft(await projectIn(store, a));

        await store.deployWorkflow(a, flow);

        expect(await store.getWorkflowHookSecret(a, flow.id)).toBeUndefined();
        expect(await store.setWorkflowHookSecret(a, flow.id, "whsec_하나", at(2))).toBe(true);
        expect(await store.getWorkflowHookSecret(a, flow.id)).toBe("whsec_하나");
        expect(await store.setWorkflowHookSecret(a, flow.id, "whsec_둘", at(3))).toBe(true);
        expect(await store.getWorkflowHookSecret(a, flow.id)).toBe("whsec_둘");
        expect(await store.setWorkflowHookSecret(a, id(), "whsec_셋", at(4))).toBe(false);
    });

    it("비밀이 없을 때만 새 비밀을 두고, 이미 있으면 있던 비밀을 돌려준다(처음 만드는 호출이 겹쳐도 비밀은 하나다)", async () =>
    {
        const store = await ready();
        const flow = draft(await projectIn(store, a));

        await store.deployWorkflow(a, flow);

        const [left, right] = await Promise.all([
            store.ensureWorkflowHookSecret(a, flow.id, "whsec_왼쪽", at(2)),
            store.ensureWorkflowHookSecret(a, flow.id, "whsec_오른쪽", at(2)),
        ]);

        expect(left).toBe(right);
        expect(await store.getWorkflowHookSecret(a, flow.id)).toBe(left);
        expect(await store.ensureWorkflowHookSecret(a, id(), "whsec_없음", at(3))).toBeUndefined();
    });

    it("사람의 쿠키 없이 들어온 웹훅은 워크플로의 번호로 그 조직을 찾는다", async () =>
    {
        const store = await ready();
        const flow = draft(await projectIn(store, b));

        await store.deployWorkflow(b, flow);

        expect(await store.locateTenant({ kind: "workflow", id: flow.id })).toBe(b);
        expect(await store.locateTenant({ kind: "workflow", id: id() })).toBeUndefined();
    });

    it("두 조직: WorkflowTriggerStore.listScheduledWorkflows · WorkflowTriggerStore.startTriggeredWorkflowRun · WorkflowTriggerStore.getWorkflowHookSecret · WorkflowTriggerStore.ensureWorkflowHookSecret · WorkflowTriggerStore.setWorkflowHookSecret 는 다른 조직의 줄을 읽거나 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const mine = draft(await projectIn(store, a));

        await store.deployWorkflow(a, mine);
        await store.setWorkflowHookSecret(a, mine.id, "whsec_하나", at(2));

        expect((await store.listScheduledWorkflows(b)).map((row) => row.workflow.id)).not.toContain(mine.id);
        expect(await store.getWorkflowHookSecret(b, mine.id)).toBeUndefined();
        expect(await store.setWorkflowHookSecret(b, mine.id, "whsec_남", at(3))).toBe(false);
        expect(await store.ensureWorkflowHookSecret(b, mine.id, "whsec_남", at(3))).toBeUndefined();
        expect(await store.startTriggeredWorkflowRun(b, run(mine.id, "webhook/남"))).toEqual({ kind: "missing" });
        expect(await store.listWorkflowRuns(a, mine.id, 10)).toEqual([]);
        expect(await store.getWorkflowHookSecret(a, mine.id)).toBe("whsec_하나");
        expect((await store.listScheduledWorkflows(a)).map((row) => row.workflow.id)).toContain(mine.id);
    });
};
