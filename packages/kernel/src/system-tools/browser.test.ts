import type { RecordingHeader, SessionEvent } from "@os-playground/session";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { answerBrowserCommand, createBrowserLink, nextBrowserCommand, type Clock } from "../browser-links";
import { forgetSessions } from "../sessions";
import type { KernelConfig } from "../config";
import { tempRoot, type TempRoot } from "../testing/root";
import { browserTools, PAGE_TEXT_LIMIT, SNAPSHOT_LIMIT } from "./browser";
import type { SystemTool, ToolCaller } from "./registry";
import { toolsFor } from "./registry";

/**
 * 사람의 브라우저를 쓰는 시스템 도구(2026-11-09). 확장 대신 시험 시계가 잠들 때마다 명령을 꺼내 답하는 가짜 확장을 둔다.
 */
let temp: TempRoot;
let me: KernelConfig;

const START = Date.parse("2026-11-09T09:00:00.000Z");

const header: RecordingHeader = { kind: "header", version: 1, prompt: "메일 확인해 줘", model: "m", recordedAt: "2026-11-09T09:00:00.000Z", sdkVersion: "0.0.0" };

beforeAll(() =>
{
    temp = tempRoot("kernel-browser-tools-");
    me = temp.config;
});

afterAll(() =>
{
    forgetSessions();
    temp.cleanup();
});

/** 세션 하나를 DB 에 세우고 첫 메시지를 적는다. 채널 세션이면 그 채널을 세션 정보에 적는다 */
const sessionWith = async (person: string, options: { readonly dm: boolean; readonly said: SessionEvent }): Promise<string> =>
{
    const id = crypto.randomUUID();
    const projectId = options.dm ? undefined : crypto.randomUUID();

    await me.store.createSession({ id, tenantId: me.tenantId, header: { ...header, ...(options.dm ? { dm: true } : {}) }, openedBy: person, createdAt: header.recordedAt, ...(projectId === undefined ? {} : { projectId }) });
    await me.store.appendEvent(id, { kind: "event", at: 0, event: options.said }, header.recordedAt);

    return id;
};

const said = (person: string): SessionEvent => ({ kind: "user.said", text: "메일 확인해 줘", by: { userId: person, name: "김지수" } });

/** 잠들 때마다 기다리는 명령을 꺼내 `answer` 로 답하는 가짜 확장과 시험 시계 */
const extensionClock = (token: string, answer: (kind: string, input: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>, seen: Array<{ kind: string; input: unknown }>): Clock & { at: number } =>
{
    const clock = {
        at: START,
        now: () => clock.at,
        sleep: async (ms: number) =>
        {
            clock.at += ms;

            const next = await nextBrowserCommand(token, 0, me.store, { now: () => clock.at, sleep: async () => undefined });

            if (typeof next === "object")
            {
                seen.push({ kind: next.kind, input: next.input });
                await answerBrowserCommand(token, next.id, answer(next.kind, next.input), me.store);
            }
        },
    };

    return clock;
};

const toolNamed = (tools: ReadonlyArray<SystemTool>, name: string): SystemTool =>
{
    const found = tools.find((tool) => tool.name === name);

    if (found === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return found;
};

/** 확장을 잇고 한 번 묻게 해 이어진 것으로 만든다 */
const linkedExtension = async (person: string): Promise<string> =>
{
    const created = await createBrowserLink(person, "회사 노트북", me.store, { now: () => START, sleep: async () => undefined });

    if (created.kind !== "created")
    {
        throw new Error(created.reason);
    }

    await nextBrowserCommand(created.token, 0, me.store, { now: () => START, sleep: async () => undefined });

    return created.token;
};

describe("사람의 브라우저 도구", () =>
{
    it("DM 의 턴에서 확장이 이어져 있으면 browser.open 은 그 사람의 확장에 명령을 내고, 처음 가는 호스트는 허락받은 호출만 열며 그 호스트를 기억한다", async () =>
    {
        const person = crypto.randomUUID();
        const token = await linkedExtension(person);
        const seen: Array<{ kind: string; input: unknown }> = [];
        const tools = browserTools(extensionClock(token, () => ({ title: "받은편지함", url: "https://mail.example.com/", tabId: "t1" }), seen));
        const open = toolNamed(tools, "browser.open");
        const caller: ToolCaller = { sessionId: await sessionWith(person, { dm: true, said: said(person) }), instanceId: crypto.randomUUID() };

        expect(await open.widens({ url: "https://mail.example.com/" }, caller, me)).toEqual({ widening: { place: "browser-site", name: "mail.example.com" }, refusal: expect.any(String) });
        expect(await open.call({ url: "https://mail.example.com/" }, caller, me)).toEqual({ ok: false, message: "처음 가는 사이트는 사람의 허락이 있어야 열 수 있어요." });
        expect(seen).toEqual([]);
        expect(await open.call({ url: "https://mail.example.com/" }, { ...caller, approved: true }, me)).toEqual({ ok: true, data: { title: "받은편지함", url: "https://mail.example.com/", tabId: "t1" } });
        expect(seen).toEqual([{ kind: "open", input: { url: "https://mail.example.com/" } }]);
        expect(await open.widens({ url: "https://MAIL.example.com/inbox" }, caller, me)).toBeUndefined();
        expect((await open.call({ url: "javascript:alert(1)" }, caller, me)).ok).toBe(false);
    });

    it("채널 스레드의 턴 · 사람이 말하지 않은 턴 · 확장이 꺼진 때는 사람의 브라우저를 쓰지 않고 자리의 브라우저로 가라고 알린다", async () =>
    {
        const person = crypto.randomUUID();
        const token = await linkedExtension(person);
        const seen: Array<{ kind: string; input: unknown }> = [];
        const clock = extensionClock(token, () => ({ text: "쪽" }), seen);
        const snapshot = toolNamed(browserTools(clock), "browser.snapshot");
        const channel = await sessionWith(person, { dm: false, said: said(person) });
        const woken = await sessionWith(person, { dm: true, said: { kind: "user.said", text: "일정이 실행했어요" } });
        const dm = await sessionWith(person, { dm: true, said: said(person) });

        expect((await snapshot.call({}, { sessionId: channel, instanceId: "i" }, me)).ok).toBe(false);
        expect((await snapshot.call({}, { sessionId: woken, instanceId: "i" }, me)).ok).toBe(false);
        expect(seen).toEqual([]);

        clock.at = START + 90_001;

        expect(await snapshot.call({}, { sessionId: dm, instanceId: "i" }, me)).toMatchObject({ ok: false, message: expect.stringContaining("agent-browser") });
        expect(seen).toEqual([]);
        expect(toolsFor(browserTools(), { coordinator: false, thread: true }).map((tool) => tool.name)).toEqual([]);
        expect(toolsFor(browserTools(), { coordinator: false, thread: true, personal: true })).toHaveLength(5);
    });

    it("browser.snapshot 의 페이지 텍스트는 64KB 에서 잘리고, 확장이 적은 실패는 실패로 돌아간다", async () =>
    {
        const person = crypto.randomUUID();
        const token = await linkedExtension(person);
        const seen: Array<{ kind: string; input: unknown }> = [];
        const tools = browserTools(extensionClock(token, (kind) => (kind === "snapshot" ? { text: "가".repeat(PAGE_TEXT_LIMIT + 10) } : { error: "e9 를 찾지 못했어요" }), seen));
        const caller: ToolCaller = { sessionId: await sessionWith(person, { dm: true, said: said(person) }), instanceId: "i" };
        const read = await toolNamed(tools, "browser.snapshot").call({}, caller, me);

        expect(read.ok && typeof read.data.text === "string" ? read.data.text.length : 0).toBeLessThan(PAGE_TEXT_LIMIT + 20);
        expect(await toolNamed(tools, "browser.click").call({ ref: "e9" }, caller, me)).toEqual({ ok: false, message: "브라우저가 실패했어요: e9 를 찾지 못했어요" });
        expect((await toolNamed(tools, "browser.click").call({ ref: "button" }, caller, me)).ok).toBe(false);
    });
    it("지금 탭이 허락하지 않은 사이트면 읽거나 누르지 않고, 누른 뒤 허락하지 않은 사이트로 넘어가면 그 답을 버린다 — 허락은 처음 연 호스트 하나에만 걸리면 안 된다", async () =>
    {
        const person = crypto.randomUUID();
        const token = await linkedExtension(person);
        const seen: Array<{ kind: string; input: unknown }> = [];
        let current = "https://docs.example.com/";
        const tools = browserTools(extensionClock(token, (kind) =>
        {
            if (kind === "click")
            {
                current = "https://mail.example.com/inbox";
            }

            return kind === "tabs" ? { tabs: [{ tabId: "t1", url: current, active: true }] } : { url: current, text: "받은편지함의 글" };
        }, seen));
        const caller: ToolCaller = { sessionId: await sessionWith(person, { dm: true, said: said(person) }), instanceId: "i" };

        await me.store.rememberBrowserHost(person, "docs.example.com", new Date(START).toISOString());

        expect((await toolNamed(tools, "browser.snapshot").call({}, caller, me)).ok).toBe(true);

        const clicked = await toolNamed(tools, "browser.click").call({ ref: "e1" }, caller, me);

        expect(clicked).toEqual({ ok: false, message: expect.stringContaining("mail.example.com") });
        expect(JSON.stringify(clicked)).not.toContain("받은편지함의 글");

        const kinds = seen.length;
        const read = await toolNamed(tools, "browser.snapshot").call({}, caller, me);

        expect(read).toEqual({ ok: false, message: expect.stringContaining("mail.example.com") });
        expect(seen.slice(kinds).map((each) => each.kind)).toEqual(["tabs"]);
        expect((await toolNamed(tools, "browser.type").call({ ref: "e2", text: "보낼 글" }, caller, me)).ok).toBe(false);
        expect(seen.some((each) => each.kind === "type")).toBe(false);
    });

    it("browser.snapshot 은 한 번에 담을 글자 수를 확장에 넘기고, offset · find 를 그대로 넘긴다 — 긴 페이지 하나가 컨텍스트를 채우지 않게 한다", async () =>
    {
        const person = crypto.randomUUID();
        const token = await linkedExtension(person);
        const seen: Array<{ kind: string; input: unknown }> = [];
        const tools = browserTools(extensionClock(token, () => ({ text: "쪽" }), seen));
        const caller: ToolCaller = { sessionId: await sessionWith(person, { dm: true, said: said(person) }), instanceId: "i" };
        const snapshot = toolNamed(tools, "browser.snapshot");

        await snapshot.call({}, caller, me);
        await snapshot.call({ offset: 120, find: "결제" }, caller, me);

        expect(seen.filter((each) => each.kind === "snapshot").map((each) => each.input)).toEqual([
            { interactive: false, limit: SNAPSHOT_LIMIT },
            { interactive: false, limit: SNAPSHOT_LIMIT, offset: 120, find: "결제" },
        ]);
        expect(SNAPSHOT_LIMIT).toBeLessThan(PAGE_TEXT_LIMIT);
        expect((await snapshot.call({ offset: -1 }, caller, me)).ok).toBe(false);
    });
});
