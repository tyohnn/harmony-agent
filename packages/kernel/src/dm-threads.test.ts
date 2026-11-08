import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { kernelFor, localConfig, type KernelConfig } from "./config";
import { sendToDm } from "./dm";
import { completeDmThread, DM_WAKE_TEXT, dmThreadsOf, openDmThread } from "./dm-threads";
import { whenIdle } from "./idle";
import { createAgent, hire } from "./instances";
import { flushSession, forgetSessions, listSessions, sendMessage } from "./sessions";
import { dmThread } from "./system-tools/dm";
import { systemToolNames } from "./system-tools/turn";

/**
 * DM 의 스레드(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 * 녹취를 재생해 스레드의 차례를 돌린다. `표지 고쳐 줘` 녹취는 그 차례에 thread.done 을 부른다.
 */
let root = "";
let jisu: KernelConfig;
let seoyeon: KernelConfig;
let deploymentId = "";
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES, seats: process.env.KERNEL_SEATS };

const NOW = new Date("2026-11-08T09:00:00.000Z");
const SEOYEON = "00000000-0000-4000-8000-0000000004b2";
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const finished = { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage };

const recording = (name: string, text: string, events: ReadonlyArray<object>): void =>
{
    const lines = [
        { kind: "header", version: 1, prompt: text, model: "m", recordedAt: "2026-11-08T00:00:00.000Z", sdkVersion: "0.0.0" },
        { kind: "event", at: 0, event: { kind: "user.said", text } },
        ...events.map((event, index) => ({ kind: "event", at: index + 1, event })),
    ];

    writeFileSync(join(root, "recordings", name), `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
};

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-dm-threads-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    process.env.KERNEL_SEATS = join(root, "seats");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));
    recording("20261108-000001.jsonl", "안녕", [{ kind: "assistant.text", messageId: "m1", index: 0, text: "안녕하세요" }, finished]);
    recording("20261108-000002.jsonl", "표지 고쳐 줘", [
        { kind: "tool.called", toolUseId: "t1", name: "mcp__os__thread_done", input: { result: "표지를 고쳤어요" } },
        { kind: "tool.returned", toolUseId: "t1", output: "{\"ok\":true}", isError: false },
        { kind: "assistant.text", messageId: "m2", index: 0, text: "고쳤어요" },
        { ...finished, result: "고쳤어요" },
    ]);
    recording("20261108-000003.jsonl", "조금 더 볼게", [{ kind: "assistant.text", messageId: "m3", index: 0, text: "보고 있어요" }, finished]);

    const base = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
    const person: Principal = { kind: "person", userId: SEOYEON, name: "이서연", role: "member" };

    jisu = base;
    seoyeon = kernelFor(base.tenantId, person, base);
    await base.store.ensureMember(base.tenantId, { userId: SEOYEON, role: "member", name: "이서연" }, NOW.toISOString());
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_WORKSPACES", previous.workspaces], ["KERNEL_HOMES", previous.homes], ["KERNEL_SEATS", previous.seats]] as const)
    {
        if (value === undefined)
        {
            delete process.env[name];
        }
        else
        {
            process.env[name] = value;
        }
    }
});

/** 테스트마다 새 배포를 고용하고 지수의 DM 을 연 뒤 첫 차례가 끝나길 기다린다. DM 은 (배포, 사람)마다 하나라 테스트끼리 섞이지 않게 한다 */
const openDm = async (): Promise<string> =>
{
    const agent = await createAgent(blankConfig("하모니"), jisu, NOW);

    deploymentId = (await hire(agent.id, { name: "하모니" }, jisu, NOW))?.id ?? "";

    const started = await sendToDm(deploymentId, { text: "안녕" }, jisu);
    const id = typeof started === "object" ? started.id : "";

    await whenIdle(id);

    return id;
};

const settle = async (...ids: ReadonlyArray<string>): Promise<void> =>
{
    for (const id of ids)
    {
        await whenIdle(id);
        await flushSession(id);
    }
};

const eventsOf = async (id: string): Promise<ReadonlyArray<SessionEvent>> => (await jisu.store.readEvents(id)).map((entry) => entry.event);

describe("DM 스레드 열기", () =>
{
    it("사람이 제 DM 의 답에서 스레드를 열면 같은 배포 · 같은 사람 · 같은 자리의 세션이 서고 첫 말은 사람의 말이다", async () =>
    {
        const dm = await openDm();
        const opened = await openDmThread(dm, { text: "조금 더 볼게", turn: 0 }, jisu);
        const id = typeof opened === "object" ? opened.id : "";

        await settle(id);

        const [thread, parent] = await Promise.all([jisu.store.getSession(jisu.tenantId, id), jisu.store.getSession(jisu.tenantId, dm)]);

        expect(thread?.instanceId).toBe(deploymentId);
        expect(thread?.openedBy).toBe(parent?.openedBy);
        expect(thread?.header.seat).toBe(parent?.header.seat);
        expect(thread?.header.dmThread).toEqual({ parent: dm, title: "조금 더 볼게", turn: 0 });
        expect((await eventsOf(id)).find((event) => event.kind === "user.said")).toMatchObject({ text: "조금 더 볼게" });
    });

    it("DM 의 에이전트가 dm.thread 로 스레드를 열면 첫 말은 브리프이고 DM 은 그대로다", async () =>
    {
        const dm = await openDm();
        const outcome = await dmThread.call({ title: "표지 손보기", brief: "표지 고쳐 줘" }, { sessionId: dm, instanceId: deploymentId }, jisu);
        const threads = await dmThreadsOf(dm, jisu);
        const id = threads?.[0]?.id ?? "";

        await settle(id);

        expect(outcome).toMatchObject({ ok: true });
        expect(threads?.map((thread) => thread.title)).toEqual(["표지 손보기"]);
        expect((await eventsOf(id)).find((event) => event.kind === "user.said")).toMatchObject({ text: "표지 고쳐 줘" });
        expect((await jisu.store.getSession(jisu.tenantId, id))?.openedBy).toBe((await jisu.store.getSession(jisu.tenantId, dm))?.openedBy);
    });

    it("에이전트가 연 스레드의 첫 말은 사람의 말이 아니라 DM 의 에이전트가 전한 말이다. 보낸 사람이 서지 않는다", async () =>
    {
        const dm = await openDm();

        await dmThread.call({ title: "표지 손보기", brief: "표지 고쳐 줘" }, { sessionId: dm, instanceId: deploymentId }, jisu);

        const id = (await dmThreadsOf(dm, jisu))?.[0]?.id ?? "";

        await settle(id);

        const first = (await eventsOf(id)).find((event) => event.kind === "user.said");

        expect(first).toMatchObject({ relay: { via: "dm.thread", sessionId: dm, from: { instanceId: deploymentId } } });
        expect(first?.kind === "user.said" ? first.by : "있음").toBeUndefined();
    });

    it("시스템이 깨운 DM 차례에서는 dm.thread 를 거절한다. 스레드 끝 → DM 깨우기 → 새 스레드의 고리가 사람 없이 돌지 않는다", async () =>
    {
        const dm = await openDm();
        const opened = await openDmThread(dm, { text: "표지 고쳐 줘" }, jisu);

        await settle(typeof opened === "object" ? opened.id : "", dm);

        const outcome = await dmThread.call({ title: "다음 일", brief: "표지 고쳐 줘" }, { sessionId: dm, instanceId: deploymentId }, jisu);

        expect(outcome).toMatchObject({ ok: false });
        expect((await dmThreadsOf(dm, jisu))?.map((thread) => thread.title)).toEqual(["표지 고쳐 줘"]);
    });

    it("남의 DM 이나 없는 DM 에는 스레드를 열지 않는다. 거절과 없음을 구분하지 않는다", async () =>
    {
        const dm = await openDm();

        expect(await openDmThread(dm, { text: "몰래 볼게" }, seoyeon)).toBe("missing");
        expect(await openDmThread("없는-DM", { text: "안녕" }, jisu)).toBe("missing");
        expect(await dmThread.call({ title: "제목", brief: "브리프" }, { sessionId: "없는-DM", instanceId: deploymentId }, jisu)).toMatchObject({ ok: false });
    });

    it("dm.thread 는 DM 세션에만 주고, thread.done 은 DM 스레드에만 준다", async () =>
    {
        const dm = await openDm();
        const opened = await openDmThread(dm, { text: "조금 더 볼게" }, jisu);
        const id = typeof opened === "object" ? opened.id : "";

        await settle(id);

        const [dmTools, threadTools] = await Promise.all([systemToolNames(dm, deploymentId, jisu), systemToolNames(id, deploymentId, jisu)]);

        expect(dmTools).toContain("mcp__os__dm_thread");
        expect(dmTools).not.toContain("mcp__os__thread_done");
        expect(threadTools).toContain("mcp__os__thread_done");
        expect(threadTools).not.toContain("mcp__os__dm_thread");
    });
});

describe("DM 스레드의 범위", () =>
{
    it("스레드는 DM 을 연 사람만 본다. 같은 조직의 다른 사람에게는 목록에도 스레드 목록에도 없다", async () =>
    {
        const dm = await openDm();
        const opened = await openDmThread(dm, { text: "조금 더 볼게" }, jisu);
        const id = typeof opened === "object" ? opened.id : "";

        await settle(id);

        expect((await listSessions(seoyeon)).map((session) => session.id)).not.toContain(id);
        expect(await dmThreadsOf(dm, seoyeon)).toBeUndefined();
    });

    it("스레드는 DM 줄로 잡히지 않는다. 목록의 dm 표시는 DM 세션에만 선다", async () =>
    {
        const dm = await openDm();
        const opened = await openDmThread(dm, { text: "조금 더 볼게" }, jisu);
        const id = typeof opened === "object" ? opened.id : "";

        await settle(id);

        const listed = await listSessions(jisu);

        expect(listed.find((session) => session.id === id)?.dm).toBeUndefined();
        expect(listed.find((session) => session.id === dm)?.dm).toBe(true);
    });
});

describe("DM 스레드의 끝", () =>
{
    it("스레드가 thread.done 으로 끝난 차례가 지나면 DM 에 결과와 마지막 답이 알림으로 가고, 쉬던 DM 이 깨어난다", async () =>
    {
        const dm = await openDm();
        const opened = await openDmThread(dm, { text: "표지 고쳐 줘" }, jisu);
        const id = typeof opened === "object" ? opened.id : "";

        await settle(id, dm);

        const events = await eventsOf(dm);

        expect(events.find((event) => event.kind === "channel.noted")).toMatchObject({ threadId: id, title: "표지 고쳐 줘", result: "표지를 고쳤어요", reply: "고쳤어요" });
        expect(events.filter((event) => event.kind === "user.said").map((event) => event.kind === "user.said" && event.text)).toEqual(["안녕", DM_WAKE_TEXT]);
        expect((await dmThreadsOf(dm, jisu))?.find((thread) => thread.id === id)?.done).toBe(true);
    });

    it("중간 차례는 알리지 않는다", async () =>
    {
        const dm = await openDm();
        const opened = await openDmThread(dm, { text: "조금 더 볼게" }, jisu);
        const id = typeof opened === "object" ? opened.id : "";

        await settle(id, dm);

        expect((await eventsOf(dm)).some((event) => event.kind === "channel.noted")).toBe(false);
        expect((await dmThreadsOf(dm, jisu))?.find((thread) => thread.id === id)?.done).toBe(false);
    });

    it("사람이 「완료하기」를 누르면 DM 에 알림만 서고 깨우지 않는다. 사람이 이미 그 대화에 있다", async () =>
    {
        const dm = await openDm();
        const opened = await openDmThread(dm, { text: "조금 더 볼게" }, jisu);
        const id = typeof opened === "object" ? opened.id : "";

        await settle(id);

        expect(await completeDmThread(id, seoyeon)).toEqual({ kind: "missing" });
        expect(await completeDmThread(id, jisu)).toEqual({ kind: "completed" });
        await settle(id, dm);

        const events = await eventsOf(dm);

        expect(events.find((event) => event.kind === "channel.noted")).toMatchObject({ threadId: id, by: "김지수" });
        expect(events.filter((event) => event.kind === "user.said")).toHaveLength(1);
        expect((await dmThreadsOf(dm, jisu))?.find((thread) => thread.id === id)?.done).toBe(true);
    });

    it("끝난 스레드에 사람이 말하면 다시 열린다", async () =>
    {
        const dm = await openDm();
        const opened = await openDmThread(dm, { text: "조금 더 볼게" }, jisu);
        const id = typeof opened === "object" ? opened.id : "";

        await settle(id);
        await completeDmThread(id, jisu);
        await sendMessage(id, { text: "안녕" }, jisu);
        await settle(id);

        expect((await dmThreadsOf(dm, jisu))?.find((thread) => thread.id === id)?.done).toBe(false);
    });
});
