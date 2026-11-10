import { describe, expect, it } from "vitest";

import { decodeScenario, drifted, mergeDeltas, neutralize, pickCall, placeOf, requestKeys, requestShape, restore, scenarioHash, sessionOpeners, TAPE_PLACE, type TapeCall } from "./tape";

/**
 * 테이프(2026-11-09, `docs/decisions/2026-11-09-녹취는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-돌린다.md`).
 * 스파이크에서 본 실물의 모양을 줄였다: 스트림 답(`event: …\ndata: …`), 환경 절에 적힌 작업 폴더, 나란히 오는 제목 짓기와 본 차례.
 */
const SEAT = "/root/.os-playground/seats/d1/dm-p1";

const sse = (...events: ReadonlyArray<Record<string, unknown>>): string => events.map((event) => `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}`).join("\n\n") + "\n\n";

const toolStream = sse(
    { type: "message_start", message: { id: "msg_1" } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "README 를 " } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "고칠게요." } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_1", name: "Edit", input: {} } },
    { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{\"file_path\":\"/root/.os-playground/se" } },
    { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "ats/d1/dm-p1/work/README.md\"}" } },
    { type: "content_block_stop", index: 1 },
    { type: "message_stop" },
);

/** 스트림에서 블록마다의 글과 도구 입력을 모은다 */
const blocksOf = (body: string): Record<number, string> =>
{
    const out: Record<number, string> = {};

    for (const chunk of body.split("\n\n"))
    {
        const data = chunk.split("\n").find((line) => line.startsWith("data: "));
        const parsed: unknown = data === undefined ? undefined : JSON.parse(data.slice(6));

        if (typeof parsed === "object" && parsed !== null && "delta" in parsed && "index" in parsed && typeof parsed.index === "number" && typeof parsed.delta === "object" && parsed.delta !== null)
        {
            const delta = parsed.delta;
            const piece = "partial_json" in delta ? delta.partial_json : "text" in delta ? delta.text : "";

            out[parsed.index] = (out[parsed.index] ?? "") + String(piece);
        }
    }

    return out;
};

const request = (lastUser: string, extra: Record<string, unknown> = {}): string => JSON.stringify({
    model: "claude-haiku-5-5",
    system: [{ type: "text", text: `# Environment\n - Primary working directory: ${SEAT}/work\n - Is a git repository: true` }],
    messages: [{ role: "user", content: [{ type: "text", text: lastUser }] }],
    ...extra,
});

const call = (lastUser: string, body = "{}"): TapeCall => ({ kind: "call", route: "v1/messages", model: "claude-haiku-5-5", lastUser, shape: "", status: 200, contentType: "text/event-stream", body });

describe("테이프의 경로", () =>
{
    it("적을 때 자리의 절대 경로를 {{cwd}} 로 바꾸고 재생할 때 지금 자리로 되돌린다. 모델의 도구 입력에는 녹취를 뜬 자리의 경로가 박혀 있다", () =>
    {
        const place = placeOf(request("고쳐 줘"));

        expect(place).toBe(SEAT);

        const kept = neutralize(`{"file_path":"${SEAT}/work/README.md","drive":"${SEAT}/drive/a.md"}`, place);

        expect(kept).toBe(`{"file_path":"${TAPE_PLACE}/work/README.md","drive":"${TAPE_PLACE}/drive/a.md"}`);
        expect(restore(kept, "/root/.os-playground/seats/d2/dm-p1")).toBe("{\"file_path\":\"/root/.os-playground/seats/d2/dm-p1/work/README.md\",\"drive\":\"/root/.os-playground/seats/d2/dm-p1/drive/a.md\"}");
        expect(placeOf(JSON.stringify({ model: "m", messages: [] }))).toBeUndefined();
    });

    it("스트림의 조각은 블록마다 하나로 합쳐 적는다. 경로가 조각 사이에 갈라지기 때문이다", () =>
    {
        const merged = mergeDeltas(toolStream);

        expect(merged.match(/event: content_block_delta/g)).toHaveLength(2);
        expect(neutralize(merged, SEAT)).toContain(`${TAPE_PLACE}/work/README.md`);
        expect(neutralize(toolStream, SEAT)).not.toContain(TAPE_PLACE);
    });

    it("합친 스트림을 읽으면 원래 스트림과 같은 글과 같은 도구 입력이 된다", () =>
    {
        expect(blocksOf(mergeDeltas(toolStream))).toEqual(blocksOf(toolStream));
        expect(mergeDeltas("{\"type\":\"message\"}")).toBe("{\"type\":\"message\"}");
    });
});

describe("테이프의 짝짓기", () =>
{
    it("같은 길 · 같은 모델의 줄 가운데 마지막 말이 가장 길게 같은 줄을 고르고, 같으면 앞선 줄이다. 제목 짓기와 본 차례가 나란히 와서 차례가 바뀐다", () =>
    {
        const tape = [call("<session>\nREADME 고쳐 줘\n</session>\nWrite the title"), call("# Environment\nYou have been invoked"), call("# Environment\nYou have been invoked")];
        const main = requestKeys("v1/messages", request("# Environment\nYou have been invoked in a new place"));

        expect(main.lastUser.startsWith("[")).toBe(false);
        expect(pickCall(tape, new Set(), main)).toBe(1);
        expect(pickCall(tape, new Set(), requestKeys("v1/messages", request("<session>\nREADME 고쳐 줘\n</session>\nWrite the title")))).toBe(0);
        expect(pickCall(tape, new Set(), requestKeys("v1/messages/count_tokens", request("# Environment")))).toBeUndefined();
        expect(pickCall(tape, new Set(), { ...main, model: "claude-opus-5-5" })).toBeUndefined();
    });

    it("이미 쓴 줄은 다시 고르지 않고, 남은 줄이 없으면 고르지 않는다", () =>
    {
        const tape = [call("# Environment"), call("# Environment")];
        const keys = requestKeys("v1/messages", request("# Environment"));

        expect(pickCall(tape, new Set([0]), keys)).toBe(1);
        expect(pickCall(tape, new Set([0, 1]), keys)).toBeUndefined();
    });
});

describe("테이프의 어긋남", () =>
{
    const toolTurn = (isError: boolean, tokensLeft: number, tools: ReadonlyArray<string> = ["Bash", "Edit"]): string => JSON.stringify({
        model: "claude-haiku-5-5",
        tools: tools.map((name) => ({ name })),
        metadata: { user_id: `session_${tokensLeft}` },
        messages: [
            { role: "user", content: [{ type: "text", text: `<total_tokens>${tokensLeft} tokens left</total_tokens>` }] },
            { role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: "Edit", input: {} }] },
            { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", is_error: isError, content: "done at 2026-11-09T03:00:00Z" }] },
        ],
    });

    it("요청의 모양은 남은 토큰 수 · 시각 · 세션 번호를 걷고 견준다. 그것만 다르면 어긋나지 않았다", () =>
    {
        expect(drifted(requestShape(toolTurn(false, 14976020)), requestShape(toolTurn(false, 14975751)))).toBe(false);
    });

    it("도구 목록이나 도구 결과의 성공 여부가 달라지면 어긋났다", () =>
    {
        expect(drifted(requestShape(toolTurn(false, 1)), requestShape(toolTurn(true, 1)))).toBe(true);
        expect(drifted(requestShape(toolTurn(false, 1)), requestShape(toolTurn(false, 1, ["Bash"])))).toBe(true);
    });
});

describe("시나리오", () =>
{
    const scenario = { name: "readme-typo", description: "README 의 오타를 고친다", model: "haiku-5.5", setup: { kind: "dm" }, messages: [{ text: "README 의 오타를 고쳐 줘" }] };

    it("시나리오 파일은 Effect Schema 로 읽고, 모르는 칸이나 빈 말 목록은 거절한다. 승인의 답은 허용 · 항상 허용 · 거부 셋이다", () =>
    {
        expect(decodeScenario(JSON.stringify(scenario))).toMatchObject({ name: "readme-typo", setup: { kind: "dm" } });
        expect(decodeScenario(JSON.stringify({ ...scenario, extra: 1 }))).toBeUndefined();
        expect(decodeScenario(JSON.stringify({ ...scenario, approvals: "always" }))).toMatchObject({ approvals: "always" });
        expect(decodeScenario(JSON.stringify({ ...scenario, approvals: "sometimes" }))).toBeUndefined();
        expect(decodeScenario(JSON.stringify({ ...scenario, messages: [] }))).toBeUndefined();
        expect(decodeScenario(JSON.stringify({ ...scenario, name: "README 고치기" }))).toBeUndefined();
        expect(decodeScenario("{")).toBeUndefined();
    });

    it("시나리오는 새 배포의 이름 · 설치할 본보기 앱 · 앱 화면의 요소에 다는 댓글 단계를 받고, 모르는 앱이나 이름 없는 요소는 거절한다", () =>
    {
        const comment = { ...scenario, setup: { kind: "dm", name: "하모니" }, apps: ["sample-todo"], messages: [{ text: "카드를 보여 줘" }, { text: "@하모니 이 카드는?", comment: { label: "우유 사기", ref: "li" } }] };

        expect(decodeScenario(JSON.stringify(comment))).toMatchObject({ setup: { kind: "dm", name: "하모니" }, apps: ["sample-todo"], messages: [{}, { comment: { label: "우유 사기" } }] });
        expect(decodeScenario(JSON.stringify({ ...comment, apps: ["notion"] }))).toBeUndefined();
        expect(decodeScenario(JSON.stringify({ ...comment, messages: [{ text: "@하모니", comment: { ref: "li" } }] }))).toBeUndefined();
    });

    it("말에는 시나리오 폴더의 그림 하나를 붙이고(파일 이름만, 폴더 밖은 거절), 보낸 뒤 몇 ms 에 멈출지 적을 수 있다", () =>
    {
        const message = (extra: Record<string, unknown>): string => JSON.stringify({ ...scenario, messages: [{ text: "이 그림을 봐 줘", ...extra }] });

        expect(decodeScenario(message({ upload: "picture.png" }))?.messages[0]).toEqual({ text: "이 그림을 봐 줘", upload: "picture.png" });
        expect(decodeScenario(message({ interruptAfterMs: 8000 }))?.messages[0]).toEqual({ text: "이 그림을 봐 줘", interruptAfterMs: 8000 });
        expect(decodeScenario(message({ upload: "../secret.png" }))).toBeUndefined();
        expect(decodeScenario(message({ upload: "dir/picture.png" }))).toBeUndefined();
        expect(decodeScenario(message({ interruptAfterMs: 0 }))).toBeUndefined();
    });

    it("새 배포는 정의의 지침(system)을 함께 세울 수 있고, 말은 앞 DM 을 보관한 뒤 같은 배포와의 새 DM 에서 보낼 수 있다(newSession)", () =>
    {
        const decoded = decodeScenario(JSON.stringify({ ...scenario, setup: { kind: "dm", system: "선호는 메모리에 적어" }, messages: [{ text: "기억해 둬" }, { text: "뭐였지?", newSession: true }] }));

        expect(decoded?.setup).toEqual({ kind: "dm", system: "선호는 메모리에 적어" });
        expect(decoded?.messages[1]).toEqual({ text: "뭐였지?", newSession: true });
        expect(decodeScenario(JSON.stringify({ ...scenario, setup: { kind: "harmony", system: "고칠 수 없다" } }))).toBeUndefined();
        const plain = decodeScenario(JSON.stringify(scenario));

        expect(decoded === undefined ? [] : sessionOpeners(decoded)).toEqual(["기억해 둬", "뭐였지?"]);
        expect(plain === undefined ? [] : sessionOpeners(plain)).toEqual(["README 의 오타를 고쳐 줘"]);
    });

    it("새 DM 에서 보내는 말이 앞 세션을 연 말과 같으면 몇 번째 세션인지 가리지 못해 거절한다", () =>
    {
        expect(decodeScenario(JSON.stringify({ ...scenario, messages: [{ text: "기억해 둬" }, { text: " 기억해 둬 ", newSession: true }] }))).toBeUndefined();
    });

    it("시나리오를 고치면 지문이 바뀌어 그 테이프는 낡았다. 띄어쓰기와 칸의 차례만 바꾸면 지문이 같다", () =>
    {
        const decoded = decodeScenario(JSON.stringify(scenario));
        const reordered = decodeScenario(`{ "setup": {"kind":"dm"},\n  "messages": [{"text":"README 의 오타를 고쳐 줘"}], "model":"haiku-5.5", "description":"README 의 오타를 고친다", "name":"readme-typo" }`);
        const changed = decodeScenario(JSON.stringify({ ...scenario, messages: [{ text: "README 를 고쳐 줘" }] }));

        expect(decoded).toBeDefined();
        expect(reordered).toBeDefined();
        expect(changed).toBeDefined();

        if (decoded === undefined || reordered === undefined || changed === undefined)
        {
            return;
        }

        expect(scenarioHash(reordered)).toBe(scenarioHash(decoded));
        expect(scenarioHash(changed)).not.toBe(scenarioHash(decoded));
        expect(scenarioHash(decoded)).toMatch(/^[0-9a-f]{16}$/);
    });
});
