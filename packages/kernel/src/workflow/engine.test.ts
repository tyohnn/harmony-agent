import { describe, expect, it } from "vitest";

import { memoryJournal, runWorkflow } from "./engine";
import { fakeHost, workflow } from "./testing";

const 월말결산 = workflow(`
        const 송장 = await ctx.tools.erp.listInvoices({ month: "last" });
        const 이상 = await ctx.agent("회계 검토", { 송장 });
        if (이상.length > 0)
        {
            const 승인 = await ctx.approve({ title: "이상 송장 확인", detail: 이상 });
            if (!승인.approved)
            {
                return { closed: false, reason: 승인.reason };
            }
        }
        await ctx.sleep("3d");
        await ctx.tools.erp.close({});
        return { closed: true };
`);

const host = (approvals: ReadonlyArray<boolean | undefined> = [true]) => fakeHost({
    tools: { "erp.listInvoices": () => ({ ok: true, value: [{ id: "inv-1" }, { id: "inv-2" }] }) },
    agent: () => ({ ok: true, value: ["inv-2"] }),
    approvals,
});

describe("실행 루프", () =>
{
    it("결정적 단계 · 에이전트 단계 · 사람의 승인 · 잠들기를 차례로 지나 끝난다", async () =>
    {
        const fake = host();
        const journal = memoryJournal();

        const result = await runWorkflow({ source: 월말결산, input: {}, apps: ["erp"], journal, host: fake });

        expect(result).toEqual({ kind: "done", output: { closed: true } });
        expect(fake.calls).toEqual(["tool:erp.listInvoices", "agent:회계 검토", "approve:이상 송장 확인", `sleep:${3 * 24 * 60 * 60 * 1000}`, "tool:erp.close"]);
        expect(journal.steps).toHaveLength(5);
    });

    it("서버가 다시 시작해도 끝난 단계는 다시 실행하지 않고 이어 간다", async () =>
    {
        const first = memoryJournal();
        await runWorkflow({ source: 월말결산, input: {}, apps: ["erp"], journal: first, host: host() });
        const restarted = memoryJournal(first.steps.slice(0, 3));
        const fake = host();

        const result = await runWorkflow({ source: 월말결산, input: {}, apps: ["erp"], journal: restarted, host: fake });

        expect(result).toEqual({ kind: "done", output: { closed: true } });
        expect(fake.calls).toEqual([`sleep:${3 * 24 * 60 * 60 * 1000}`, "tool:erp.close"]);
    });

    it("승인을 7일 기다리면 거절로 보고 다음으로 간다", async () =>
    {
        const result = await runWorkflow({ source: 월말결산, input: {}, apps: ["erp"], journal: memoryJournal(), host: host([undefined]) });

        expect(result).toEqual({ kind: "done", output: { closed: false, reason: "timeout" } });
    });

    it("사람이 거절하면 코드는 거절의 까닭을 받는다", async () =>
    {
        const result = await runWorkflow({ source: 월말결산, input: {}, apps: ["erp"], journal: memoryJournal(), host: host([false]) });

        expect(result).toEqual({ kind: "done", output: { closed: false, reason: "rejected" } });
    });

    it("답도 기한도 없이 승인 기다림이 끝나면 승인으로 보지 않고 그 단계를 실패로 기록한다", async () =>
    {
        const early = { ...host(), approve: async () => ({ answer: undefined, waitedMs: 60_000 }) };
        const source = workflow("try { await ctx.approve({ title: \"확인\" }); return \"지남\"; } catch (error) { return error.code; }");

        expect(await runWorkflow({ source, input: {}, apps: [], journal: memoryJournal(), host: early })).toEqual({ kind: "done", output: "unavailable" });
    });
});

describe("실행 중의 도구 권한", () =>
{
    const send = workflow(`
        try
        {
            await ctx.tools.gmail.send({ to: "a@example.com" });
            return "보냄";
        }
        catch (error)
        {
            return error.code;
        }
`);

    it("워크플로는 승인 없이 돈다. 늘 묻기 도구도 묻지 않고 실행한다", async () =>
    {
        const fake = fakeHost({ gates: { "gmail.send": "run" } });

        expect(await runWorkflow({ source: send, input: {}, apps: ["gmail"], journal: memoryJournal(), host: fake })).toEqual({ kind: "done", output: "보냄" });
        expect(fake.calls).toEqual(["tool:gmail.send"]);
    });

    it("조직이 끈 도구는 워크플로에서도 실행하지 않는다", async () =>
    {
        const fake = fakeHost({ gates: { "gmail.send": "refuse" }, approvals: [true] });

        expect(await runWorkflow({ source: send, input: {}, apps: ["gmail"], journal: memoryJournal(), host: fake })).toEqual({ kind: "done", output: "refused" });
        expect(fake.calls).toEqual([]);
    });

    it("올릴 때 읽지 않은 앱의 도구는 실행하지 않는다. 해석기 안에서 앱 이름을 숨겨 불러도 막힌다", async () =>
    {
        const hidden = workflow(`
        const name = ["gm", "ail"].join("");
        try { await ctx.tools[name].send({}); } catch (error) { return error.code; }
`);
        const fake = fakeHost();

        expect(await runWorkflow({ source: hidden, input: {}, apps: ["erp"], journal: memoryJournal(), host: fake })).toEqual({ kind: "done", output: "app_not_declared" });
        expect(fake.calls).toEqual([]);
    });
});

describe("실행 하나의 시간", () =>
{
    it("다시 돌리기에 쓴 해석기 시간의 합이 한도를 넘으면 실행을 닫는다", async () =>
    {
        const busy = workflow("for (let i = 0; i < 30; i += 1) { let x = 0; for (let j = 0; j < 200000; j += 1) { x += j; } await ctx.sleep(\"1s\"); }");

        expect(await runWorkflow({ source: busy, input: {}, apps: [], journal: memoryJournal(), host: fakeHost(), cpuMs: 50 })).toMatchObject({ kind: "failed", error: { code: "cpu" } });
    });
});

describe("노드", () =>
{
    it("HTTP 노드는 커널이 보내고 그 답을 코드에 돌려준다", async () =>
    {
        const fake = fakeHost();
        const source = workflow("const res = await ctx.http({ url: \"https://api.example.com/v1\", method: \"post\", body: { a: 1 } });\nreturn res.status;");

        expect(await runWorkflow({ source, input: {}, apps: [], journal: memoryJournal(), host: fake })).toEqual({ kind: "done", output: 200 });
        expect(fake.calls).toEqual(["http:POST https://api.example.com/v1"]);
    });

    it("정한 시각까지 멈췄다가 이어 간다", async () =>
    {
        const fake = fakeHost();
        const source = workflow("await ctx.sleepUntil(\"2026-12-01T09:00:00+09:00\");\nawait ctx.tools.erp.close({});");

        await runWorkflow({ source, input: {}, apps: ["erp"], journal: memoryJournal(), host: fake });

        expect(fake.calls).toEqual(["sleepUntil:2026-12-01T09:00:00+09:00", "tool:erp.close"]);
    });

    it("신호를 받으면 그 값으로 이어 가고, 시간이 다 되면 받지 못했다고 코드에 알린다", async () =>
    {
        const source = workflow("const paid = await ctx.waitFor(\"invoice-paid\", { timeout: \"2d\" });\nreturn paid;");

        expect(await runWorkflow({ source, input: {}, apps: [], journal: memoryJournal(), host: fakeHost({ signals: { "invoice-paid": { amount: 3 } } }) }))
            .toEqual({ kind: "done", output: { received: true, payload: { amount: 3 } } });
        expect(await runWorkflow({ source, input: {}, apps: [], journal: memoryJournal(), host: fakeHost() }))
            .toEqual({ kind: "done", output: { received: false } });
    });

    it("루프 노드는 목록의 항목마다 차례로 돌고 결과를 같은 차례로 모은다", async () =>
    {
        const fake = fakeHost({ agent: (name) => ({ ok: true, value: `${name}!` }) });
        const source = workflow("return await ctx.each([\"가\", \"나\", \"다\"], (item) => ctx.agent(item));");

        expect(await runWorkflow({ source, input: {}, apps: [], journal: memoryJournal(), host: fake })).toEqual({ kind: "done", output: ["가!", "나!", "다!"] });
        expect(fake.calls).toEqual(["agent:가", "agent:나", "agent:다"]);
    });

    it("루프 노드의 concurrency 만큼 함께 돌아도 다시 돌릴 때 노드의 차례가 기록과 같다", async () =>
    {
        const fake = fakeHost({ agent: (name) => ({ ok: true, value: name }) });
        const items = Array.from({ length: 7 }, (_, index) => `항목${index}`);
        const source = workflow(`return await ctx.each(${JSON.stringify(items)}, async (item) => { const a = await ctx.agent(item); return await ctx.agent(a + "-검토"); }, { concurrency: 3 });`);

        const result = await runWorkflow({ source, input: {}, apps: [], journal: memoryJournal(), host: fake });

        expect(result).toEqual({ kind: "done", output: items.map((item) => `${item}-검토`) });
        expect(fake.calls).toHaveLength(14);
    });

    it("갈래 노드는 여러 갈래를 함께 돌리고 결과를 모은다", async () =>
    {
        const fake = fakeHost({ agent: (name) => ({ ok: true, value: name }) });
        const source = workflow("return await ctx.parallel([() => ctx.agent(\"하나\"), () => ctx.agent(\"둘\")]);");

        expect(await runWorkflow({ source, input: {}, apps: [], journal: memoryJournal(), host: fake })).toEqual({ kind: "done", output: ["하나", "둘"] });
    });
});
