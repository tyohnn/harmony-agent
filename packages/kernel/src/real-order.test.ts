import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import { decodeRecording, type Decision, type RecordingEntry, type SessionEvent } from "@os-playground/session";

import { localConfig } from "./config";
import { runReal, type RealTurn } from "./real";
import { inlineHost, type RunnerHost } from "./runner/host";
import { processHost } from "./runner/local";
import { fakeSdk, stepsOf } from "./testing/fake-sdk";

/**
 * 실물 턴의 이벤트 턴. 녹화 하나를 가짜 SDK 로 다시 내고, 커널의 실물 경로가 그 녹화와 같은 이벤트를 같은 차례로 내는지 확인한다.
 *
 * ⚠ **실행기를 나누기 전에 세운 테스트다**(실행 구조 C-1 · 2). 나눈 뒤에도 같은 녹화로 같은 차례가 나와야 한다. 이벤트 흐름 · DB ·
 *    녹화의 모양이 나누기 전과 같다는 근거다.
 * ⚠ 커널의 턴(`turns.ts`) · 앱의 턴(`app-turn.ts`)이 내는 이벤트(사람의 메시지 · 바뀐 파일 · 브리핑 · 앱의 호출과 화면 · 옛 메모리)는 이 길이
 *    내지 않으므로 비교하지 않는다. 승인의 번호는 턴마다 새로 짓고,
 *    「항상 허용」을 둘지는 SDK 의 제안이 정하는데 녹화에는 그 제안이 없어 비교하지 않는다. DM 의 더 넓은 쓰기는 허락 DB 가 있어야 해서
 *    그 녹화(`20261106-005657.jsonl`)는 쓰지 않는다.
 */
const root = fileURLToPath(new URL("../../..", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "os-playground-order-"));

afterAll(() => rmSync(cwd, { recursive: true, force: true }));

const recorded = (name: string): ReadonlyArray<RecordingEntry> =>
{
    const result = decodeRecording(readFileSync(join(root, "recordings", name), "utf8"), { cwd, root });

    if (!result.ok)
    {
        throw new Error(`녹화를 읽지 못했어요(${name})`);
    }

    return result.recording.entries;
};

const KERNEL_ONLY: ReadonlySet<SessionEvent["kind"]> = new Set(["user.said", "files.changed", "channel.briefed", "app.call", "app.widget", "memory.written"]);

/** 견줄 모양. 승인의 번호는 빼고 이벤트의 나머지는 그대로 비교한다 */
const comparable = (event: SessionEvent): unknown =>
{
    if (event.kind === "permission.asked")
    {
        const { requestId: _id, canAlwaysAllow: _always, ...rest } = event;

        return rest;
    }

    if (event.kind === "permission.answered")
    {
        const { requestId: _id, ...rest } = event;

        return rest;
    }

    return event;
};

const answerOf = (entries: ReadonlyArray<RecordingEntry>, toolUseId: string): Decision =>
{
    const asked = entries.find((entry) => entry.event.kind === "permission.asked" && entry.event.toolUseId === toolUseId)?.event;
    const answered = asked?.kind === "permission.asked" ? entries.find((entry) => entry.event.kind === "permission.answered" && entry.event.requestId === asked.requestId)?.event : undefined;

    return answered?.kind === "permission.answered" ? answered.decision : "deny";
};

/** 녹화에서 그 질문 바로 뒤에 `PermissionRequest` 훅이 섰는가. 섰으면 그 훅이 실행된 뒤에 답한다 */
const hookFollows = (entries: ReadonlyArray<RecordingEntry>, toolUseId: string): boolean =>
{
    const at = entries.findIndex((entry) => entry.event.kind === "permission.asked" && entry.event.toolUseId === toolUseId);
    const next = entries[at + 1]?.event;

    return next?.kind === "hook" && next.name === "PermissionRequest";
};

/** 가짜 SDK 로 실물 턴 하나를 실행한다. 승인은 녹화의 답으로 답하고, 녹화에서 `PermissionRequest` 훅이 먼저 실행됐으면 그 뒤에 답한다 */
const replayThroughReal = async (entries: ReadonlyArray<RecordingEntry>, host: RunnerHost): Promise<ReadonlyArray<SessionEvent>> =>
{
    const emitted: Array<SessionEvent> = [];
    const asked = new Map<string, string>();
    const waiting = new Map<string, (decision: Decision) => void>();
    const controller = new AbortController();
    const config = localConfig({ PATH: process.env.PATH ?? "", CLAUDE_API_KEY: "k" }, root);
    const turn: RealTurn = { attachments: [], excerpts: [], onInterrupt: () => undefined };

    await runReal({
        prompt: "녹화의 말",
        cwd,
        signal: controller.signal,
        emit: (event) =>
        {
            emitted.push(event);

            if (event.kind === "permission.asked")
            {
                asked.set(event.requestId, event.toolUseId);
            }

            if (event.kind === "hook" && event.name === "PermissionRequest")
            {
                for (const [requestId, resolve] of waiting)
                {
                    waiting.delete(requestId);
                    resolve(answerOf(entries, asked.get(requestId) ?? ""));
                }
            }
        },
        ask: async (requestId) => new Promise((resolve) =>
        {
            const toolUseId = asked.get(requestId) ?? "";

            if (hookFollows(entries, toolUseId))
            {
                waiting.set(requestId, resolve);

                return;
            }

            resolve(answerOf(entries, toolUseId));
        }),
        askQuestion: async () => undefined,
    }, config, turn, host);

    return emitted;
};

/** 같은 프로세스의 실행기에 녹화를 다시 내는 가짜 SDK 를 넣는다 */
const inlineFake = (entries: ReadonlyArray<RecordingEntry>): RunnerHost =>
{
    const usage = entries.find((entry) => entry.event.kind === "context.usage")?.raw;

    return inlineHost(fakeSdk(stepsOf(entries), usage === undefined ? undefined : JSON.parse(JSON.stringify(usage))).sdk);
};

/** 자식 프로세스의 실행기. 가짜 SDK 로 실행되는 입구(`testing/fake-runner.ts`)에 녹화를 환경 변수로 넘긴다 */
const processFake = (name: string): RunnerHost =>
{
    const host = processHost(root, fileURLToPath(new URL("./testing/fake-runner.ts", import.meta.url)));

    return { open: (seat, env) => host.open(seat, { ...env, FAKE_RECORDING: join(root, "recordings", name), FAKE_CWD: cwd, FAKE_ROOT: root }) };
};

const expectedOf = (entries: ReadonlyArray<RecordingEntry>): ReadonlyArray<unknown> => entries.map((entry) => entry.event).filter((event) => !KERNEL_ONLY.has(event.kind)).map(comparable);

describe("실물 턴의 이벤트 턴", () =>
{
    it.each(["20261105-042952.jsonl", "20261105-002634.jsonl", "20261105-002551.jsonl", "20261105-002601.jsonl", "20261105-002619.jsonl", "20261105-003021.jsonl", "20261105-013642.jsonl", "20261105-015309.jsonl", "20261105-090646.jsonl", "20261106-015200.jsonl", "20261105-213338.jsonl"])("녹화 %s 를 가짜 SDK 로 다시 내면 같은 이벤트가 같은 차례로 선다", async (name) =>
    {
        const entries = recorded(name);
        const emitted = await replayThroughReal(entries, inlineFake(entries));

        expect(emitted.map(comparable)).toEqual(expectedOf(entries));
    });

    it.each(["20261105-042952.jsonl", "20261105-002634.jsonl"])("자식 프로세스의 실행기로 실행돼도 녹화 %s 와 같은 이벤트가 같은 차례로 선다", async (name) =>
    {
        const entries = recorded(name);
        const emitted = await replayThroughReal(entries, processFake(name));

        expect(emitted.map(comparable)).toEqual(expectedOf(entries));
    }, 30_000);
});
