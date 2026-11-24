import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, type ChannelScope } from "@os-playground/agents";
import { decodeScenario, type SessionEvent } from "@os-playground/session";

import { channelInfo } from "./channel-context";
import { channelSession } from "./channel-session";
import { postToChannel } from "./channels";
import { findRoot, type KernelConfig } from "./config";
import { ensureHarmony } from "./harmony";
import { createAgent, hire } from "./instances";
import { inviteToProject, openProject } from "./projects";
import { tapeReplay, type TapeReplay } from "./testing/tape-replay";

/**
 * 테이프 `recordings/project-board`(2026-11-23, 하이쿠 · 노력 낮음)로 프로젝트 보드의 흐름을 진짜 턴으로 실행한다(모델만 테이프가 답하고 시스템 도구는 진짜로 실행된다).
 * 하모니가 목표를 작업 트리로 만들고 → 리서처가 할 일을 담당하면 커널이 하모니의 이름으로 작업 스레드를 열고 → 리서처의 새 세션이 브리프로 일하고 `thread.done` 으로
 * 끝내면 그 작업이 완료되고 → 하모니의 채널 세션이 그 알림으로 실행된다.
 *
 * ⚠ 테이프를 다시 뜨면 모델이 고른 제목 · 결과는 바뀔 수 있다. 그때는 새 테이프를 보고 단언을 고친다.
 */
const root = findRoot(process.cwd());
const scenario = decodeScenario(readFileSync(join(root, "recordings", "project-board", "scenario.json"), "utf8"));
const said = (index: number): string =>
{
    const step = scenario?.messages[index];

    return step !== undefined && "text" in step ? step.text : "";
};

let tape: TapeReplay;
let me: KernelConfig;
let channel: ChannelScope = { kind: "project", projectId: "" };
let researcher = "";

const eventsOf = async (sessionId: string): Promise<ReadonlyArray<SessionEvent>> => (await me.store.readEvents(sessionId)).map((entry) => entry.event);

const finished = async (sessionId: string, turns: number): Promise<void> =>
{
    await vi.waitFor(async () => expect((await eventsOf(sessionId)).filter((event) => event.kind === "session.finished" || event.kind === "session.failed").length).toBeGreaterThanOrEqual(turns), { timeout: 90_000, interval: 200 });
};

beforeAll(async () =>
{
    tape = await tapeReplay("kernel-board-recorded-");
    me = tape.config;

    const harmony = await ensureHarmony(me, new Date());
    const opened = await openProject({ name: "가을 캠페인" }, me);

    if (harmony === undefined || opened.kind !== "opened")
    {
        throw new Error("하모니와 프로젝트를 세우지 못했다");
    }

    researcher = (await hire((await createAgent(blankConfig("리서처"), me)).id, { name: "리서처" }, me))?.id ?? "";
    channel = { kind: "project", projectId: opened.project.id };
    await inviteToProject(opened.project.id, { type: "instance", instanceId: researcher }, me);
}, 60_000);

afterAll(async () => tape.close());

describe("녹화 · 프로젝트 보드", () =>
{
    it("하모니가 목표를 작업 트리로 만들고, 리서처가 할 일을 담당해 작업 스레드에서 끝내면 그 작업이 완료되고 하모니가 그 알림으로 실행된다", async () =>
    {
        const goal = await postToChannel(channel, { text: said(0) }, me);
        const lead = goal.kind === "posted" ? goal.sessionId ?? "" : "";

        await finished(lead, 1);

        const planned = await me.store.listTasks(me.tenantId, { projectId: channel.projectId });
        const parent = planned.find((task) => task.parentId === undefined);
        const child = planned.find((task) => task.parentId !== undefined);

        expect(planned).toHaveLength(2);
        expect(parent).toMatchObject({ status: "in_progress", assignee: { type: "instance" }, createdBy: { type: "instance" } });
        expect(child).toMatchObject({ status: "todo", candidateId: researcher, parentId: parent?.id });
        expect(child?.brief).toContain("세 줄");

        const claim = await postToChannel(channel, { text: said(1) }, me);
        const mention = claim.kind === "posted" ? claim.sessionId ?? "" : "";

        await finished(mention, 1);
        await vi.waitFor(async () => expect((await me.store.getTask(me.tenantId, child?.id ?? ""))?.status).toBe("done"), { timeout: 90_000, interval: 200 });

        const done = await me.store.getTask(me.tenantId, child?.id ?? "");
        const thread = await me.store.getChannelMessage(me.tenantId, done?.threadId ?? "");
        const info = await channelInfo(channel, me);
        const coordinator = info === undefined ? undefined : await channelSession(info, me);

        expect(done).toMatchObject({ assignee: { type: "instance", instanceId: researcher }, result: expect.any(String) });
        expect(thread).toMatchObject({ author: { type: "instance", instanceId: info?.coordinator?.instanceId }, text: expect.stringContaining(done?.brief ?? "-") });
        expect((await me.store.listSessions(me.tenantId, { threadIds: [thread?.id ?? ""] })).map((session) => session.instanceId)).toEqual([researcher]);
        await vi.waitFor(async () => expect((await eventsOf(coordinator?.id ?? "")).some((event) => event.kind === "channel.noted" && event.threadId === thread?.id)).toBe(true), { timeout: 90_000, interval: 200 });
        await finished(coordinator?.id ?? "", 2);
    }, 240_000);
});
