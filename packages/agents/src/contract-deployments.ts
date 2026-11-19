import { expect, it } from "vitest";

import type { RecordingHeader } from "@os-playground/session";

import { blankConfig } from "./definition";
import type { NewSession, Store } from "./store";

/**
 * DB 계약 가운데 배포된 에이전트의 실행하기(8단계). `storeContract` 가 같은 묶음 안에서 호출한다.
 */
const id = (): string => crypto.randomUUID();

const header = (prompt: string): RecordingHeader => ({ kind: "header", version: 1, prompt, model: "claude-opus-5-5", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0.3.318", mode: "replay" });

const session = (tenantId: string, prompt: string, at: string, extra: Partial<NewSession> = {}): NewSession =>
    ({ id: id(), tenantId, header: header(prompt), createdAt: at, ...extra });

/** 배포된 에이전트 하나를 고용하고 그 번호를 돌려준다. 에이전트 정의와 메모리 저장소를 함께 세운다 */
const hireOne = async (store: Store, tenantId: string, name = "실행하기"): Promise<{ readonly id: string }> =>
{
    const agent = await store.createAgent(tenantId, { id: id(), config: blankConfig(name), now: "2026-11-05T00:00:00.000Z" });
    const memory = await store.createMemoryStore(tenantId, { id: id(), name, createdAt: "2026-11-05T00:00:00.000Z" });
    const hired = await store.hire(tenantId, { id: id(), agentId: agent.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: "2026-11-05T00:00:00.000Z" });

    expect(hired).toBeDefined();

    return { id: hired?.id ?? "" };
};

/**
 * 배포된 에이전트의 실행하기(8단계). 상태 · 실행 기록 · 웹훅 비밀. 모양은 Managed Agents 의 예약 배포와 `deployment_run` 을 따른다.
 *
 * ⚠ Postgres 는 실행의 세션 번호가 그 테넌트의 세션을 가리켜야 받으므로 세션을 먼저 연다.
 */
export const deploymentContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("배포된 에이전트는 처음에 활성이고, 상태를 바꾸면 그 시각과 이유가 남고 이유를 비우면 삭제된다", async () =>
    {
        const store = await ready();
        const deployment = await store.getAgentInstance(A, (await hireOne(store, A)).id) ?? { id: "" };

        expect(deployment).toMatchObject({ status: "active" });
        expect(Object.keys(deployment).filter((key) => ["pausedReason", "statusChangedAt"].includes(key))).toEqual([]);

        expect(await store.updateAgentInstance(A, deployment.id, { status: "paused", pausedReason: { type: "manual" } }, "2026-11-05T01:00:00.000Z"))
            .toMatchObject({ status: "paused", pausedReason: { type: "manual" }, statusChangedAt: "2026-11-05T01:00:00.000Z" });

        const resumed = await store.updateAgentInstance(A, deployment.id, { status: "active", pausedReason: null }, "2026-11-05T03:00:00.000Z");

        expect(resumed).toMatchObject({ status: "active", statusChangedAt: "2026-11-05T03:00:00.000Z" });
        expect(typeof resumed === "object" && "pausedReason" in resumed).toBe(false);
        expect(await store.getAgentInstance(A, deployment.id)).toEqual(resumed);
    });

    it("보관한 배포는 더 바꾸지 못하고, 다른 테넌트의 배포는 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const deployment = await hireOne(store, A);

        expect(await store.updateAgentInstance(B, deployment.id, { status: "paused" }, "2026-11-05T01:00:00.000Z")).toBeUndefined();
        expect(await store.updateAgentInstance(A, deployment.id, { status: "archived", pausedReason: null }, "2026-11-05T02:00:00.000Z")).toMatchObject({ status: "archived" });
        expect(await store.updateAgentInstance(A, deployment.id, { status: "active" }, "2026-11-05T03:00:00.000Z")).toBe("archived");
        expect(await store.getAgentInstance(A, deployment.id)).toMatchObject({ status: "archived", statusChangedAt: "2026-11-05T02:00:00.000Z" });
    });

    it("배포된 에이전트의 도구 권한은 처음에 없고, 바꾸면 통째로 바뀌며 다른 칸은 그대로다. 빈 모음으로 바꾸면 칸이 빠진다", async () =>
    {
        const store = await ready();
        const deployment = await hireOne(store, A);
        const permissions = { builtin: { bash: "always_ask" as const }, apps: { linear: { default: "off" as const, tools: { list_issues: "always_allow" as const } } } };

        expect(await store.getAgentInstance(A, deployment.id)).not.toHaveProperty("toolPermissions");
        expect(await store.updateAgentInstance(A, deployment.id, { toolPermissions: permissions }, "2026-11-05T01:00:00.000Z")).toMatchObject({ status: "active", toolPermissions: permissions });
        expect(await store.getAgentInstance(A, deployment.id)).not.toHaveProperty("statusChangedAt");
        expect(await store.updateAgentInstance(A, deployment.id, { status: "paused" }, "2026-11-05T02:00:00.000Z")).toMatchObject({ toolPermissions: permissions });
        expect(await store.updateAgentInstance(A, deployment.id, { toolPermissions: {} }, "2026-11-05T03:00:00.000Z")).not.toHaveProperty("toolPermissions");
    });

    it("두 조직: 다른 조직의 배포된 에이전트의 도구 권한은 바꾸지 못하고, 보관한 배포된 에이전트도 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const deployment = await hireOne(store, A);

        expect(await store.updateAgentInstance(B, deployment.id, { toolPermissions: { builtin: { bash: "off" } } }, "2026-11-05T01:00:00.000Z")).toBeUndefined();
        expect(await store.getAgentInstance(A, deployment.id)).not.toHaveProperty("toolPermissions");
        await store.updateAgentInstance(A, deployment.id, { status: "archived" }, "2026-11-05T02:00:00.000Z");
        expect(await store.updateAgentInstance(A, deployment.id, { toolPermissions: { builtin: { bash: "off" } } }, "2026-11-05T03:00:00.000Z")).toBe("archived");
    });

    it("실행은 시작으로 잡히고 세션 번호나 오류로 끝나며, 끝난 실행은 다시 끝내지 못하고, 기록은 최근 것이 앞이다", async () =>
    {
        const store = await ready();
        const deployment = await hireOne(store, A);
        const opened = await store.createSession(session(A, "README 의 오타를 고쳐 줘", "2026-11-05T01:00:00.000Z", { instanceId: deployment.id }));
        const manual = await store.startRun(A, { id: id(), deploymentId: deployment.id, trigger: "manual", startedAt: "2026-11-05T01:00:00.000Z" });
        const error = { type: "initial_message_missing_error", message: "초기 메시지가 없어요." };

        expect(manual).toMatchObject({ tenantId: A, deploymentId: deployment.id, trigger: "manual", status: "started", startedAt: "2026-11-05T01:00:00.000Z" });
        expect(Object.keys(manual ?? {}).filter((key) => ["sessionId", "error", "scheduledAt", "eventId", "settledAt"].includes(key))).toEqual([]);
        expect(await store.settleRun(A, manual?.id ?? "", { sessionId: opened.id }, "2026-11-05T01:00:01.000Z"))
            .toMatchObject({ status: "succeeded", sessionId: opened.id, settledAt: "2026-11-05T01:00:01.000Z" });
        expect(await store.settleRun(A, manual?.id ?? "", { error }, "2026-11-05T01:00:02.000Z")).toBeUndefined();

        const hook = await store.startRun(A, { id: id(), deploymentId: deployment.id, trigger: "webhook", eventId: "msg_1", startedAt: "2026-11-05T02:00:00.000Z" });

        expect(await store.settleRun(A, hook?.id ?? "", { error }, "2026-11-05T02:00:01.000Z")).toMatchObject({ status: "failed", error, eventId: "msg_1" });
        expect((await store.listRuns(A, deployment.id)).map((run) => [run.id, run.status])).toEqual([[hook?.id, "failed"], [manual?.id, "succeeded"]]);
        expect((await store.listRuns(A, deployment.id, 1)).map((run) => run.id)).toEqual([hook?.id]);
    });

    it("같은 배포의 같은 예약 시각과 같은 웹훅 이벤트 번호는 한 번만 실행으로 잡힌다", async () =>
    {
        const store = await ready();
        const deployment = await hireOne(store, A);
        const other = await hireOne(store, A, "다른 배포");
        const scheduled = (deploymentId: string) => store.startRun(A, { id: id(), deploymentId, trigger: "schedule", scheduledAt: "2026-11-05T00:00:00.000Z", startedAt: "2026-11-05T00:00:12.000Z" });
        const hooked = (deploymentId: string) => store.startRun(A, { id: id(), deploymentId, trigger: "webhook", eventId: "msg_same", startedAt: "2026-11-05T00:00:12.000Z" });

        expect(await scheduled(deployment.id)).toMatchObject({ trigger: "schedule", scheduledAt: "2026-11-05T00:00:00.000Z" });
        expect(await scheduled(deployment.id)).toBeUndefined();
        expect(await scheduled(other.id)).toMatchObject({ deploymentId: other.id });
        expect(await hooked(deployment.id)).toMatchObject({ eventId: "msg_same" });
        expect(await hooked(deployment.id)).toBeUndefined();
        expect(await store.listRuns(A, deployment.id)).toHaveLength(2);
    });

    it("다른 테넌트의 배포에는 실행을 잡지 못하고, 그 기록도 읽거나 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const deployment = await hireOne(store, A);
        const run = await store.startRun(A, { id: id(), deploymentId: deployment.id, trigger: "manual", startedAt: "2026-11-05T01:00:00.000Z" });

        expect(await store.startRun(B, { id: id(), deploymentId: deployment.id, trigger: "manual", startedAt: "2026-11-05T01:00:00.000Z" })).toBeUndefined();
        expect(await store.listRuns(B, deployment.id)).toEqual([]);
        expect(await store.settleRun(B, run?.id ?? "", { error: { type: "x", message: "남의 것" } }, "2026-11-05T01:00:01.000Z")).toBeUndefined();
    });

    it("세션을 삭제하면 실행 기록은 남고 세션 번호만 빠진다", async () =>
    {
        const store = await ready();
        const deployment = await hireOne(store, A);
        const opened = await store.createSession(session(A, "삭제할 세션", "2026-11-05T01:00:00.000Z", { instanceId: deployment.id }));
        const run = await store.startRun(A, { id: id(), deploymentId: deployment.id, trigger: "manual", startedAt: "2026-11-05T01:00:00.000Z" });

        await store.settleRun(A, run?.id ?? "", { sessionId: opened.id }, "2026-11-05T01:00:01.000Z");
        await store.deleteSession(A, opened.id);

        const [kept] = await store.listRuns(A, deployment.id);

        expect(kept).toMatchObject({ id: run?.id, status: "succeeded" });
        expect(kept === undefined || "sessionId" in kept).toBe(false);
    });
};
