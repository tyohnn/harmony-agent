import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

import { pendingIn } from "./record/approvals.mjs";
import { checkModelKey, keyRouteOf } from "./record/key-check.mjs";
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

const HAIKU = { key: "haiku-5.5", id: "claude-haiku-5-5", gatewayId: "anthropic/claude-haiku-5.5" };

/** 확인 호출을 적어 두고 정한 답을 주는 `fetch` */
const answering = (status, body) =>
{
    const calls = [];
    const send = async (url, init) =>
    {
        calls.push({ url, init });

        return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    };

    return { calls, send };
};

test("뜨기 전에 키를 커널과 같은 차례로 고른다: Console 키(CLAUDE_API_KEY → ANTHROPIC_API_KEY)가 먼저이고 게이트웨이는 그것이 없을 때만이다", () =>
{
    assert.deepEqual(keyRouteOf({ CLAUDE_API_KEY: "c", ANTHROPIC_API_KEY: "a", AI_GATEWAY_API_KEY: "g" }), { route: "anthropic", name: "CLAUDE_API_KEY", key: "c" });
    assert.deepEqual(keyRouteOf({ CLAUDE_API_KEY: "", ANTHROPIC_API_KEY: "a", AI_GATEWAY_API_KEY: "g" }), { route: "anthropic", name: "ANTHROPIC_API_KEY", key: "a" });
    assert.deepEqual(keyRouteOf({ CLAUDE_API_KEY: "", ANTHROPIC_API_KEY: "", AI_GATEWAY_API_KEY: "g" }), { route: "gateway", name: "AI_GATEWAY_API_KEY", key: "g" });
    assert.deepEqual(keyRouteOf({}), { route: "none" });
});

test("Anthropic 이 Console 키를 거절하면 창을 띄우기 전에 멈추고, 게이트웨이 키가 있으면 Console 키를 비워 뜨는 길을 알린다", async () =>
{
    const { calls, send } = answering(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
    const verdict = await checkModelKey({ CLAUDE_API_KEY: "sk-ant-secret", AI_GATEWAY_API_KEY: "g" }, HAIKU, send);

    assert.equal(verdict.ok, false);
    assert.match(verdict.reason, /CLAUDE_API_KEY 를 거절했어요\(401 invalid x-api-key\)/);
    assert.match(verdict.reason, /Not logged in/);
    assert.match(verdict.reason, /CLAUDE_API_KEY= ANTHROPIC_API_KEY= npm run record/);
    assert.doesNotMatch(verdict.reason, /sk-ant-secret/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.anthropic.com/v1/models?limit=1");
    assert.equal(calls[0].init.headers["x-api-key"], "sk-ant-secret");

    const alone = await checkModelKey({ CLAUDE_API_KEY: "sk-ant-secret" }, HAIKU, answering(401, {}).send);

    assert.equal(alone.ok, false);
    assert.doesNotMatch(alone.reason, /게이트웨이/);
});

test("게이트웨이로 뜰 때는 시나리오 모델의 토큰 세기로 키를 묻고, 거절되면 멈춘다", async () =>
{
    const accepted = answering(200, { input_tokens: 8 });

    assert.deepEqual(await checkModelKey({ AI_GATEWAY_API_KEY: "g" }, HAIKU, accepted.send), { ok: true, route: "gateway", name: "AI_GATEWAY_API_KEY" });
    assert.equal(accepted.calls[0].url, "https://ai-gateway.vercel.sh/v1/messages/count_tokens");
    assert.equal(accepted.calls[0].init.headers.authorization, "Bearer g");
    assert.equal(JSON.parse(accepted.calls[0].init.body).model, "anthropic/claude-haiku-5.5");

    const rejected = await checkModelKey({ AI_GATEWAY_API_KEY: "g" }, HAIKU, answering(403, { error: { message: "nope" } }).send);

    assert.equal(rejected.ok, false);
    assert.match(rejected.reason, /AI_GATEWAY_API_KEY 를 거절했어요\(403 nope\)/);
});

test("키가 없거나 확인하러 닿지 못하면 멈추고, 거절이 아닌 답(429 · 5xx)이면 뜨기를 이어 간다", async () =>
{
    assert.equal((await checkModelKey({}, HAIKU, answering(200, {}).send)).ok, false);

    const unreachable = await checkModelKey({ CLAUDE_API_KEY: "c" }, HAIKU, async () =>
    {
        throw new Error("ECONNREFUSED");
    });

    assert.equal(unreachable.ok, false);
    assert.match(unreachable.reason, /api\.anthropic\.com 에 닿지 못했어요\(ECONNREFUSED\)/);
    assert.equal((await checkModelKey({ CLAUDE_API_KEY: "c" }, HAIKU, answering(429, {}).send)).ok, true);
    assert.equal((await checkModelKey({ CLAUDE_API_KEY: "c" }, HAIKU, answering(529, {}).send)).ok, true);
});
