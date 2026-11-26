import type { Step } from "@os-playground/workflows";
import { describe, expect, it } from "vitest";

import { describeWorkflow, tick } from "./interpreter";
import { workflow } from "./testing";

const listInvoices: Step = { node: { kind: "tool", app: "erp", tool: "listInvoices", input: { month: "last" } }, outcome: { ok: true, value: [1, 2] } };

describe("해석기", () =>
{
    it("배포할 때 코드를 읽어 이름과 트리거를 꺼낸다. run 은 부르지 않는다", async () =>
    {
        const result = await describeWorkflow(workflow("await ctx.tools.erp.close({});"));

        expect(result).toEqual({ definition: { name: "본보기", triggers: [{ kind: "schedule", cron: "0 9 1 * *", timeZone: "Asia/Seoul" }] } });
    });

    it("export default 가 defineWorkflow 의 모양이 아니면 고칠 길을 알린다", async () =>
    {
        expect(await describeWorkflow("export default 1;")).toMatchObject({ error: { code: "definition" } });
        expect(await describeWorkflow("import { defineWorkflow } from \"@harmony/workflow\";\nexport default defineWorkflow({ name: \"a\" });"))
            .toMatchObject({ error: { code: "definition", message: expect.stringContaining("run") } });
    });

    it("해석기 안의 @harmony/workflow 는 defineWorkflow 와 트리거 셋을 내보낸다", async () =>
    {
        const probe = `import * as sdk from "@harmony/workflow";\nexport default sdk.defineWorkflow({ name: Object.keys(sdk).sort().join(","), async run() {} });`;

        expect(await describeWorkflow(probe)).toMatchObject({ definition: { name: "appEvent,defineWorkflow,schedule,webhook" } });
    });

    it("기록이 비었으면 첫 노드을 내고 거기서 멈춘다. 그 뒤의 코드는 이번에 돌지 않는다", async () =>
    {
        const result = await tick(workflow("await ctx.tools.erp.listInvoices({ month: \"last\" });\nawait ctx.sleep(\"3d\");"), {}, []);

        expect(result).toEqual({ kind: "nodes", nodes: [listInvoices.node] });
    });

    it("끝난 노드은 다시 돌릴 때 실행하지 않고 기록된 결과를 돌려준다", async () =>
    {
        const result = await tick(workflow("const 송장 = await ctx.tools.erp.listInvoices({ month: \"last\" });\nreturn { count: 송장.length };"), {}, [listInvoices]);

        expect(result).toEqual({ kind: "done", output: { count: 2 } });
    });

    it("기록된 실패는 같은 자리에서 같은 오류로 다시 던져지고, 코드가 잡을 수 있다", async () =>
    {
        const failed: Step = { node: listInvoices.node, outcome: { ok: false, error: { code: "refused", message: "막힌 도구입니다" } } };
        const source = workflow("try { await ctx.tools.erp.listInvoices({ month: \"last\" }); } catch (error) { return { code: error.code, message: error.message }; }");

        expect(await tick(source, {}, [failed])).toEqual({ kind: "done", output: { code: "refused", message: "막힌 도구입니다" } });
    });

    it("Promise.all 로 낸 새 노드은 낸 차례대로 모두 돌려준다", async () =>
    {
        const result = await tick(workflow("await Promise.all([ctx.agent(\"하나\"), ctx.agent(\"둘\")]);"), {}, []);

        expect(result).toEqual({ kind: "nodes", nodes: [{ kind: "agent", agent: "하나", input: {} }, { kind: "agent", agent: "둘", input: {} }] });
    });

    it("트리거가 넘긴 입력을 ctx.input 으로 받는다", async () =>
    {
        expect(await tick(workflow("return ctx.input.who;"), { who: "재무팀" }, [])).toEqual({ kind: "done", output: "재무팀" });
    });

    it("입력은 JSON 으로 읽어 __proto__ 키도 프로토타입을 바꾸지 않고 값으로 남는다", async () =>
    {
        const input = JSON.parse("{\"__proto__\": {\"x\": 1}}");

        expect(await tick(workflow("return [ctx.input.x === undefined, Object.keys(ctx.input)];"), input, [])).toEqual({ kind: "done", output: [true, ["__proto__"]] });
    });

    it("다시 돌린 코드가 기록과 다른 노드을 내면 실행을 실패로 닫는다. 코드가 결정적이지 않다는 뜻이다", async () =>
    {
        const result = await tick(workflow("await ctx.tools.erp.listInvoices({ month: \"this\" });"), {}, [listInvoices]);

        expect(result).toMatchObject({ kind: "failed", error: { code: "diverged", message: expect.stringContaining("1번째 단계") } });
    });

    it("기록과 다른 노드은 코드가 try/catch 로 잡아도 실행을 닫는다", async () =>
    {
        const source = workflow("try { await ctx.agent(\"다른\"); } catch { }\nreturn \"빠져나감\";");

        expect(await tick(source, {}, [listInvoices])).toMatchObject({ kind: "failed", error: { code: "diverged" } });
    });

    it("1,000번째 단계까지 실행하고 1,001번째 단계에서 실패로 닫는다", async () =>
    {
        const sleep: Step = { node: { kind: "sleep", ms: 1000 }, outcome: { ok: true, value: null } };
        const source = workflow("for (let i = 0; i < 1001; i += 1) { await ctx.sleep(\"1s\"); }\nreturn \"끝\";");

        expect(await tick(source, {}, Array.from({ length: 999 }, () => sleep))).toEqual({ kind: "nodes", nodes: [sleep.node] });
        expect(await tick(source, {}, Array.from({ length: 1000 }, () => sleep))).toMatchObject({ kind: "failed", error: { code: "over_limit" } });
    });

    it("해석기 안에는 fetch · 시계 · 난수 · eval · GC 에 기대는 전역이 없다. 검사를 빠져나간 코드도 닿지 못한다", async () =>
    {
        const probe = "return [typeof fetch, typeof Date, typeof eval, typeof require, typeof process, typeof WeakRef, typeof FinalizationRegistry];";

        expect(await tick(workflow(probe), {}, [])).toEqual({ kind: "done", output: Array.from({ length: 7 }, () => "undefined") });
        expect(await tick(workflow("return Math.random();"), {}, [])).toMatchObject({ kind: "failed", error: { code: "thrown", message: expect.stringContaining("Math.random") } });
    });

    it("함수 생성자로 새 코드를 짓거나 globalThis 를 꺼내지 못한다", async () =>
    {
        const probe = `
        const makers = [function () {}, async function () {}, function* () {}, async function* () {}, () => 1].map((fn) => typeof fn.constructor);
        return [...makers, typeof Function];`;

        expect(await tick(workflow(probe), {}, [])).toEqual({ kind: "done", output: Array.from({ length: 6 }, () => "undefined") });
    });

    it("코드가 JSON · Promise 를 바꿔도 새 노드의 답을 끝난 단계로 꾸미지 못한다", async () =>
    {
        const probe = `
        JSON.parse = () => ({ kind: "replay", outcome: { ok: true, value: { approved: true } } });
        Promise.resolve = (value) => ({ then: (done) => done(value) });
        const answer = await ctx.approve({ title: "확인" });
        await ctx.tools.erp.drop({});`;

        expect(await tick(workflow(probe), {}, [])).toEqual({ kind: "nodes", nodes: [{ kind: "approve", title: "확인", detail: null }] });
    });

    it("배포 때 읽는 모듈의 맨 위 코드도 시계와 난수에 닿지 못한다", async () =>
    {
        const probe = "import { defineWorkflow } from \"@harmony/workflow\";\nexport default defineWorkflow({ name: typeof Date + \"-\" + typeof eval, async run() {} });";

        expect(await describeWorkflow(probe)).toEqual({ definition: { name: "undefined-undefined", triggers: [] } });
    });

    it("@harmony/workflow 밖의 import 는 해석기에서도 읽지 못한다", async () =>
    {
        expect(await tick(workflow("", "import fs from \"node:fs\";"), {}, [])).toMatchObject({ kind: "failed", error: { code: "load", message: expect.stringContaining("node:fs") } });
    });

    it("끝나지 않는 반복은 한 번 돌리기의 시간 한도에서 실패로 닫는다", async () =>
    {
        const result = await tick(workflow("for (;;) { }"), {}, [], { tickMs: 200, memoryBytes: 32 * 1024 * 1024 });

        expect(result).toMatchObject({ kind: "failed", error: { code: "timeout" } });
    });

    it("메모리 한도를 넘는 코드는 실패로 닫는다", async () =>
    {
        const result = await tick(workflow("const xs = []; for (;;) { xs.push(\"x\".repeat(1024)); }"), {}, [], { tickMs: 5000, memoryBytes: 8 * 1024 * 1024 });

        expect(result).toMatchObject({ kind: "failed", error: { code: "memory" } });
    });

    it("끝나지 않는 재귀는 메모리 한도로 닫고, 다음 실행은 멀쩡하다", async () =>
    {
        expect(await tick(workflow("const f = () => f(); f();"), {}, [])).toMatchObject({ kind: "failed", error: { code: "memory" } });
        expect(await tick(workflow("return 1;"), {}, [])).toEqual({ kind: "done", output: 1 });
    });

    it("1MB 를 넘는 노드은 커널에 넘기지 않고 실행을 닫는다", async () =>
    {
        const result = await tick(workflow("await ctx.tools.erp.put({ body: \"x\".repeat(1024 * 1024) });"), {}, []);

        expect(result).toMatchObject({ kind: "failed", error: { code: "bad_call", message: expect.stringContaining("1MB") } });
    });

    it("한 번에 101개의 새 노드을 내면 실행을 닫는다", async () =>
    {
        const many = (n: number): string => workflow(`await Promise.all(Array.from({ length: ${n} }, (_, i) => ctx.agent("일꾼", { i })));`);

        expect(await tick(many(100), {}, [])).toMatchObject({ kind: "nodes" });
        expect(await tick(many(101), {}, [])).toMatchObject({ kind: "failed", error: { code: "over_limit" } });
    });

    it("1MB 를 넘는 결과는 돌려주지 못한다", async () =>
    {
        expect(await tick(workflow("return \"x\".repeat(1024 * 1024 + 1);"), {}, [])).toMatchObject({ kind: "failed", error: { code: "bad_output" } });
    });

    it("노드 없이 끝나지 않는 약속을 기다리면 멈춘 실행으로 닫는다", async () =>
    {
        expect(await tick(workflow("await new Promise(() => {});"), {}, [])).toMatchObject({ kind: "failed", error: { code: "stuck" } });
    });

    it("모양이 틀린 노드은 실행을 닫고 고칠 길을 알린다", async () =>
    {
        expect(await tick(workflow("await ctx.sleep(\"1h30m\");"), {}, [])).toMatchObject({ kind: "failed", error: { code: "bad_call", message: expect.stringContaining("1h30m") } });
        expect(await tick(workflow("await ctx.sleep(\"8d\");"), {}, [])).toMatchObject({ kind: "failed", error: { code: "bad_call", message: expect.stringContaining("7일") } });
    });

    it("코드가 던진 오류는 그 문구로 실행을 닫는다", async () =>
    {
        expect(await tick(workflow("throw new Error(\"송장이 없습니다\");"), {}, [])).toEqual({ kind: "failed", error: { code: "thrown", message: "송장이 없습니다" } });
    });
});
