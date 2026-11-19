import { randomUUID } from "node:crypto";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { Decision, SessionEvent } from "@os-playground/session";

import { ensureTenant, localConfig, type KernelConfig } from "./config";
import { answer, pendingAnswers, failTurn, runSlice, settleTurn, type SliceInput } from "./durable";
import { interruptSession } from "./turn-controls";
import { approvalToken, installDurable, type DurableTurn } from "./durable-port";
import { whenIdle } from "./idle";
import { flushSession, forgetSessions, live, loadSession } from "./registry";
import { TAIL_MS } from "./session-tail";
import type { SliceOutcome } from "./slice";
import { realTurn, type RealTurnInput } from "./turn-real";
import { sendMessage } from "./turns";

/**
 * 턴을 Workflow 의 단계로 나눠 실행하는 커널 쪽 몸통(`durable.ts`). 실물 몸통(`realTurn`)은 갈음하고, DB · 대기열 · 이어 가기 글 · 다른 인스턴스로 온
 * 승인의 답을 잰다. 다른 인스턴스는 메모리의 세션을 잊는 것(`forgetSessions`)으로 갈음한다.
 */
vi.mock("./turn-real", async (original) => ({ ...(await original<typeof import("./turn-real")>()), realTurn: vi.fn() }));

const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "real", CLAUDE_API_KEY: "키" });
// ⚠ 사람 없이 호출하는 쪽은 모든 세션을 보지만 사람이 시작한 턴의 승인은 하지 못한다
const system: KernelConfig = { ...config, principal: { kind: "system", via: "hook" } };
const realTurnMock = vi.mocked(realTurn);

interface FakePort
{
    readonly started: Array<DurableTurn>;
    readonly resumed: Array<readonly [string, Decision]>;
}

const fakePort = (found = true): FakePort =>
{
    const port: FakePort = { started: [], resumed: [] };

    installDurable({
        start: async (turn) =>
        {
            port.started.push(turn);
        },
        resume: async (token, decision) =>
        {
            port.resumed.push([token, decision]);

            return found;
        },
    });

    return port;
};

const realSession = async (): Promise<string> =>
{
    const id = randomUUID();

    await config.store.createSession({ id, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "", model: "m", recordedAt: new Date().toISOString(), sdkVersion: "0", mode: "real" }, createdAt: new Date().toISOString() });

    return id;
};

const ledgerOf = async (id: string): Promise<ReadonlyArray<SessionEvent>> => (await config.store.readEvents(id)).map((entry) => entry.event);

const append = (id: string, event: SessionEvent): Promise<void> => config.store.appendEvent(id, { kind: "event", at: 1, event }, new Date().toISOString());

const finished: SessionEvent = { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };

beforeAll(async () =>
{
    await ensureTenant(config);
});

afterEach(() =>
{
    installDurable(undefined);
    realTurnMock.mockReset();
    vi.unstubAllEnvs();
});

describe("워크플로에 넘기는 턴", () =>
{
    it("실물 세션의 말은 user.said 를 DB 에 낸 뒤 실행을 열고, 이 서버는 턴을 실행하지 않아 곧바로 쉰다", async () =>
    {
        const port = fakePort();
        const id = await realSession();

        expect(await sendMessage(id, { text: "README 고쳐 줘" }, config)).toBe("sent");
        await vi.waitFor(() => expect(port.started).toHaveLength(1));
        expect(port.started[0]).toMatchObject({ tenantId: config.tenantId, sessionId: id, start: 0, index: 0, message: { text: "README 고쳐 줘" } });
        expect(await ledgerOf(id)).toEqual([expect.objectContaining({ kind: "user.said", text: "README 고쳐 줘" })]);
        expect(live().get(id)?.turn).toBeUndefined();
        await whenIdle(id);
        expect(realTurnMock).not.toHaveBeenCalled();
    });

    it("워크플로의 턴이 실행되는 동안 온 말은 DB 의 대기열에 서고, 끝난 턴의 정리가 그 말로 다음 턴을 연다", async () =>
    {
        const port = fakePort();
        const id = await realSession();

        await sendMessage(id, { text: "하나" }, config);
        await vi.waitFor(() => expect(port.started).toHaveLength(1));
        expect(await sendMessage(id, { text: "둘" }, config)).toBe("queued");
        expect(live().get(id)?.queue).toEqual([]);
        expect((await ledgerOf(id)).map((event) => event.kind)).toEqual(["user.said", "user.queued"]);

        await append(id, finished);

        const [first] = port.started;
        const next = first === undefined ? undefined : await settleTurn(first);

        expect(next).toMatchObject({ sessionId: id, start: 3, index: 1, message: { text: "둘" } });
        expect((await ledgerOf(id)).at(-1)).toMatchObject({ kind: "user.said", text: "둘", queueId: expect.any(String) });
        expect(next === undefined ? "없음" : await settleTurn(next)).toBeUndefined();
    });

    it("대기열에서 꺼낸 스레드 끝 알림은 그 표시(wake)를 잃지 않고, 보낸 사람 없이 다음 턴을 연다", async () =>
    {
        const port = fakePort();
        const id = await realSession();

        await sendMessage(id, { text: "하나" }, config);
        await vi.waitFor(() => expect(port.started).toHaveLength(1));
        expect(await sendMessage(id, { text: "끝난 스레드를 봐 주세요", wake: true }, system)).toBe("queued");
        await append(id, finished);

        const [first] = port.started;
        const next = first === undefined ? undefined : await settleTurn(first);

        expect(next?.message).toMatchObject({ text: "끝난 스레드를 봐 주세요", wake: true });
        expect(next?.message).not.toHaveProperty("by");
        expect((await ledgerOf(id)).at(-1)).toMatchObject({ kind: "user.said", wake: true });
    });

    it("대기열에 세운 사이에 턴이 끝났으면 그 말을 꺼내 새 턴을 연다", async () =>
    {
        const port = fakePort();
        const id = await realSession();

        await sendMessage(id, { text: "하나" }, config);
        await vi.waitFor(() => expect(port.started).toHaveLength(1));
        await loadSession(id, config);
        // ⚠ 다른 인스턴스가 턴을 끝냈지만 이 인스턴스는 아직 이어 읽지 않았다
        vi.spyOn(config.store, "readEvents").mockResolvedValueOnce([]);
        await append(id, finished);

        expect(await sendMessage(id, { text: "둘" }, config)).toBe("queued");
        expect(port.started.map((turn) => turn.message.text)).toEqual(["하나", "둘"]);
        vi.restoreAllMocks();
    });

    it("끝내지 못한 턴을 실패로 닫고, 이미 닫힌 턴은 그대로 둔다", async () =>
    {
        const port = fakePort();
        const id = await realSession();

        await sendMessage(id, { text: "하나" }, config);
        await vi.waitFor(() => expect(port.started).toHaveLength(1));

        const [turn] = port.started;

        if (turn === undefined)
        {
            throw new Error("턴이 없어요");
        }

        // ⚠ 턴을 시작한 사람이 그 세션을 더는 볼 수 없어도 닫는다
        const gone: DurableTurn = { ...turn, principal: { kind: "person", userId: "떠난-사람", role: "member", name: "떠난 사람" } };

        expect(await loadSession(id, { ...config, principal: gone.principal })).toBeUndefined();
        await failTurn(gone, "단계가 실패했어요");
        await failTurn(gone, "단계가 실패했어요");
        expect((await ledgerOf(id)).filter((event) => event.kind === "session.failed")).toEqual([{ kind: "session.failed", message: "단계가 실패했어요" }]);
        expect(await sendMessage(id, { text: "둘" }, config)).toBe("sent");
    });

    it("다른 인스턴스에서 멈추면 DB 에 멈춤을 적어 턴을 닫고, 조각을 실행하는 인스턴스가 그것을 읽어 멈춘다", async () =>
    {
        const port = fakePort();
        const id = await realSession();

        await sendMessage(id, { text: "하나" }, config);
        await vi.waitFor(() => expect(port.started).toHaveLength(1));

        let stopped = false;

        realTurnMock.mockImplementation(async (_session, _config, context) =>
        {
            await new Promise<void>((resolve) => context.signal.addEventListener("abort", () => resolve(), { once: true }));
            stopped = true;

            return { kind: "finished" };
        });

        const running = runSlice({ ...(port.started[0] as DurableTurn), slice: 0 });

        await vi.waitFor(() => expect(live().get(id)?.turn).toBeDefined());
        forgetSessions();
        expect(await interruptSession(id, config)).toBe(true);
        expect(await interruptSession(id, config)).toBe(false);
        await running;
        expect(stopped).toBe(true);
        expect((await ledgerOf(id)).filter((event) => event.kind === "turn.interrupted")).toHaveLength(1);
    }, TAIL_MS * 5);
});

describe("조각 하나", () =>
{
    const turnOf = async (id: string, port: FakePort = fakePort()): Promise<DurableTurn> =>
    {

        await sendMessage(id, { text: "삭제해 줘" }, config);
        await vi.waitFor(() => expect(port.started).toHaveLength(1));

        return port.started[0] as DurableTurn;
    };

    it("첫 조각은 사람의 메시지로, 이어 가는 조각은 앞 조각의 결과와 답으로 지은 글로 실행되고 허락받은 호출 하나를 넘긴다", async () =>
    {
        vi.stubEnv("KERNEL_SLICE_SOFT_MS", "1000");

        const id = await realSession();
        const turn = await turnOf(id);
        const prompts: Array<string> = [];
        const inputs: Array<RealTurnInput> = [];

        realTurnMock.mockImplementation(async (_session, _config, context, input) =>
        {
            prompts.push(context.prompt);
            inputs.push(input);

            return { kind: "finished" };
        });

        const parked = { requestId: "r1", toolUseId: "tu1", toolName: "Bash", input: { command: "rm -rf build" } };
        const previous: Extract<SliceOutcome, { kind: "sliced" }> = { kind: "sliced", reason: "approval", retry: [], cut: [], parked: [parked] };

        await runSlice({ ...turn, slice: 0 });
        await runSlice({ ...turn, slice: 1, previous, answers: { r1: "allow" } });

        expect(prompts[0]).toBe("삭제해 줘");
        expect(prompts[1]).toContain("Bash 호출을 허락했어요");
        expect(inputs[0]).toMatchObject({ message: { text: "삭제해 줘" } });
        expect(inputs[0]?.carry).toBeUndefined();
        expect(inputs[0]?.slice?.hard).toBeGreaterThan(inputs[0]?.slice?.soft ?? Infinity);
        expect(inputs[1]).toMatchObject({ carry: true, slice: { approved: { toolName: "Bash", input: { command: "rm -rf build" } } } });
        expect(live().get(id)?.turn).toBeUndefined();
    });

    it("조각이 기다리는 승인의 답이 다른 인스턴스로 오면 그 인스턴스가 DB 에 적고, 조각은 DB 를 읽어 풀며 답을 두 번 적지 않는다", async () =>
    {
        const port = fakePort(false);
        const id = await realSession();

        await sendMessage(id, { text: "삭제해 줘" }, config);
        await vi.waitFor(() => expect(port.started).toHaveLength(1));

        const turn = port.started[0] as DurableTurn;
        let decided: Decision | undefined;

        realTurnMock.mockImplementation(async (_session, _config, context) =>
        {
            context.emit({ kind: "permission.asked", requestId: "r1", toolUseId: "tu1", toolName: "Bash", input: { command: "rm -rf build" }, canAlwaysAllow: false } as SessionEvent);
            decided = await context.ask("r1");
            context.emit({ kind: "permission.answered", requestId: "r1", decision: decided });

            return { kind: "finished" };
        });

        const running = runSlice({ ...turn, slice: 0 } satisfies SliceInput);

        await vi.waitFor(() => expect(live().get(id)?.pending.has("r1")).toBe(true));
        await flushSession(id);
        forgetSessions();
        expect(await answer(id, "r1", "allow", system)).toBe("not-starter");
        expect(await answer(id, "r1", "allow", config)).toBe("answered");
        await running;

        expect(decided).toBe("allow");
        expect((await ledgerOf(id)).filter((event) => event.kind === "permission.answered")).toEqual([{ kind: "permission.answered", requestId: "r1", decision: "allow" }]);
        // ⚠ 조각이 아직 기다리는 질문이라 훅에 넘기지 않는다
        expect(port.resumed).toEqual([]);
    }, TAIL_MS * 5);

    it("맡겨 둔 질문의 답은 DB 에 적고 그 질문의 훅에 넘기며, 이미 답이 있는 질문과 기다릴 질문을 나눈다", async () =>
    {
        const port = fakePort();
        const id = await realSession();
        const turn = await turnOf(id, port);
        const asked = (requestId: string): SessionEvent => ({ kind: "permission.asked", requestId, toolUseId: requestId, toolName: "Bash", input: {}, canAlwaysAllow: false } as SessionEvent);

        await append(id, asked("r1"));
        await append(id, asked("r2"));
        await append(id, { kind: "turn.sliced", reason: "approval", retry: [], cut: [], costUsd: 0 });
        forgetSessions();

        expect(await answer(id, "r1", "deny", config)).toBe("answered");
        expect(port.resumed).toEqual([[approvalToken(id, "r1"), "deny"]]);
        expect(await answer(id, "r1", "allow", config)).toBe("missing");

        const parked = ["r1", "r2"].map((requestId) => ({ requestId, toolUseId: requestId, toolName: "Bash", input: {} }));

        expect(await pendingAnswers(turn, parked)).toEqual({ answered: { r1: "deny" }, waiting: [{ requestId: "r2", token: approvalToken(id, "r2") }] });
    });
});
