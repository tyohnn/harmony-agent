import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { kernelFor, localConfig, type KernelConfig } from "./config";
import { whenIdle } from "./idle";
import { createAgent, hire } from "./instances";
import { flushSession, forgetSessions, interruptSession } from "./sessions";
import { startInstanceSession } from "./turns";
import { openThread, replyThread, widgetThreads } from "./widget-comments";
import { projectInLedger } from "./testing/fixtures";

/**
 * 댓글로 에이전트 멘션하기(2026-11-09, 2b). 녹화를 재생해 턴을 실행한다. 「할 일 카드를 보여 줘」 녹화가 화면(toolu_board)을 세우고,
 * 「@하모니 …」 녹화가 답한다.
 */
let root = "";
let jisu: KernelConfig;
let seoyeon: KernelConfig;
let deploymentId = "";
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES, seats: process.env.KERNEL_SEATS };

const NOW = new Date("2026-11-09T09:00:00.000Z");
const SEOYEON = "00000000-0000-4000-8000-0000000005c2";
const ANCHOR = { kind: "element", label: "우유 사기", ref: "ul > li:nth-of-type(1)" };
const ASK = "@하모니 「우유 두 통」으로 바꿔 줘";
const HEAD = "앱 화면에 단 댓글이에요. 답은 이 댓글 아래에 댓글로 달려요.";
const WHERE = "가리키는 곳(앱 화면이 알려 준 것): 「우유 사기」";
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const finished = { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage };
const widget: Extract<SessionEvent, { kind: "app.widget" }> = { kind: "app.widget", appId: "sample-todo", toolUseId: "toolu_board", tool: "list_cards", resourceUri: "ui://sample-todo/board.html", flavor: "mcp-app", input: {}, result: {} };

const recording = (name: string, text: string, events: ReadonlyArray<object>): void =>
{
    const lines = [
        { kind: "header", version: 1, prompt: text, model: "m", recordedAt: "2026-11-09T00:00:00.000Z", sdkVersion: "0.0.0" },
        { kind: "event", at: 0, event: { kind: "user.said", text } },
        ...events.map((event, index) => ({ kind: "event", at: index + 1, event })),
    ];

    writeFileSync(join(root, "recordings", name), `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
};

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-comment-calls-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    process.env.KERNEL_SEATS = join(root, "seats");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));
    recording("20261109-000001.jsonl", "할 일 카드를 보여 줘", [widget, { kind: "assistant.text", messageId: "m1", index: 0, text: "카드를 띄웠어요" }, finished]);
    recording("20261109-000002.jsonl", ASK, [{ kind: "assistant.text", messageId: "m2", index: 0, text: "바꿀게요" }, { ...finished, result: "「우유 두 통」으로 바꿨어요" }]);
    recording("20261109-000004.jsonl", "@하모니 천천히 봐 줘", [{ kind: "assistant.text", messageId: "m3", index: 0, text: "보는 중이에요" }, { kind: "assistant.text", messageId: "m3", index: 1, text: "다 봤어요" }, { ...finished, result: "다 봤어요" }]);
    recording("20261109-000003.jsonl", "@하모니 실패해 줘", [{ ...finished, isError: true, subtype: "error_during_execution", result: "실패했어요" }]);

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

const settle = async (id: string): Promise<void> =>
{
    await whenIdle(id);
    await flushSession(id);
};

/**
 * 새 고용한 에이전트 「하모니」를 고용하고 지수만 있는 비공개 팀 채널의 채널 세션에 화면을 세운다. 서연은 그 채널을 볼 수 없다.
 * ⚠ 채널 세션이라 재생이 턴마다 같은 말의 녹화를 찾는다(DM 을 걷기 전에는 DM 세션이 그 자리였다)
 */
const dmWithWidget = async (): Promise<string> =>
{
    const agent = await createAgent(blankConfig("하모니"), jisu, NOW);

    deploymentId = (await hire(agent.id, { name: "하모니" }, jisu, NOW))?.id ?? "";

    const team = await projectInLedger(`지수의 방 ${randomUUID()}`, jisu, { now: NOW, visibility: "private" });
    const id = (await startInstanceSession(deploymentId, { text: "할 일 카드를 보여 줘" }, jisu, { channel: { key: `project:${team?.id ?? ""}` } }))?.id ?? "";

    await settle(id);

    return id;
};

const eventsOf = async (id: string): Promise<ReadonlyArray<SessionEvent>> => (await jisu.store.readEvents(id)).map((entry) => entry.event);

const saids = async (id: string): Promise<ReadonlyArray<Extract<SessionEvent, { kind: "user.said" }>>> =>
    (await eventsOf(id)).filter((event): event is Extract<SessionEvent, { kind: "user.said" }> => event.kind === "user.said");

describe("댓글로 에이전트 멘션하기", () =>
{
    it("@에이전트를 멘션한 댓글은 스레드에 남고, 그 세션에 발췌와 함께 말로 들어가며 호출한 사람이 그 턴의 보낸 이(승인하는 사람)다", async () =>
    {
        const dm = await dmWithWidget();
        const opened = await openThread(dm, "toolu_board", { anchor: ANCHOR, body: ASK }, jisu);

        expect(opened).toMatchObject({ ok: true, value: { comments: [{ authorKind: "person", body: ASK }] } });
        await settle(dm);

        const said = (await saids(dm)).at(-1);

        expect(said).toMatchObject({ text: ASK, comment: { threadId: opened.ok ? opened.value.id : "" }, by: { userId: jisu.principal.kind === "person" ? jisu.principal.userId : "" } });
        // 이 시험의 조직은 앱을 설치하지 않아 화면의 이름을 모른다. 앱 번호는 식별자라 싣지 않는다
        expect(said?.excerpts).toEqual([`${HEAD}\n${WHERE}`]);
    });

    it("그 턴이 끝나면 마지막 답이 스레드에 에이전트의 댓글로 서고, 호출한 사람을 적는다", async () =>
    {
        const dm = await dmWithWidget();
        const opened = await openThread(dm, "toolu_board", { anchor: ANCHOR, body: "이 카드 이름을 바꿔 주세요" }, jisu);
        const threadId = opened.ok ? opened.value.id : "";

        await replyThread(threadId, { body: ASK }, jisu);
        await settle(dm);

        const [thread] = (await widgetThreads(dm, { scope: { kind: "session" }, showResolved: false }, jisu)) ?? [];

        expect(thread?.comments.map((comment) => [comment.authorKind, comment.authorName, comment.viaName, comment.body])).toEqual([
            ["person", "김지수", undefined, "이 카드 이름을 바꿔 주세요"],
            ["person", "김지수", undefined, ASK],
            ["agent", "하모니", "김지수", "「우유 두 통」으로 바꿨어요"],
        ]);
        expect(thread?.comments.at(-1)?.authorId).toBe(deploymentId);
        expect((await saids(dm)).at(-1)?.excerpts).toEqual([`${HEAD}\n${WHERE}\n김지수: 이 카드 이름을 바꿔 주세요`]);
    });

    it("턴이 실패하거나 멈추면 스레드에 답을 달지 않는다", async () =>
    {
        const dm = await dmWithWidget();
        const failed = await openThread(dm, "toolu_board", { anchor: ANCHOR, body: "@하모니 실패해 줘" }, jisu);

        await settle(dm);

        const missing = await openThread(dm, "toolu_board", { anchor: ANCHOR, body: "@하모니 녹화 없는 말" }, jisu);

        await settle(dm);

        const stopped = await openThread(dm, "toolu_board", { anchor: ANCHOR, body: "@하모니 천천히 봐 줘" }, { ...jisu, replaySpeed: 0.001 });

        await interruptSession(dm, jisu);
        await settle(dm);

        const threads = (await widgetThreads(dm, { scope: { kind: "session" }, showResolved: false }, jisu)) ?? [];

        expect(threads.map((thread) => thread.id).sort()).toEqual([failed, missing, stopped].map((one) => (one.ok ? one.value.id : "")).sort());
        expect(threads.every((thread) => thread.comments.every((comment) => comment.authorKind === "person"))).toBe(true);
        expect((await eventsOf(dm)).map((event) => event.kind)).toEqual(expect.arrayContaining(["session.failed", "turn.interrupted"]));
    });

    it("실행되는 턴이 있으면 호출한 말은 대기열에 서고, 그 말의 턴이 끝난 뒤에 답이 선다", async () =>
    {
        const dm = await dmWithWidget();
        // 녹화의 이벤트 사이(250ms 씩)를 그대로 기다려 첫 턴이 실행되는 동안 둘째 댓글이 닿게 한다
        const opened = await openThread(dm, "toolu_board", { anchor: ANCHOR, body: "@하모니 천천히 봐 줘" }, { ...jisu, replaySpeed: 0.001 });
        const queued = await openThread(dm, "toolu_board", { anchor: ANCHOR, body: ASK }, jisu);

        await settle(dm);
        expect((await eventsOf(dm)).some((event) => event.kind === "user.queued")).toBe(true);

        const threads = (await widgetThreads(dm, { scope: { kind: "session" }, showResolved: false }, jisu)) ?? [];
        const answered = threads.find((thread) => thread.id === (queued.ok ? queued.value.id : ""));

        expect(threads.find((thread) => thread.id === (opened.ok ? opened.value.id : ""))?.comments.map((comment) => comment.body)).toEqual(["@하모니 천천히 봐 줘", "다 봤어요"]);
        expect(answered?.comments.map((comment) => comment.body)).toEqual([ASK, "「우유 두 통」으로 바꿨어요"]);
    });

    it("채널 세션에서 구성원이 아니면 에이전트를 멘션하지 못한다(forbidden). 볼 수 없는 채널의 세션은 404 다", async () =>
    {
        const dm = await dmWithWidget();
        const team = await projectInLedger("공개 의논", jisu, { now: NOW, visibility: "public" });
        const channel = randomUUID();

        await jisu.store.createSession({
            id: channel,
            tenantId: jisu.tenantId,
            header: { kind: "header", version: 1, prompt: "할 일 카드를 보여 줘", model: "m", recordedAt: NOW.toISOString(), sdkVersion: "0.0.0", mode: "replay", channel: { key: `project:${team?.id ?? ""}` } },
            createdAt: NOW.toISOString(),
            instanceId: deploymentId,
        });
        await jisu.store.appendEvent(channel, { kind: "event", at: 1, event: widget }, NOW.toISOString());

        const before = (await saids(dm)).length;

        expect(await openThread(channel, "toolu_board", { anchor: ANCHOR, body: ASK }, seoyeon)).toMatchObject({ ok: false, reason: "forbidden" });
        expect(await openThread(dm, "toolu_board", { anchor: ANCHOR, body: ASK }, seoyeon)).toEqual({ ok: false, reason: "missing" });
        expect(await saids(channel)).toEqual([]);
        expect(await saids(dm)).toHaveLength(before);
    });

    it("@ 가 없는 댓글은 여전히 모델에도 앱 웹훅에도 가지 않는다", async () =>
    {
        const dm = await dmWithWidget();
        const before = await eventsOf(dm);

        await openThread(dm, "toolu_board", { anchor: ANCHOR, body: "하모니 이 카드 이름을 바꿔 주세요" }, jisu);
        await openThread(dm, "toolu_board", { anchor: ANCHOR, body: "@카피 봐 줘" }, jisu);
        await settle(dm);

        // 앱 웹훅은 세션의 이벤트에서 짓는다(`webhooks.ts`). 이벤트가 늘지 않았으면 모델에도 웹훅에도 가지 않았다
        expect(await eventsOf(dm)).toHaveLength(before.length);
    });
});
