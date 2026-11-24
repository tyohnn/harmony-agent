import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { localConfig, type KernelConfig } from "../config";
import { forgetSessions } from "../registry";

/**
 * 세션을 실제로 여는 커널 테스트의 받침. 임시 저장소(본보기 저장소 · SDK 버전 · 녹화)를 세우고 작업 폴더와 홈을 그 안에 둔다.
 *
 * ⚠ 녹화는 재생할 것만 넣는다. 넣지 않은 말로 연 세션은 곧 「녹화가 없어요」로 멈춘다.
 * ⚠ 환경 변수(`KERNEL_WORKSPACES` · `KERNEL_HOMES`)를 바꾸므로 `cleanup` 에서 되돌린다. vitest 는 파일마다 따로 실행되어 섞이지 않는다.
 */
export interface TempRoot
{
    readonly root: string;
    readonly config: KernelConfig;
    readonly cleanup: () => void;
}

/**
 * 재생할 녹화: 사람의 메시지와 그 턴의 마지막 답. `done` 을 주면 그 결과로 스레드를 끝내는 도구(`thread_done`)를 호출한 턴이다.
 * `then` 은 같은 세션에 이어 온 말과 답이다(재생은 이어 온 말이 녹화의 다음 턴과 같을 때만 그 턴을 낸다)
 */
export interface RecordedReply
{
    readonly prompt: string;
    readonly result: string;
    readonly done?: string;
    readonly then?: ReadonlyArray<{ readonly prompt: string; readonly result: string }>;
}

const finished = (at: number, result: string): unknown =>
    ({ kind: "event", at, event: { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.001, durationMs: 4, turns: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, result } });

const lines = (reply: RecordedReply): string =>
    [
        { kind: "header", version: 1, prompt: reply.prompt, model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0" },
        { kind: "event", at: 1, event: { kind: "user.said", text: reply.prompt } },
        ...(reply.done === undefined
            ? []
            : [
                { kind: "event", at: 2, event: { kind: "tool.called", toolUseId: "done-1", name: "mcp__os__thread_done", input: { result: reply.done } } },
                { kind: "event", at: 3, event: { kind: "tool.returned", toolUseId: "done-1", output: JSON.stringify({ result: reply.done }), isError: false } },
            ]),
        finished(5, reply.result),
        ...(reply.then ?? []).flatMap((next, index) => [{ kind: "event", at: 10 + index * 2, event: { kind: "user.said", text: next.prompt } }, finished(11 + index * 2, next.result)]),
    ].map((line) => JSON.stringify(line)).join("\n");

export const tempRoot = (prefix: string, replies: ReadonlyArray<RecordedReply> = []): TempRoot =>
{
    const root = mkdtempSync(join(tmpdir(), prefix));
    const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES };

    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"), { recursive: true });
    replies.forEach((reply, index) => writeFileSync(join(root, "recordings", `20261105-0000${String(index).padStart(2, "0")}.jsonl`), `${lines(reply)}\n`));

    return {
        root,
        config: localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root),
        cleanup: () =>
        {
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
        },
    };
};
