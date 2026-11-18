import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { blankConfig, memoryStore, type OutboundEvent } from "@os-playground/agents";
import { encodeLine, type RecordingEntry, type SessionEvent } from "@os-playground/session";

import { localConfig, type KernelConfig } from "./config";
import { createAgent, hire, type DeploymentSpec } from "./instances";
import { onDeploymentEvent } from "./outbound";
import { flushSession, forgetSessions, subscribe } from "./sessions";
import { startInstanceSession } from "./turns";
import { deploymentRuns, runDeployment, setDeploymentStatus, startScheduler, wakeByEvent } from "./wake";

/**
 * 실행하기(8단계). 앱 이벤트(`wakeByEvent`)와 「지금 실행」이 배포의 세션을 연다. 일정 · 들어오는 웹훅은 프로젝트의 트리거다(`project-triggers.test.ts`). 시계는 넣어 주고, 턴은 녹화 재생으로 돌려 실물 모델을 호출하지 않는다.
 *
 * ⚠ 9시 KST 는 00:00Z 다. 배포는 그 전날 고용한다.
 */
let root = "";
let base: KernelConfig;
let config: KernelConfig;
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES };
const heard: Array<OutboundEvent> = [];
let stopHearing: () => void = () => undefined;

const TODAY = "오늘 할 일을 정리해 줘";
const FOLLOW_UP = "이어서 정리해 줘";
const HIRED = new Date("2026-11-04T00:00:00.000Z");
const NINE = new Date("2026-11-05T00:00:12.000Z");
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const entry = (event: SessionEvent): RecordingEntry => ({ kind: "event", at: 0, event });
const finished = entry({ kind: "session.finished", subtype: "success", isError: false, costUsd: 0.01, durationMs: 10, turns: 1, usage });

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-wake-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));

    const places = { cwd: "/recorded/cwd", root: "/recorded/root" };
    const lines = [
        encodeLine({ kind: "header", version: 1, prompt: TODAY, model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0.0.0" }, places),
        ...[
            entry({ kind: "user.said", text: TODAY }),
            entry({ kind: "assistant.text", messageId: "m1", index: 0, text: "세 가지를 정리했어요." }),
            finished,
            entry({ kind: "user.said", text: FOLLOW_UP }),
            entry({ kind: "assistant.text", messageId: "m2", index: 0, text: "이어서 두 가지를 더 정리했어요." }),
            finished,
        ].map((line) => encodeLine(line, places)),
    ];

    writeFileSync(join(root, "recordings", "20261105-000000.jsonl"), `${lines.join("\n")}\n`);
    base = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
    stopHearing = onDeploymentEvent((event) =>
    {
        heard.push(event);
    });
});

// ⚠ 테스트마다 DB 를 새로 둔다. 일정은 테넌트의 모든 배포를 실행하므로 앞 테스트의 배포가 섞이지 않게 한다
beforeEach(() =>
{
    config = { ...base, store: memoryStore() };
    heard.length = 0;
});

afterAll(() =>
{
    stopHearing();
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_WORKSPACES", previous.workspaces], ["KERNEL_HOMES", previous.homes]] as const)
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

const deploy = async (spec: Partial<DeploymentSpec> = {}): Promise<string> =>
{
    const agent = await createAgent(blankConfig("정리"), config, HIRED);
    const deployment = await hire(agent.id, { name: "아침 정리", initialMessage: TODAY, ...spec }, config, HIRED);

    expect(deployment).toBeDefined();

    return deployment?.id ?? "";
};

/** 세션의 이벤트를 모아 두고, 턴이 `count` 번 끝날 때까지 기다린다 */
const settle = async (sessionId: string, count = 1): Promise<ReadonlyArray<SessionEvent>> =>
{
    const events: Array<SessionEvent> = [];

    await subscribe(sessionId, 0, (timed) => events.push(timed.event), config);

    for (let tries = 0; tries < 200 && events.filter((event) => event.kind === "session.finished" || event.kind === "session.failed").length < count; tries += 1)
    {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }

    await flushSession(sessionId);

    return events;
};

describe("실행하기", () =>
{
    it("앱 이벤트로 실행하면 본문을 첨부한 초기 메시지로 새 세션을 열고 웹훅 실행을 남기며, 같은 이벤트 번호는 다시 잡지 않고 없는 배포는 없는 것으로 답한다", async () =>
    {
        const id = await deploy();
        const woke = await wakeByEvent(id, { id: "evt_1", body: JSON.stringify({ type: "issue.created" }) }, config, NINE);

        const said = (await settle(woke.kind === "ran" ? woke.run.sessionId ?? "" : "")).find((event) => event.kind === "user.said");

        expect(woke).toMatchObject({ kind: "ran", run: { trigger: "webhook", eventId: "evt_1", status: "succeeded" } });
        expect(said).toMatchObject({ kind: "user.said", text: TODAY, attachments: [{ kind: "file", name: "webhook.json", mediaType: "application/json" }] });
        expect(await wakeByEvent(id, { id: "evt_1", body: "{}" }, config, NINE)).toEqual({ kind: "duplicate" });
        expect(await wakeByEvent("00000000-0000-4000-8000-000000000000", { id: "evt_2", body: "{}" }, config, NINE)).toEqual({ kind: "missing" });
        expect(heard.map((event) => event.data.type)).toEqual(["deployment_run.started", "deployment_run.succeeded"]);
    });

    it("본문의 message 는 초기 메시지보다 먼저이고, 둘 다 없으면 실패한 실행을 남기되 배포는 멈추지 않는다", async () =>
    {
        const agent = await createAgent(blankConfig("말 없음"), config, HIRED);
        const id = (await hire(agent.id, { name: "말 없는 웹훅" }, config, HIRED))?.id ?? "";
        const empty = await wakeByEvent(id, { id: "msg_empty", body: "{}" }, config, NINE);
        const body = JSON.stringify({ message: TODAY });
        const given = await wakeByEvent(id, { id: "msg_given", body }, config, NINE);

        expect(empty).toMatchObject({ kind: "ran", run: { status: "failed", error: { type: "initial_message_missing_error" } } });
        expect(given).toMatchObject({ kind: "ran", run: { status: "succeeded" } });
        expect((await config.store.getAgentInstance(config.tenantId, id))?.status).toBe("active");
    });

    it("마지막 세션을 잇는 배포는 이벤트의 말을 그 세션에 이어 보내고, 세션이 없으면 새로 연다", async () =>
    {
        const id = await deploy({ hookTarget: "latest_session" });
        const first = await wakeByEvent(id, { id: "msg_a", body: "" }, config, NINE);
        const sessionId = first.kind === "ran" ? first.run.sessionId ?? "" : "";

        await settle(sessionId);

        const body = JSON.stringify({ message: FOLLOW_UP });
        const second = await wakeByEvent(id, { id: "msg_b", body }, config, NINE);
        const events = await settle(sessionId, 2);

        expect(second).toMatchObject({ kind: "ran", run: { status: "succeeded", sessionId } });
        expect(events.filter((event) => event.kind === "user.said").map((event) => event.kind === "user.said" && event.text)).toEqual([TODAY, FOLLOW_UP]);
        expect(events.find((event) => event.kind === "user.said")).not.toHaveProperty("attachments");
        expect(await config.store.listSessions(config.tenantId, { instanceId: id })).toHaveLength(1);
    });

    it("마지막 세션을 잇는 배포도 사람이 연 세션은 잇지 않는다. 밖에서 온 말이 그 사람의 범위로 실행되면 안 된다(12b)", async () =>
    {
        const id = await deploy({ hookTarget: "latest_session" });
        const dmId = (await startInstanceSession(id, { text: FOLLOW_UP }, config))?.id ?? "";

        await settle(dmId);

        const hooked = await wakeByEvent(id, { id: "msg_dm", body: "" }, config, NINE);
        const sessionId = hooked.kind === "ran" ? hooked.run.sessionId ?? "" : "";

        await settle(sessionId);

        expect(sessionId).not.toBe("");
        expect(sessionId).not.toBe(dmId);
        expect((await config.store.getSession(config.tenantId, sessionId))?.openedBy).toBeUndefined();
    });

    it("지금 실행은 수동 실행으로 남고 밖으로 알리지 않으며, 멈춘 배포도 지금 실행은 된다", async () =>
    {
        const id = await deploy();

        await setDeploymentStatus(id, "pause", config, HIRED);
        heard.length = 0;

        const started = await runDeployment(id, config, NINE);

        await settle(started?.id ?? "");

        expect(await deploymentRuns(id, config)).toMatchObject([{ trigger: "manual", status: "succeeded", sessionId: started?.id }]);
        expect(heard).toEqual([]);
    });

    it("지금 실행으로 연 세션은 배포의 실행이라 연 사람을 적지 않고(조직의 청중), 누른 사람은 그 실행을 시작한 사람으로만 남는다", async () =>
    {
        const id = await deploy();
        const started = await runDeployment(id, config, NINE);
        const events: Array<SessionEvent> = [];

        await subscribe(started?.id ?? "", 0, (timed) => events.push(timed.event), config);
        await settle(started?.id ?? "");

        const record = await config.store.getSession(config.tenantId, started?.id ?? "");

        expect(record).toBeDefined();
        expect(record).not.toHaveProperty("openedBy");
        expect(events.find((event) => event.kind === "user.said")).toMatchObject({ text: TODAY, by: { userId: config.principal.kind === "person" ? config.principal.userId : "" } });
    });

    it("멈춘 배포는 이벤트로 실행하지 않는다", async () =>
    {
        const id = await deploy();

        await setDeploymentStatus(id, "pause", config, HIRED);

        expect(await wakeByEvent(id, { id: "evt_paused", body: "{}" }, config, NINE)).toEqual({ kind: "inactive", status: "paused" });
        expect(await deploymentRuns(id, config)).toEqual([]);
    });

    it("보관한 배포는 이벤트 · 지금 실행 어느 것으로도 실행하지 않고, 다시 되살리지 못한다", async () =>
    {
        const id = await deploy();

        expect(await setDeploymentStatus(id, "archive", config, HIRED)).toMatchObject({ status: "archived" });
        expect(await wakeByEvent(id, { id: "evt_archived", body: "{}" }, config, NINE)).toEqual({ kind: "inactive", status: "archived" });
        expect(await runDeployment(id, config, NINE)).toBeUndefined();
        expect(await setDeploymentStatus(id, "unpause", config, NINE)).toBe("archived");
        expect(await deploymentRuns(id, config)).toEqual([]);
    });

});

describe("서버 안의 시계", () =>
{
    it("할 일을 차례로 호출하고, 하나가 실패해도 다음 할 일을 호출한다", async () =>
    {
        const calls: Array<string> = [];
        const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const stop = startScheduler({
            intervalMs: 5,
            jobs: [
                async () =>
                {
                    calls.push("배포");
                    throw new Error("일정을 읽지 못했다");
                },
                async () =>
                {
                    calls.push("채널");
                },
            ],
        });

        await vi.waitFor(() => expect(calls.slice(0, 4)).toEqual(["배포", "채널", "배포", "채널"]));
        stop();
        errors.mockRestore();
    });
});
