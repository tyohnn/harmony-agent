import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

import { pendingIn } from "./record/approvals.mjs";
import { composeTape, DEFAULT_BUDGET_USD, mediaTypeOf, overBudget, parseRecordArgs, replaceTape, sessionsSignature, settled, staleTapes } from "./record/tape-file.mjs";

const header = (scenarioHash) => ({ kind: "tape", version: 1, scenario: "readme-typo", scenarioHash, model: "claude-haiku-5-5", recordedAt: "2026-11-09T03:00:00.000Z", costUsd: 0.003 });

test("비용 상한을 넘으면 턴을 멈추고 테이프를 갈아 끼우지 않는다", () =>
{
    assert.equal(parseRecordArgs(["readme-typo"]).budget, DEFAULT_BUDGET_USD);
    assert.equal(parseRecordArgs(["readme-typo", "--budget", "0.5"]).budget, 0.5);
    assert.throws(() => parseRecordArgs(["readme-typo", "--budget", "0"]));
    assert.equal(overBudget(1.2, 1), true);
    assert.equal(overBudget(0.004, 1), false);

    const dir = mkdtempSync(join(tmpdir(), "record-budget-"));

    writeFileSync(join(dir, "tape.jsonl"), "옛 테이프\n");
    assert.equal(replaceTape(dir, { ok: false, reason: "비용 상한" }), false);
    assert.equal(readFileSync(join(dir, "tape.jsonl"), "utf8"), "옛 테이프\n");
    rmSync(dir, { recursive: true, force: true });
});

test("뜨기가 끝나야 테이프를 갈아 끼우고, 실패하면 옛 테이프가 남는다", () =>
{
    const dir = mkdtempSync(join(tmpdir(), "record-replace-"));

    writeFileSync(join(dir, "tape.jsonl"), "옛 테이프\n");
    assert.equal(replaceTape(dir, { ok: false, reason: "턴이 멈춤" }), false);
    assert.equal(readFileSync(join(dir, "tape.jsonl"), "utf8"), "옛 테이프\n");

    assert.equal(replaceTape(dir, { ok: true, header: header("abc"), callsText: "{\"kind\":\"call\"}\n\n" }), true);

    const lines = readFileSync(join(dir, "tape.jsonl"), "utf8").trim().split("\n");

    assert.equal(lines.length, 2);
    assert.equal(JSON.parse(lines[0]).scenarioHash, "abc");
    assert.equal(composeTape(header("x"), ""), `${JSON.stringify(header("x"))}\n`);
    rmSync(dir, { recursive: true, force: true });
});

test("--check 는 지문이 다르거나 테이프가 없는 시나리오를 이름으로 알린다", () =>
{
    const root = mkdtempSync(join(tmpdir(), "record-check-"));
    const write = (name, scenario, tapeHash) =>
    {
        mkdirSync(join(root, name), { recursive: true });
        writeFileSync(join(root, name, "scenario.json"), scenario);

        if (tapeHash !== undefined)
        {
            writeFileSync(join(root, name, "tape.jsonl"), composeTape(header(tapeHash), ""));
        }
    };
    const hashOf = (text) => (text.startsWith("{") ? `h:${text.length}` : undefined);

    write("fresh", "{\"a\":1}", "h:7");
    write("changed", "{\"a\":12}", "h:7");
    write("missing", "{\"a\":1}", undefined);
    write("broken", "not json", "h:0");
    mkdirSync(join(root, "old-events"));

    assert.deepEqual(parseRecordArgs(["--check"]), { check: true, budget: DEFAULT_BUDGET_USD });
    assert.deepEqual(staleTapes(root, hashOf).sort((left, right) => left.name.localeCompare(right.name)), [
        { name: "broken", reason: "시나리오를 읽지 못함" },
        { name: "changed", reason: "시나리오가 바뀜" },
        { name: "missing", reason: "테이프 없음" },
    ]);
    assert.deepEqual(staleTapes(join(root, "없음"), hashOf), []);
    assert.throws(() => parseRecordArgs([]));
    assert.throws(() => parseRecordArgs(["README 고치기"]));
    rmSync(root, { recursive: true, force: true });
});

test("말에 붙일 그림의 형식은 확장자로 선택하고, 모르는 확장자는 바이트 그대로 보낸다", () =>
{
    assert.equal(mediaTypeOf("picture.png"), "image/png");
    assert.equal(mediaTypeOf("PHOTO.JPG"), "image/jpeg");
    assert.equal(mediaTypeOf("notes.txt"), "application/octet-stream");
    assert.equal(mediaTypeOf("README"), "application/octet-stream");
});

test("뜨기는 조직의 모든 세션이 실행되는 턴 없이 조용해졌을 때 끝난다", () =>
{
    const idle = [{ id: "a", status: "finished", said: 1, updatedAt: "t1" }, { id: "b", status: "finished", said: 2, updatedAt: "t2" }];
    const running = [{ ...idle[0], status: "running" }, idle[1]];

    assert.equal(settled({ sessions: idle, quietSince: 0, now: 15_000, quietMs: 15_000 }), true);
    assert.equal(settled({ sessions: idle, quietSince: 1_000, now: 15_000, quietMs: 15_000 }), false);
    assert.equal(settled({ sessions: running, quietSince: 0, now: 60_000, quietMs: 15_000 }), false);
    assert.equal(settled({ sessions: [{ ...idle[0], status: "waiting" }], quietSince: 0, now: 60_000, quietMs: 15_000 }), false);
    assert.notEqual(sessionsSignature(idle), sessionsSignature([idle[0], { ...idle[1], said: 3 }]));
    assert.equal(sessionsSignature(idle), sessionsSignature([idle[1], idle[0]]));
});

test("팀 채널을 뜰 때 승인을 기다리는 세션의 질문 가운데 아직 답하지 않은 것만 고르고, 끊는 순간에 반만 읽은 줄은 버린다", () =>
{
    const data = (event) => `data: ${JSON.stringify({ at: 0, event })}\n\n`;
    const stream = [
        data({ kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "Edit", input: {} }),
        data({ kind: "permission.answered", requestId: "p1", decision: "allow" }),
        data({ kind: "permission.asked", requestId: "p2", toolUseId: "t2", toolName: "mcp__os__thread_done", input: {} }),
        "data: {\"at\": 0, \"event\": {\"kind\": \"permission.as",
    ].join("");

    assert.deepEqual(pendingIn(stream), ["p2"]);
    assert.deepEqual(pendingIn(""), []);
});
