import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { decodeRecording, fold, subagentEvents, splitTurns, type Recording } from "@os-playground/session";

import { findRoot } from "./config";
import { createNormalizer } from "./normalize";
import { runningTasks } from "./running-tasks";

/**
 * 실물 녹화로 확인한다. 녹화는 `KERNEL_MODE=real` 로 셸을 실행해 「README 의 오타를 고쳐 줘」를 한 번 돌려 녹화했다.
 *
 * ⚠ 녹화를 다시 녹화하면 아래 수치(도구 넷 · 5턴)가 바뀔 수 있다. 그때는 새 녹화를 보고 고친다.
 */
const root = findRoot(process.cwd());
const places = { cwd: "/tmp/os-playground/sessions/test", root };

const load = (prompt: string): Recording =>
{
    const found = readdirSync(join(root, "recordings"))
        .filter((name) => name.endsWith(".jsonl"))
        .map((name) => decodeRecording(readFileSync(join(root, "recordings", name), "utf8"), places))
        .find((result) => result.ok && result.recording.header.prompt === prompt);

    if (found === undefined || !found.ok)
    {
        throw new Error(`녹화가 없다: ${prompt}`);
    }

    return found.recording;
};

/** 녹화의 `raw` 는 SDK 가 낸 메시지를 그대로 적은 것이다. 모양은 SDK 가 정했으므로 여기서 그 타입으로 읽는다 */
const asMessage = (raw: unknown): SDKMessage | undefined =>
    typeof raw === "object" && raw !== null && "type" in raw ? (raw as SDKMessage) : undefined;

describe("실물 녹화 · README 의 오타를 고쳐 줘", () =>
{
    const recording = load("README 의 오타를 고쳐 줘");

    it("모든 줄을 읽을 수 있고 작업 폴더의 경로는 지금의 폴더로 되돌아온다", () =>
    {
        const paths = JSON.stringify(recording.entries);

        expect(paths).toContain(places.cwd);
        expect(paths).not.toContain("{{cwd}}");
    });

    it("녹화의 SDK 메시지를 다시 옮기면 녹화에 적힌 이벤트가 그대로 나온다", () =>
    {
        const normalize = createNormalizer();
        const replayed = recording.entries.flatMap((entry) =>
        {
            const message = asMessage(entry.raw);

            return message === undefined || message.type === "stream_event" ? [] : [{ event: entry.event, again: normalize(message) }];
        });

        expect(replayed.length).toBeGreaterThan(0);

        for (const { event, again } of replayed)
        {
            expect(again).toContainEqual(event);
        }
    });

    it("접으면 끝난 세션이고, 승인은 한 번이며, 도구 넷이 모두 실행됐다", () =>
    {
        const view = fold(recording.entries.map((entry) => entry.event));
        const calls = view.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : []));

        expect(view.status).toBe("finished");
        expect(view.turns.filter((turn) => turn.kind === "approval")).toHaveLength(1);
        expect(calls.map((call) => call.status)).toEqual(["succeeded", "succeeded", "succeeded", "succeeded"]);
        expect(view.result?.turns).toBe(5);
    });

    it("흘러나온 조각이 있어도 답은 하나로 맞춰지고 흐름이 끝나 있다", () =>
    {
        const view = fold(recording.entries.map((entry) => entry.event));
        const replies = view.turns.filter((turn) => turn.kind === "replied");

        expect(recording.entries.some((entry) => entry.event.kind === "assistant.delta")).toBe(true);
        expect(replies.every((reply) => !reply.streaming)).toBe(true);
    });
});

describe("실물 녹화 · 이어 말하기", () =>
{
    const recording = load("할 일을 지우는 remove 명령을 더해 줘");

    it("두 차례로 잘리고, 둘째 차례의 말은 「README 에도 그 명령을 적어 줘」다", () =>
    {
        expect(splitTurns(recording).map((turn) => turn.said)).toEqual(["할 일을 지우는 remove 명령을 더해 줘", "README 에도 그 명령을 적어 줘"]);
    });

    it("이어 간 턴은 SDK 의 같은 세션을 이어 간다(resume)", () =>
    {
        const sessions = recording.entries.flatMap((entry) => (entry.event.kind === "session.started" ? [entry.event.sessionId] : []));

        expect(sessions).toHaveLength(2);
        expect(new Set(sessions).size).toBe(1);
    });

    it("SDK 가 아는 훅 중 이 세션에서 호출된 것에는 승인을 묻는 훅(PermissionRequest)도 있다", () =>
    {
        const hooks = new Set(recording.entries.flatMap((entry) => (entry.event.kind === "hook" ? [entry.event.name] : [])));

        expect([...hooks]).toEqual(expect.arrayContaining(["UserPromptSubmit", "PreToolUse", "PostToolUse", "PermissionRequest", "Stop"]));
    });
});

describe("실물 녹화 · 하위 에이전트에게 파일을 읽고 명령을 한 번 실행하게 시키기", () =>
{
    const recording = load("하위 에이전트(Task)에게 src/index.js 를 읽고 `node src/index.js` 를 한 번 실행해 결과를 요약하게 시켜 줘. 너는 그 요약만 전해 줘");
    const events = recording.entries.map((entry) => entry.event);
    const agent = events.find((event) => event.kind === "tool.called" && event.name === "Agent");
    const agentId = agent?.kind === "tool.called" ? agent.toolUseId : "";

    it("녹화의 SDK 메시지를 다시 옮기면 녹화에 적힌 이벤트가 그대로 나온다", () =>
    {
        const normalize = createNormalizer();
        const replayed = recording.entries.flatMap((entry) =>
        {
            const message = asMessage(entry.raw);

            return message === undefined || entry.event.kind === "context.usage" ? [] : [{ event: entry.event, again: normalize(message) }];
        });

        expect(replayed.length).toBeGreaterThan(0);

        for (const { event, again } of replayed)
        {
            expect(again).toContainEqual(event);
        }
    });

    it("SDK 0.3.318 은 하위 에이전트를 Agent 도구로 호출하고, 그 에이전트의 호출 셋(Read · Bash · SubagentHandback)과 결과는 모두 Agent 호출의 번호를 parentToolUseId 로 든다", () =>
    {
        const nested = events.filter((event) => "parentToolUseId" in event && event.parentToolUseId !== undefined);

        expect(agentId).not.toBe("");
        expect(nested.map((event) => (event.kind === "tool.called" ? event.name : event.kind))).toEqual(["Read", "tool.returned", "Bash", "tool.returned", "SubagentHandback", "tool.returned"]);
        expect(nested.every((event) => "parentToolUseId" in event && event.parentToolUseId === agentId)).toBe(true);
    });

    it("세션을 접으면 대화에는 Agent 호출 하나만 서고, 그 에이전트의 이벤트만 접으면 그 호출 셋이 모두 성공한 한 그룹이다", () =>
    {
        const calls = (view: ReturnType<typeof fold>): ReadonlyArray<string> => view.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls.map((call) => `${call.name}:${call.status}`) : []));

        expect(calls(fold(events))).toEqual(["Agent:succeeded"]);
        expect(calls(fold(subagentEvents(events, agentId)))).toEqual(["Read:succeeded", "Bash:succeeded", "SubagentHandback:succeeded"]);
    });

    it("실행되는 동안에는 Agent 호출의 번호로 그 하위 에이전트의 작업을 찾고, 끝을 알린 뒤(task_updated 의 completed 가 task_notification 보다 먼저 온다)에는 찾지 못한다", () =>
    {
        const tasks = runningTasks();
        const messages = recording.entries.flatMap((entry) => asMessage(entry.raw) ?? []);
        const ended = messages.findIndex((message) => message.type === "system" && message.subtype === "task_updated");

        expect(messages[ended + 1]).toMatchObject({ type: "system", subtype: "task_notification", status: "completed" });

        messages.slice(0, ended).forEach((message) => tasks.observe(message));
        expect(tasks.resolve(agentId)).toMatch(/^a[0-9a-f]+$/);

        messages.slice(ended).forEach((message) => tasks.observe(message));
        expect(tasks.resolve(agentId)).toBeUndefined();
    });
});


describe("실물 녹화 · 워크플로의 단계로 실행된 턴(KERNEL_DURABLE=workflow)", () =>
{
    const recording = load("README 고쳐 줘");
    const events = recording.entries.map((entry) => entry.event);

    it("단계 안에서 실행된 턴도 한 서버에서 실행된 턴과 같은 이벤트를 내고, 부드러운 마감 전에 끝나 끊긴 조각 없이 잘 끝난 결과로 닫힌다", () =>
    {
        expect(events[0]).toMatchObject({ kind: "user.said", text: "README 고쳐 줘" });
        expect(events.some((event) => event.kind === "turn.sliced")).toBe(false);
        expect(events.filter((event) => event.kind === "session.finished")).toEqual([expect.objectContaining({ subtype: "success", isError: false })]);
        expect(fold(events).status).not.toBe("running");
    });
});

describe("실물 녹화 · 부드러운 마감에 끊기고 다음 조각이 이어 간 턴", () =>
{
    const recording = load("README 의 오타를 고치고 src/index.js 의 함수마다 한 줄 주석을 달아 줘");
    const events = recording.entries.map((entry) => entry.event);
    const sliced = events.find((event) => event.kind === "turn.sliced");
    const starts = events.flatMap((event) => (event.kind === "session.started" ? [event.sessionId] : []));
    const commandOf = (toolUseId: string): unknown =>
        events.flatMap((event) => (event.kind === "tool.called" && event.toolUseId === toolUseId ? [event.input] : []))[0];

    it("마감 뒤에 열려던 호출을 거절하고 turn.sliced 로 끊기며, 멈춘 SDK 의 오류는 실패로 내지 않는다", () =>
    {
        expect(sliced).toMatchObject({ kind: "turn.sliced", reason: "deadline", cut: [] });
        expect(sliced?.kind === "turn.sliced" ? sliced.retry : []).toHaveLength(1);
        expect(events.some((event) => event.kind === "session.failed")).toBe(false);
    });

    it("다음 조각은 SDK 의 같은 세션을 이어 가고, 거절된 호출을 같은 넣은 값으로 다시 호출해 한 번의 잘 끝난 결과로 닫힌다", () =>
    {
        const retried = sliced?.kind === "turn.sliced" ? sliced.retry[0] ?? "" : "";
        const after = events.slice(events.indexOf(sliced ?? events[0]));
        const again = after.find((event) => event.kind === "tool.called" && event.toolUseId !== retried);

        expect(new Set(starts).size).toBe(1);
        expect(starts).toHaveLength(2);
        expect(again?.kind === "tool.called" ? again.input : undefined).toEqual(commandOf(retried));
        expect(events.filter((event) => event.kind === "session.finished")).toEqual([expect.objectContaining({ subtype: "success" })]);
    });
});
