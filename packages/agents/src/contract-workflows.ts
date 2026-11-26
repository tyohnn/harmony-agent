import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import type { Store } from "./store";
import type { NewWorkflowVersion, WorkflowStep } from "./workflow-record";

/**
 * DB 계약 가운데 프로젝트의 워크플로(2026-11-26). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 줄이 그 조직 · 그 프로젝트의 것인지와, 버전 · 단계 · 끝이 한 번만 적히는지만 지킨다. 누가 올리고 실행하는지는 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-26T01:${String(minute).padStart(2, "0")}:00.000Z`;

const SOURCE = "import { defineWorkflow } from \"harmony:workflow\";\nexport default defineWorkflow({ name: \"정산\", run: async () => 1 });\n";

const projectIn = async (store: Store, tenantId: string): Promise<string> =>
    (await store.createProject(tenantId, { createdBy: await makerIn(store, tenantId), id: id(), name: "정산", createdAt: at(0), pinned: false, coordinator: await coordinatorIn(store, tenantId) }))?.id ?? "";

const draft = (projectId: string, patch: Partial<NewWorkflowVersion> = {}): NewWorkflowVersion =>
    ({ id: id(), projectId, name: "월말 정산", source: SOURCE, triggers: [{ kind: "schedule", cron: "0 9 1 * *", timeZone: "Asia/Seoul" }], apps: ["erp"], deployedBy: "u-maker", now: at(1), ...patch });

const step = (index: number): WorkflowStep =>
    ({ index, node: { kind: "tool", app: "erp", tool: "listInvoices", input: { month: index } }, outcome: { ok: true, value: [index] }, at: at(10 + index) });

export const workflowContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("워크플로를 프로젝트에 만들면 첫 버전이 지금 버전이고 켜진 채로 선다", async () =>
    {
        const store = await ready();
        const projectId = await projectIn(store, a);
        const first = draft(projectId);

        const deployed = await store.deployWorkflow(a, first);

        expect(deployed?.workflow).toEqual({ id: first.id, tenantId: a, projectId, name: "월말 정산", version: 1, enabled: true, createdAt: at(1), updatedAt: at(1) });
        expect(deployed?.version).toEqual({ workflowId: first.id, tenantId: a, version: 1, source: SOURCE, triggers: first.triggers, apps: ["erp"], deployedBy: "u-maker", createdAt: at(1) });
        expect(await store.getWorkflow(a, first.id)).toEqual(deployed?.workflow);
        expect(await store.getWorkflowVersion(a, first.id, 1)).toEqual(deployed?.version);
        expect(await store.deployWorkflow(a, draft(id()))).toBeUndefined();
    });

    it("같은 프로젝트에 같은 이름으로 올리면 새 워크플로가 아니라 다음 버전이 되고, 옛 버전은 그대로 읽힌다", async () =>
    {
        const store = await ready();
        const projectId = await projectIn(store, a);
        const other = await projectIn(store, a);
        const first = draft(projectId);

        await store.deployWorkflow(a, first);
        await store.setWorkflowEnabled(a, first.id, false, at(2));

        const second = await store.deployWorkflow(a, draft(projectId, { source: `${SOURCE}// 둘째\n`, triggers: [], apps: [], now: at(3), deployedBy: undefined }));
        const elsewhere = await store.deployWorkflow(a, draft(other));

        expect(second?.workflow).toMatchObject({ id: first.id, version: 2, enabled: true, createdAt: at(1), updatedAt: at(3) });
        expect(Object.keys(second?.version ?? {})).not.toContain("deployedBy");
        expect((await store.getWorkflowVersion(a, first.id, 1))?.source).toBe(SOURCE);
        expect((await store.getWorkflowVersion(a, first.id, 2))?.source).toBe(`${SOURCE}// 둘째\n`);
        expect(await store.getWorkflowVersion(a, first.id, 3)).toBeUndefined();
        expect(elsewhere?.workflow).toMatchObject({ projectId: other, version: 1 });
        expect(elsewhere?.workflow.id).not.toBe(first.id);
    });

    it("실행은 시작할 때의 버전을 고정하고, 단계는 자리마다 한 번만 붙는다(같은 자리에 두 번 쓰면 거절)", async () =>
    {
        const store = await ready();
        const projectId = await projectIn(store, a);
        const first = draft(projectId);

        await store.deployWorkflow(a, first);

        const run = await store.startWorkflowRun(a, { id: id(), workflowId: first.id, startedBy: "manual", input: { month: "2026-11" }, now: at(5) });

        await store.deployWorkflow(a, draft(projectId, { now: at(6) }));

        expect(run).toEqual({ id: run?.id, tenantId: a, workflowId: first.id, version: 1, startedBy: "manual", input: { month: "2026-11" }, status: "running", startedAt: at(5) });
        expect((await store.getWorkflowRun(a, run?.id ?? ""))?.version).toBe(1);
        expect((await store.startWorkflowRun(a, { id: id(), workflowId: first.id, startedBy: "schedule", input: {}, now: at(7) }))?.version).toBe(2);
        expect(await store.appendWorkflowStep(a, run?.id ?? "", step(1))).toBe(true);
        expect(await store.appendWorkflowStep(a, run?.id ?? "", step(0))).toBe(true);
        expect(await store.appendWorkflowStep(a, run?.id ?? "", { ...step(1), outcome: { ok: true, value: "다른 값" } })).toBe(false);
        expect(await store.listWorkflowSteps(a, run?.id ?? "")).toEqual([step(0), step(1)]);
        expect(await store.startWorkflowRun(a, { id: id(), workflowId: id(), startedBy: "manual", input: {}, now: at(8) })).toBeUndefined();
    });

    it("실행의 끝(완료·실패)은 한 번만 적히고, 그 뒤로는 단계가 붙지 않는다", async () =>
    {
        const store = await ready();
        const first = draft(await projectIn(store, a));

        await store.deployWorkflow(a, first);

        const done = await store.startWorkflowRun(a, { id: id(), workflowId: first.id, startedBy: "manual", input: {}, now: at(5) });
        const failed = await store.startWorkflowRun(a, { id: id(), workflowId: first.id, startedBy: "webhook", input: {}, now: at(6) });
        const error = { code: "diverged", message: "2번째 단계가 이전 실행과 달라졌어요" };

        expect(await store.finishWorkflowRun(a, done?.id ?? "", { status: "done", result: { total: 3 } }, at(20))).toMatchObject({ status: "done", result: { total: 3 }, endedAt: at(20) });
        expect(await store.finishWorkflowRun(a, done?.id ?? "", { status: "failed", error }, at(21))).toBeUndefined();
        expect(await store.appendWorkflowStep(a, done?.id ?? "", step(0))).toBe(false);
        expect(await store.finishWorkflowRun(a, failed?.id ?? "", { status: "failed", error }, at(22))).toMatchObject({ status: "failed", error, endedAt: at(22) });
        expect(Object.keys(await store.getWorkflowRun(a, failed?.id ?? "") ?? {})).not.toContain("result");
        expect(await store.getWorkflowRun(a, done?.id ?? "")).toMatchObject({ status: "done", result: { total: 3 } });
        expect(await store.listWorkflowSteps(a, done?.id ?? "")).toEqual([]);
    });

    it("목록은 프로젝트마다이고 워크플로마다 마지막 실행의 상태를 함께 싣는다", async () =>
    {
        const store = await ready();
        const projectId = await projectIn(store, a);
        const other = await projectIn(store, a);
        const monthly = draft(projectId);
        const idle = draft(projectId, { name: "견적 후속" });

        await store.deployWorkflow(a, monthly);
        await store.deployWorkflow(a, idle);
        await store.deployWorkflow(a, draft(other, { name: "다른 프로젝트" }));

        const older = await store.startWorkflowRun(a, { id: id(), workflowId: monthly.id, startedBy: "manual", input: {}, now: at(5) });
        const newer = await store.startWorkflowRun(a, { id: id(), workflowId: monthly.id, startedBy: "manual", input: {}, now: at(6) });

        await store.finishWorkflowRun(a, older?.id ?? "", { status: "done", result: null }, at(7));

        const listed = await store.listWorkflows(a, projectId);

        expect(listed.map((row) => row.name)).toEqual(["견적 후속", "월말 정산"]);
        expect(listed.find((row) => row.id === monthly.id)?.lastRun).toEqual({ id: newer?.id, status: "running", startedAt: at(6) });
        expect(Object.keys(listed.find((row) => row.id === idle.id) ?? {})).not.toContain("lastRun");
        expect((await store.listWorkflowRuns(a, monthly.id, 10)).map((run) => run.id)).toEqual([newer?.id, older?.id]);
        expect((await store.listWorkflowRuns(a, monthly.id, 1)).map((run) => run.id)).toEqual([newer?.id]);
    });

    it("같은 시각에 연 실행은 번호를 글자 단위로 견줘 큰 쪽이 먼저이고, 이름은 글자 단위로 차례를 짓는다", async () =>
    {
        const store = await ready();
        const projectId = await projectIn(store, a);
        const flow = draft(projectId, { name: "b" });

        await store.deployWorkflow(a, flow);
        await store.deployWorkflow(a, draft(projectId, { name: "B" }));
        await store.deployWorkflow(a, draft(projectId, { name: "가" }));

        const [low, high] = [`0${id().slice(1)}`, `f${id().slice(1)}`];

        await store.startWorkflowRun(a, { id: high, workflowId: flow.id, startedBy: "manual", input: {}, now: at(5) });
        await store.startWorkflowRun(a, { id: low, workflowId: flow.id, startedBy: "manual", input: {}, now: at(5) });

        expect((await store.listWorkflows(a, projectId)).map((row) => row.name)).toEqual(["B", "b", "가"]);
        expect((await store.listWorkflowRuns(a, flow.id, 10)).map((run) => run.id)).toEqual([high, low]);
        expect((await store.listWorkflows(a, projectId)).find((row) => row.id === flow.id)?.lastRun?.id).toBe(high);
    });

    it("꺼진 워크플로에는 실행을 열지 않는다(켜짐을 읽고 여는 사이에 꺼도 열리지 않는다)", async () =>
    {
        const store = await ready();
        const flow = draft(await projectIn(store, a));

        await store.deployWorkflow(a, flow);
        await store.setWorkflowEnabled(a, flow.id, false, at(2));

        expect(await store.startWorkflowRun(a, { id: id(), workflowId: flow.id, startedBy: "manual", input: {}, now: at(5) })).toBeUndefined();
        expect(await store.listWorkflowRuns(a, flow.id, 10)).toEqual([]);
    });

    it("두 조직: WorkflowStore.listWorkflows · WorkflowStore.getWorkflow · WorkflowStore.deployWorkflow · WorkflowStore.getWorkflowVersion · WorkflowStore.setWorkflowEnabled · WorkflowStore.startWorkflowRun · WorkflowStore.getWorkflowRun · WorkflowStore.listWorkflowRuns · WorkflowStore.appendWorkflowStep · WorkflowStore.listWorkflowSteps · WorkflowStore.finishWorkflowRun 는 다른 조직의 줄을 읽거나 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const projectId = await projectIn(store, a);
        const mine = draft(projectId);

        await store.deployWorkflow(a, mine);

        const run = await store.startWorkflowRun(a, { id: id(), workflowId: mine.id, startedBy: "manual", input: {}, now: at(5) });
        const runId = run?.id ?? "";

        await store.appendWorkflowStep(a, runId, step(0));

        expect(await store.listWorkflows(b, projectId)).toEqual([]);
        expect(await store.getWorkflow(b, mine.id)).toBeUndefined();
        expect(await store.deployWorkflow(b, draft(projectId))).toBeUndefined();
        expect(await store.getWorkflowVersion(b, mine.id, 1)).toBeUndefined();
        expect(await store.setWorkflowEnabled(b, mine.id, false, at(6))).toBeUndefined();
        expect(await store.startWorkflowRun(b, { id: id(), workflowId: mine.id, startedBy: "manual", input: {}, now: at(6) })).toBeUndefined();
        expect(await store.getWorkflowRun(b, runId)).toBeUndefined();
        expect(await store.listWorkflowRuns(b, mine.id, 10)).toEqual([]);
        expect(await store.appendWorkflowStep(b, runId, step(1))).toBe(false);
        expect(await store.listWorkflowSteps(b, runId)).toEqual([]);
        expect(await store.finishWorkflowRun(b, runId, { status: "done", result: null }, at(7))).toBeUndefined();
        expect(await store.getWorkflow(a, mine.id)).toMatchObject({ enabled: true, version: 1 });
        expect(await store.getWorkflowRun(a, runId)).toMatchObject({ status: "running" });
        expect(await store.listWorkflowSteps(a, runId)).toEqual([step(0)]);
    });
};
