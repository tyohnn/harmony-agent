import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { decodeTape, mergeDeltas, scenarioHash, type Scenario, type TapeCall } from "@os-playground/session";

import type { FetchLike } from "./egress";
import { bindTape, noteTapeSession, scenarioOptions, tapedSend, tapeForPrompt } from "./model-tape";

/**
 * 모델 테이프(2026-11-09). 대리 창구의 모델 경로에 끼운 `send` 를 가짜 위 서버로 검증한다. 클로드 코드를 실행하지 않고, 클로드 코드가 보내는 요청의 모양만 흉내 낸다.
 * 진짜 클로드 코드가 테이프로 실행되는지는 셸의 e2e(`session.spec.ts`)가 검증한다.
 */
let root = "";

const PROMPT = "README 의 오타를 고쳐 줘";
const RECORDED_SEAT = "/root/.os-playground/seats/d1/dm-p1";
const NOW_SEAT = "/root/.os-playground/seats/d2/dm-p1";

const scenario: Scenario = { name: "readme-typo", description: "README 의 오타를 고친다", model: "haiku-5.5", setup: { kind: "dm" }, messages: [{ text: PROMPT }] };

const request = (seat: string, lastUser: string): string => JSON.stringify({
    model: "claude-haiku-5-5",
    system: [{ type: "text", text: `# Environment\n - Primary working directory: ${seat}/work` }],
    messages: [{ role: "user", content: [{ type: "text", text: lastUser }] }],
});

const stream = (path: string): string =>
    [
        `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_1", name: "Read", input: {} } })}`,
        `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: `{"file_path":"${path.slice(0, 20)}` } })}`,
        `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: `${path.slice(20)}"}` } })}`,
        `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 0 })}`,
    ].join("\n\n") + "\n\n";

const call = (route: string, lastUser: string, body: string): TapeCall => ({ kind: "call", route, model: "claude-haiku-5-5", lastUser, shape: "", status: 200, contentType: "text/event-stream", body });

const writeScenario = (name: string, first: string, calls: ReadonlyArray<TapeCall>, more: Scenario["messages"] = []): void =>
{
    const dir = join(root, "recordings", name);
    const own: Scenario = { ...scenario, name, messages: [{ text: first }, ...more] };

    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "scenario.json"), JSON.stringify(own));
    writeFileSync(join(dir, "tape.jsonl"), [JSON.stringify({ kind: "tape", version: 1, scenario: name, scenarioHash: scenarioHash(own), model: "claude-haiku-5-5", recordedAt: "2026-11-09T03:00:00.000Z", costUsd: 0.003 }), ...calls.map((entry) => JSON.stringify(entry))].join("\n") + "\n");
};

const post = (body: string): RequestInit => ({ method: "POST", body });

const never: FetchLike = vi.fn(() => Promise.reject(new Error("재생은 위로 보내지 않는다")));

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-tape-"));
    writeScenario("readme-typo", PROMPT, [
        call("v1/messages", "<session>\nREADME 의 오타를 고쳐 줘", "event: message_start\n\n"),
        call("v1/messages", "# Environment", mergeDeltas(stream("{{cwd}}/work/README.md"))),
        call("v1/messages/count_tokens", "foo", "{\"input_tokens\":12}"),
    ]);
    writeScenario("only-title", "제목만 짓기", [call("v1/messages", "<session>", "event: message_start\n\n")]);
    writeScenario("remember", "기억해 둬", [
        call("v1/messages", "# Environment", "첫 세션의 답"),
        { ...call("v1/messages", "# Environment", "둘째 세션의 답"), session: 1 },
    ], [{ text: "이어서 하는 말" }, { text: "뭐였는지 말해 줘", newSession: true }]);
});

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });
});

describe("모델 테이프", () =>
{
    it("녹화하는 동안 대리 창구는 모델의 답을 그대로 돌려주고 테이프에 한 줄씩 적는다", async () =>
    {
        const file = join(root, "recording.jsonl");
        const raw = stream(`${RECORDED_SEAT}/work/README.md`);
        const upstream: FetchLike = vi.fn(() => Promise.resolve(new Response(raw, { headers: { "content-type": "text/event-stream" } })));
        const answered = await tapedSend(upstream, "v1/messages", "s-record", { KERNEL_MODE: "real", KERNEL_MODEL_TAPE: `record:${file}` })("https://api.anthropic.com/v1/messages", post(request(RECORDED_SEAT, "# Environment")));

        expect(await answered.text()).toBe(raw);
        expect(upstream).toHaveBeenCalledTimes(1);

        const lines = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line) as TapeCall);

        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatchObject({ kind: "call", route: "v1/messages", model: "claude-haiku-5-5", status: 200 });
        expect(lines[0]?.body).toContain("{{cwd}}/work/README.md");
        expect(lines[0]?.body).not.toContain(RECORDED_SEAT);
        expect(decodeTape([JSON.stringify({ kind: "tape", version: 1, scenario: "x", scenarioHash: "0", model: "m", recordedAt: "t", costUsd: 0 }), ...readFileSync(file, "utf8").trim().split("\n")].join("\n"))?.calls).toHaveLength(1);
    });

    it("재생하는 동안 대리 창구는 모델을 호출하지 않고 테이프의 답을 돌려준다. 재생은 모델 키 없이도 실행된다", async () =>
    {
        expect(bindTape("s-replay", "readme-typo", root)).toMatchObject({ name: "readme-typo" });

        const answered = await tapedSend(never, "v1/messages", "s-replay", {})("https://api.anthropic.com/v1/messages", post(request(NOW_SEAT, "# Environment\nYou have been invoked")));
        const text = await answered.text();

        expect(answered.status).toBe(200);
        expect(text).toContain(`${NOW_SEAT}/work/README.md`);
        expect(never).not.toHaveBeenCalled();
    });

    it("세션의 첫 메시지로 테이프를 선택하고, 맞는 테이프가 없으면 선택하지 않는다. 그 턴은 옛 이벤트 녹화의 재생으로 간다. 새 DM 에서 보낸 메시지도 세션의 첫 메시지이라 그 테이프를 선택하지만, 이어서 한 말은 선택하지 않는다", () =>
    {
        expect(tapeForPrompt(PROMPT, root)).toBe("readme-typo");
        expect(tapeForPrompt(`  ${PROMPT}\n`, root)).toBe("readme-typo");
        expect(tapeForPrompt("녹화가 없을 아무 말", root)).toBeUndefined();
        expect(tapeForPrompt("뭐였는지 말해 줘", root)).toBe("remember");
        expect(tapeForPrompt("이어서 하는 말", root)).toBeUndefined();
        expect(bindTape("s-none", "없는-시나리오", root)).toBeUndefined();
    });

    it("테이프로 실행되는 턴은 시나리오의 모델 · 노력 · 권한 방식으로 실행된다. 권한 방식을 적지 않았으면 묻는 쪽(승인 요청)이다. 입력칸에서 선택한 것을 따르면 모델이 달라 짝지어지지 않고 녹화할 때 섰던 승인 카드가 서지 않는다", () =>
    {
        expect(scenarioOptions({ ...scenario, effort: "low", mode: "default" })).toEqual({ model: "haiku-5.5", effort: "low", mode: "default" });
        expect(scenarioOptions(scenario)).toEqual({ model: "haiku-5.5", mode: "default" });
    });

    it("새 DM 을 여는 시나리오는 세션마다 그 세션의 줄 안에서만 답한다. 첫 호출의 마지막 메시지가 같아도 앞 세션의 답을 가져가지 않는다", async () =>
    {
        bindTape("s-first", "remember", root, "기억해 둬");
        bindTape("s-second", "remember", root, "뭐였는지 말해 줘");

        const ask = (sessionId: string): Promise<Response> => tapedSend(never, "v1/messages", sessionId, {})("https://api.anthropic.com/v1/messages", post(request(NOW_SEAT, "# Environment")));

        expect(await (await ask("s-second")).text()).toBe("둘째 세션의 답");
        expect(await (await ask("s-first")).text()).toBe("첫 세션의 답");
    });

    it("녹화하는 동안 처음 본 세션부터 차례로 번호를 매겨, 둘째 세션의 줄에만 그 번호를 적는다", async () =>
    {
        const file = join(root, "two-sessions.jsonl");
        const upstream: FetchLike = () => Promise.resolve(new Response("{}", { headers: { "content-type": "application/json" } }));
        const env = { KERNEL_MODE: "real", KERNEL_MODEL_TAPE: `record:${file}` };

        await tapedSend(upstream, "v1/messages", "r-one", env)("https://api.anthropic.com/v1/messages", post(request(RECORDED_SEAT, "기억해 둬")));
        await tapedSend(upstream, "v1/messages", "r-two", env)("https://api.anthropic.com/v1/messages", post(request(RECORDED_SEAT, "뭐였는지")));
        await tapedSend(upstream, "v1/messages", "r-one", env)("https://api.anthropic.com/v1/messages", post(request(RECORDED_SEAT, "또")));

        expect(readFileSync(file, "utf8").trim().split("\n").map((line) => (JSON.parse(line) as TapeCall).session)).toEqual([undefined, 1, undefined]);
    });

    it("녹화할 때 응답의 DB 번호를 이름표로 적고, 재생은 번호가 다른 같은 이름으로 되돌려 도구가 지금의 위치에 쓴다", async () =>
    {
        const file = join(root, "labels.jsonl");
        const listed = (id: string): string => JSON.stringify({
            model: "claude-haiku-5-5",
            messages: [{ role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: JSON.stringify({ spaces: [{ space: `team:${id}`, name: "마케팅" }] }) }] }],
        });
        const recordedId = "970c6282-2de5-401a-a850-a3beffc1d4b4";
        const nowId = "252d8464-08a4-46da-8a5c-dc22d032dc7e";
        const upstream: FetchLike = () => Promise.resolve(new Response(`{"space":"team:${recordedId}"}`, { headers: { "content-type": "application/json" } }));

        await tapedSend(upstream, "v1/messages", "r-labels", { KERNEL_MODE: "real", KERNEL_MODEL_TAPE: `record:${file}` })("https://api.anthropic.com/v1/messages", post(listed(recordedId)));

        const recorded = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line) as TapeCall);

        expect(recorded[0]?.body).toBe("{\"space\":\"team:{{id:마케팅}}\"}");

        writeScenario("labels", "마케팅 공간에 써 줘", recorded);
        bindTape("s-labels", "labels", root);

        const answered = await tapedSend(never, "v1/messages", "s-labels", {})("https://api.anthropic.com/v1/messages", post(listed(nowId)));

        expect(await answered.text()).toBe(`{"space":"team:${nowId}"}`);
    });

    it("녹화하는 동안 턴을 연 세션의 첫 메시지를 처음 한 번만 견줄 키(절대 경로 · DB 번호를 제거한 텍스트)로 적고, 세션의 번호는 호출의 번호와 같다", async () =>
    {
        const file = join(root, "session-lines.jsonl");
        const env = { KERNEL_MODE: "real", KERNEL_MODEL_TAPE: `record:${file}` };
        const upstream: FetchLike = () => Promise.resolve(new Response("{}", { headers: { "content-type": "application/json" } }));

        noteTapeSession("n-one", "카피를 써 줘", env);
        await tapedSend(upstream, "v1/messages", "n-one", env)("https://api.anthropic.com/v1/messages", post(request(RECORDED_SEAT, "카피를 써 줘")));
        noteTapeSession("n-one", "카피를 써 줘", env);
        noteTapeSession("n-two", "카피가 전합니다. /home/kim/seats/d1/drive 에서 근거를 받아 주세요.", env);
        await tapedSend(upstream, "v1/messages", "n-two", env)("https://api.anthropic.com/v1/messages", post(request(RECORDED_SEAT, "카피가 전합니다")));

        const lines = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { kind: string; session?: number; prompt?: string });

        expect(lines.filter((line) => line.kind === "session")).toEqual([{ kind: "session", session: 0, prompt: "카피를 써 줘" }, { kind: "session", session: 1, prompt: "카피가 전합니다. {{path}} 에서 근거를 받아 주세요." }]);
        expect(lines.filter((line) => line.kind === "call").map((line) => line.session)).toEqual([undefined, 1]);
    });

    it("에이전트가 연 세션(전한 말 · 위임)도 테이프에 적힌 첫 메시지로 그 테이프를 선택하고 그 세션의 줄에 묶인다", async () =>
    {
        writeScenario("relay", "카피를 써 줘", [
            call("v1/messages", "# Environment", "카피의 답"),
            { ...call("v1/messages", "# Environment", "팀장의 답"), session: 1 },
        ]);
        appendFileSync(join(root, "recordings", "relay", "tape.jsonl"), `${JSON.stringify({ kind: "session", session: 1, prompt: "카피가 전합니다. 근거를 받아 주세요." })}\n`);

        const relayed = "  카피가 전합니다. 근거를 받아 주세요.\n";

        expect(tapeForPrompt(relayed, root)).toBe("relay");
        bindTape("s-relayed", "relay", root, relayed);

        const answered = await tapedSend(never, "v1/messages", "s-relayed", {})("https://api.anthropic.com/v1/messages", post(request(NOW_SEAT, "# Environment")));

        expect(await answered.text()).toBe("팀장의 답");
    });

    it("나란히 실행되는 두 세션은 서로의 테이프 줄을 가져가지 않는다", async () =>
    {
        bindTape("s-left", "readme-typo", root);
        bindTape("s-right", "readme-typo", root);

        const ask = (sessionId: string): Promise<Response> => tapedSend(never, "v1/messages", sessionId, {})("https://api.anthropic.com/v1/messages", post(request(NOW_SEAT, "# Environment")));
        const [left, right] = await Promise.all([ask("s-left"), ask("s-right")]);

        expect(left.status).toBe(200);
        expect(right.status).toBe(200);
        expect(await left.text()).toBe(await right.text());
    });

    it("테이프의 답이 떨어지면 다시 보내지 않을 모델 오류(400)로 답하고 그 턴만 멈춘다", async () =>
    {
        bindTape("s-short", "only-title", root);

        const ask = (): Promise<Response> => tapedSend(never, "v1/messages", "s-short", {})("https://api.anthropic.com/v1/messages", post(request(NOW_SEAT, "<session>")));

        expect((await ask()).status).toBe(200);

        const exhausted = await ask();

        expect(exhausted.status).toBe(400);
        expect(await exhausted.json()).toMatchObject({ type: "error", error: { type: "invalid_request_error" } });
    });

    it("토큰 세기(count_tokens)도 테이프에서 답한다", async () =>
    {
        bindTape("s-count", "readme-typo", root);

        const answered = await tapedSend(never, "v1/messages/count_tokens", "s-count", {})("https://api.anthropic.com/v1/messages/count_tokens", post(request(NOW_SEAT, "foo")));

        expect(await answered.json()).toEqual({ input_tokens: 12 });
    });

    it("테이프에 묶이지 않았고 녹화하는 중도 아니면 받은 것을 그대로 쓴다. 녹화는 실물 모드에서 Vercel 밖일 때만 켜진다(배포한 서버의 디스크에 대화가 남지 않게)", () =>
    {
        const upstream: FetchLike = vi.fn();
        const file = join(root, "never.jsonl");

        expect(tapedSend(upstream, "v1/messages", "s-plain", {})).toBe(upstream);
        expect(tapedSend(upstream, "v1/messages", "s-plain", { KERNEL_MODEL_TAPE: `record:${file}` })).toBe(upstream);
        expect(tapedSend(upstream, "v1/messages", "s-plain", { KERNEL_MODE: "real", VERCEL: "1", KERNEL_MODEL_TAPE: `record:${file}` })).toBe(upstream);
    });
});
