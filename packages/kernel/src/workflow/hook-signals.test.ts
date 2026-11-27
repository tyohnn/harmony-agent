import { afterAll, beforeAll, describe, expect, it } from "vitest";

// ⚠ 시스템 도구 목록을 먼저 읽는다. 다른 커널 모듈을 먼저 읽으면 도구 묶음 사이의 고리가 덜 선 채 읽힌다
import "../system-tools/index";
import { LOCAL_USER, type KernelConfig } from "../config";
import { signHook } from "../hooks";
import { openBoard } from "../testing/board";
import { hireInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";

import { installWorkflowLauncher } from "./execute";
import { receiveWorkflowSignal } from "./hook-signals";
import { deployProjectWorkflow } from "./projects";
import { projectWorkflowHookSecret } from "./triggers";

/**
 * 밖에서 서명해 넣는 신호의 시나리오(2026-11-27). 보내는 쪽이 실행 번호를 함께 보내 그 실행 하나의 `ctx.waitFor(이름)` 에 넣는다.
 *
 * 조직: 소유자 「나」(프로젝트를 만든 사람). 실행은 붙들어 두고 기다림은 DB 에 바로 연다(노드가 여는 길은 `waits.test.ts`).
 */
let temp: TempRoot;
let me: KernelConfig;

const ME = { userId: LOCAL_USER.id, name: LOCAL_USER.name };
const NOW = new Date();
const LATER = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);

const SOURCE = `import { defineWorkflow } from "@harmony/workflow";

export default defineWorkflow({
    name: "견적 받기",
    async run(ctx)
    {
        return ctx.waitFor("quote", { timeout: "1d" });
    },
});
`;

const signed = (secret: string, id: string, body: string, now: Date = NOW) =>
{
    const timestamp = String(Math.floor(now.getTime() / 1000));

    return { headers: { id, timestamp, signature: signHook(secret, id, timestamp, body) }, body };
};

/** 견적을 기다리는 실행 하나와 그 워크플로의 비밀. 기다림은 `names` 차례로 열고, `external` 이 아니면 밖의 신호를 받지 않는 자리다 */
const waiting = async (board: string, names: ReadonlyArray<string> = ["quote"], external = true) =>
{
    const { scope } = await openBoard(me, board, { coordinator: await hireInLedger(me, `${board} 코디네이터`), invitees: [] }, ME);
    const outcome = await deployProjectWorkflow(scope.projectId, SOURCE, ME.userId, me);
    const workflowId = outcome.kind === "ok" ? outcome.workflow.id : "";
    const run = await me.store.startWorkflowRun(me.tenantId, { id: crypto.randomUUID(), workflowId, startedBy: "manual", input: {}, now: NOW.toISOString() });
    const runId = run?.id ?? "";

    for (const [index, name] of names.entries())
    {
        await me.store.openWorkflowWait(me.tenantId, runId, { index, kind: "signal", name, ...(external ? { detail: { external: true } } : {}), now: NOW.toISOString(), deadline: LATER.toISOString() });
    }

    const secret = await projectWorkflowHookSecret(scope.projectId, workflowId, { rotate: false }, me);

    return { workflowId, runId, secret: typeof secret === "string" ? "" : secret.secret };
};

beforeAll(() =>
{
    installWorkflowLauncher(async () => undefined);
    temp = tempRoot("kernel-workflow-hook-signals-");
    me = temp.config;
});

afterAll(() =>
{
    installWorkflowLauncher(undefined);
    temp.cleanup();
});

describe("밖에서 넣는 신호", () =>
{
    it("서명한 신호는 그 실행에서 그 이름을 기다리는 가장 앞의 자리에 본문을 값으로 넣는다(webhook() 이 없는 워크플로도)", async () =>
    {
        const { workflowId, runId, secret } = await waiting("견적", ["quote", "quote"]);

        expect(await receiveWorkflowSignal({ workflowId, runId, signal: "quote" }, signed(secret, "msg_1", "{\"price\":120}"), me)).toEqual({ kind: "delivered", index: 0 });
        expect(await me.store.listWorkflowWaits(me.tenantId, runId)).toMatchObject([
            { index: 0, answer: { price: 120 }, answeredBy: "webhook:msg_1" },
            { index: 1 },
        ]);
        expect((await me.store.listWorkflowWaits(me.tenantId, runId))[1]?.answer).toBeUndefined();
    });

    it("같은 webhook-id 로 다시 오면 다음 자리를 채우지 않고 duplicate 로 답한다", async () =>
    {
        const { workflowId, runId, secret } = await waiting("다시 보냄", ["quote", "quote"]);

        await receiveWorkflowSignal({ workflowId, runId, signal: "quote" }, signed(secret, "msg_1", "\"첫 견적\""), me);

        expect(await receiveWorkflowSignal({ workflowId, runId, signal: "quote" }, signed(secret, "msg_1", "\"첫 견적\""), me)).toEqual({ kind: "duplicate" });
        expect((await me.store.listWorkflowWaits(me.tenantId, runId))[1]?.answer).toBeUndefined();
        expect(await receiveWorkflowSignal({ workflowId, runId, signal: "quote" }, signed(secret, "msg_2", "둘째 견적"), me)).toEqual({ kind: "delivered", index: 1 });
    });

    it("같은 webhook-id 가 동시에 두 번 와도 한 자리에만 넣고 나머지는 duplicate 다", async () =>
    {
        const { workflowId, runId, secret } = await waiting("겹쳐 보냄", ["quote", "quote"]);
        const send = () => receiveWorkflowSignal({ workflowId, runId, signal: "quote" }, signed(secret, "msg_1", "\"견적\""), me);

        const results = await Promise.all([send(), send()]);

        expect(results.map((result) => result.kind).sort()).toEqual(["delivered", "duplicate"]);
        expect((await me.store.listWorkflowWaits(me.tenantId, runId)).filter((wait) => wait.answeredBy === "webhook:msg_1")).toHaveLength(1);
    });

    it("밖의 신호는 ctx.waitFor 가 external: true 로 밝힌 자리에만 들어가고, 아니면 기다리는 자리가 없는 것과 같다", async () =>
    {
        const { workflowId, runId, secret } = await waiting("안쪽 신호", ["quote"], false);

        expect(await receiveWorkflowSignal({ workflowId, runId, signal: "quote" }, signed(secret, "msg_1", "{}"), me)).toEqual({ kind: "no_wait" });
        expect((await me.store.listWorkflowWaits(me.tenantId, runId))[0]?.closedAt).toBeUndefined();
    });

    it("틀린 서명 · 비밀이 없는 워크플로 · 없는 워크플로는 같은 거절이고, 다른 워크플로의 실행은 서명을 확인한 뒤에만 missing 이다", async () =>
    {
        const { workflowId, runId, secret } = await waiting("거절");
        const other = await waiting("다른 워크플로");
        const { scope } = await openBoard(me, "비밀 없음", { coordinator: await hireInLedger(me, "비밀 없음 코디네이터"), invitees: [] }, ME);
        const bare = await deployProjectWorkflow(scope.projectId, SOURCE, ME.userId, me);
        const bareId = bare.kind === "ok" ? bare.workflow.id : "";

        expect(await receiveWorkflowSignal({ workflowId, runId, signal: "quote" }, signed("whsec_dGxsbA==", "msg_1", "{}"), me)).toEqual({ kind: "rejected" });
        expect(await receiveWorkflowSignal({ workflowId: bareId, runId, signal: "quote" }, signed(secret, "msg_1", "{}"), me)).toEqual({ kind: "rejected" });
        expect(await receiveWorkflowSignal({ workflowId: crypto.randomUUID(), runId, signal: "quote" }, signed(secret, "msg_1", "{}"), me)).toEqual({ kind: "rejected" });
        expect(await receiveWorkflowSignal({ workflowId, runId: other.runId, signal: "quote" }, signed("whsec_dGxsbA==", "msg_1", "{}"), me)).toEqual({ kind: "rejected" });
        expect(await receiveWorkflowSignal({ workflowId, runId: other.runId, signal: "quote" }, signed(secret, "msg_1", "{}"), me)).toEqual({ kind: "missing" });
        expect((await me.store.listWorkflowWaits(me.tenantId, other.runId))[0]?.answer).toBeUndefined();
    });

    it("그 이름을 기다리는 자리가 없으면 no_wait, 끝난 실행이면 ended 로 답한다", async () =>
    {
        const { workflowId, runId, secret } = await waiting("기다림 없음");

        expect(await receiveWorkflowSignal({ workflowId, runId, signal: "invoice" }, signed(secret, "msg_1", "{}"), me)).toEqual({ kind: "no_wait" });

        await me.store.finishWorkflowRun(me.tenantId, runId, { status: "done", result: null }, NOW.toISOString());

        expect(await receiveWorkflowSignal({ workflowId, runId, signal: "quote" }, signed(secret, "msg_2", "{}"), me)).toEqual({ kind: "ended" });
    });
});
