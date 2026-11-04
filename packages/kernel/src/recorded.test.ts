import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { decodeRecording, fold, splitTurns, type Recording } from "@os-playground/session";

import { findRoot } from "./config";
import { createNormalizer } from "./normalize";

/**
 * 실물 녹취로 잰다. 녹취는 `KERNEL_MODE=real` 로 창을 띄워 「README 의 오타를 고쳐 줘」를 한 번 돌려 떴다.
 *
 * ⚠ 녹취를 다시 뜨면 아래 수치(도구 넷 · 5턴)가 바뀔 수 있다. 그때는 새 녹취를 보고 고친다.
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
        throw new Error(`녹취가 없다: ${prompt}`);
    }

    return found.recording;
};

/** 녹취의 `raw` 는 SDK 가 낸 메시지를 그대로 적은 것이다. 모양은 SDK 가 정했으므로 여기서 그 타입으로 읽는다 */
const asMessage = (raw: unknown): SDKMessage | undefined =>
    typeof raw === "object" && raw !== null && "type" in raw ? (raw as SDKMessage) : undefined;

describe("실물 녹취 · README 의 오타를 고쳐 줘", () =>
{
    const recording = load("README 의 오타를 고쳐 줘");

    it("모든 줄을 읽을 수 있고 작업 폴더의 경로는 지금의 폴더로 되돌아온다", () =>
    {
        const paths = JSON.stringify(recording.entries);

        expect(paths).toContain(places.cwd);
        expect(paths).not.toContain("{{cwd}}");
    });

    it("녹취의 SDK 메시지를 다시 옮기면 녹취에 적힌 사건이 그대로 나온다", () =>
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

    it("접으면 끝난 세션이고, 승인은 한 번이며, 도구 넷이 모두 돌았다", () =>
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

describe("실물 녹취 · 이어 말하기", () =>
{
    const recording = load("할 일을 지우는 remove 명령을 더해 줘");

    it("두 차례로 잘리고, 둘째 차례의 말은 「README 에도 그 명령을 적어 줘」다", () =>
    {
        expect(splitTurns(recording).map((turn) => turn.said)).toEqual(["할 일을 지우는 remove 명령을 더해 줘", "README 에도 그 명령을 적어 줘"]);
    });

    it("이어 간 차례는 SDK 의 같은 세션을 이어 간다(resume)", () =>
    {
        const sessions = recording.entries.flatMap((entry) => (entry.event.kind === "session.started" ? [entry.event.sessionId] : []));

        expect(sessions).toHaveLength(2);
        expect(new Set(sessions).size).toBe(1);
    });

    it("SDK 가 아는 훅 중 이 세션에서 불린 것에는 승인을 묻는 훅(PermissionRequest)도 있다", () =>
    {
        const hooks = new Set(recording.entries.flatMap((entry) => (entry.event.kind === "hook" ? [entry.event.name] : [])));

        expect([...hooks]).toEqual(expect.arrayContaining(["UserPromptSubmit", "PreToolUse", "PostToolUse", "PermissionRequest", "Stop"]));
    });
});
