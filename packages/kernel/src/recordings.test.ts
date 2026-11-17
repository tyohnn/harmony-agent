import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { findTurn, recordingsDir, recordsTurns } from "./recordings";
import { EARLIER_WAKE_TEXTS, sameSaid, WAKE_TEXT } from "./wake-text";

/**
 * 코디네이터의 채널 세션은 턴마다 그 말로 녹화를 찾는다(`findTurn`). 실행한 턴은 항상 같은 말이라, 뒤에 녹화한 다른 채널의 녹화가 앞 녹화의 그 턴을
 * 가로채지 않게 이 세션이 앞서 받은 말이 든 녹화를 먼저 선택한다.
 */
const root = mkdtempSync(join(tmpdir(), "kernel-recordings-"));
const places = { cwd: "/tmp/os-playground/homes/test", root };
const WAKE = "실행한다";

const line = (value: unknown): string => JSON.stringify(value);

const write = (name: string, said: ReadonlyArray<string>, answer: string): void =>
{
    const lines = [line({ kind: "header", version: 1, prompt: said[0] ?? "", model: "claude-sonnet-5-5", recordedAt: "2026-11-06T00:00:00.000Z", sdkVersion: "0.3.318" })];

    said.forEach((text, index) =>
    {
        lines.push(line({ kind: "event", at: index * 10, event: { kind: "user.said", text } }));
        lines.push(line({ kind: "event", at: index * 10 + 1, event: { kind: "assistant.text", messageId: `m${index}`, index: 0, text: `${answer} ${index}` } }));
    });

    writeFileSync(join(recordingsDir(root), name), `${lines.join("\n")}\n`);
};

mkdirSync(recordingsDir(root), { recursive: true });
write("20261105-000000.jsonl", ["앞 채널의 말", WAKE], "앞");
write("20261106-000000.jsonl", ["뒤 채널의 말", WAKE], "뒤");

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });
});

const answerOf = (turn: ReturnType<typeof findTurn>): string =>
    turn?.entries.flatMap((entry) => (entry.event.kind === "assistant.text" ? [entry.event.text] : [])).join("") ?? "";

describe("녹화 턴 찾기", () =>
{
    it("같은 말의 턴이 여러 녹화에 있으면 이 세션이 앞서 받은 말이 든 녹화를 선택한다", () =>
    {
        expect(answerOf(findTurn(WAKE, 0, places, ["앞 채널의 말"]))).toBe("앞 1");
        expect(answerOf(findTurn(WAKE, 0, places, ["뒤 채널의 말"]))).toBe("뒤 1");
    });

    it("앞서 받은 말이 든 녹화가 없으면 지금처럼 가장 늦은 녹화를 선택한다", () =>
    {
        expect(answerOf(findTurn(WAKE, 0, places, ["처음 보는 말"]))).toBe("뒤 1");
        expect(answerOf(findTurn(WAKE, 0, places))).toBe("뒤 1");
    });

    it("실행하는 말은 지난 말(summary_update 를 가리키던 말)도 같은 말로 쳐서 그날의 녹화를 재생한다. 다른 말은 같은 말로 치지 않는다", () =>
    {
        expect(WAKE_TEXT).not.toContain("summary_update");
        expect(EARLIER_WAKE_TEXTS.every((text) => sameSaid(text, WAKE_TEXT))).toBe(true);
        expect(sameSaid("앞 채널의 말", WAKE_TEXT)).toBe(false);
    });
});

describe("녹화를 적는 자리", () =>
{
    it("로컬은 실물 세션을 녹화로 적고 운영(Vercel)은 적지 않는다. KERNEL_RECORD 가 on · off 면 그대로 따른다", () =>
    {
        expect(recordsTurns({})).toBe(true);
        expect(recordsTurns({ VERCEL: "1" })).toBe(false);
        expect(recordsTurns({ VERCEL: "1", KERNEL_RECORD: "on" })).toBe(true);
        expect(recordsTurns({ KERNEL_RECORD: "off" })).toBe(false);
    });
});
