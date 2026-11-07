import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Schema } from "effect";
import { randomUUID } from "node:crypto";

import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { localConfig } from "../config";
import { grantToken } from "../grants";
import { SYSTEM_TOOLS } from "./index";
import { answerSystemTools, inputSchemaOf } from "./mcp";
import { defineTool, mcpToolName, type SystemTool } from "./registry";
import { OS_TOKEN_ENV, openSystemTurn, systemToolsUrl, type OpenedSystemTurn } from "./remote";

/**
 * 시스템 도구의 HTTP MCP 창구(실행 구조 C-2). 실물 클로드 코드처럼 MCP 클라이언트를 창구에 붙여, 받는 도구 목록과 도구를 부른 답,
 * 차례의 열쇠가 어디까지 듣는지를 잰다. 창구의 HTTP 는 커널의 함수(`answerSystemTools`)를 바로 부른다. 모델은 부르지 않는다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });
const opened: Array<OpenedSystemTurn> = [];
// ⚠ 차례는 장부의 세션 아래에 선다
const sessions = { s1: randomUUID(), s2: randomUUID() };

beforeAll(async () =>
{
    for (const id of Object.values(sessions))
    {
        await config.store.createSession({ id, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "써 줘", model: "m", recordedAt: "2026-11-06T00:00:00.000Z", sdkVersion: "0" }, createdAt: "2026-11-06T00:00:00.000Z", instanceId: "i1" });
    }
});

afterEach(async () =>
{
    for (const turn of opened.splice(0))
    {
        await turn.release();
    }
});

/** 창구의 라우트를 흉내 낸다. 주소의 세션으로 커널의 창구를 부른다 */
const route = async (input: string | URL | Request, init?: RequestInit): Promise<Response> =>
{
    const request = new Request(input, init);
    const sessionId = decodeURIComponent(/\/api\/sessions\/([^/]+)\/os$/.exec(new URL(request.url).pathname)?.[1] ?? "");

    // ⚠ 창구는 차례를 연 쪽의 메모리가 아니라 장부에서 차례를 다시 읽는다. 장부만 같게 넘긴다
    return answerSystemTools(sessionId, request, { env: { ...config }, tools: [...SYSTEM_TOOLS, echo] });
};

const open = async (tools: ReadonlyArray<SystemTool>, sessionId: string = sessions.s1): Promise<OpenedSystemTurn> =>
{
    const turn = await openSystemTurn({ caller: { sessionId, instanceId: "i1" }, tools, config });

    if (turn === undefined)
    {
        throw new Error("차례를 열지 못했다");
    }

    opened.push(turn);

    return turn;
};

/** 클로드 코드가 환경에서 채운 머리. 열쇠는 실행기의 환경에 있다 */
const bearer = (turn: OpenedSystemTurn): string => `Bearer ${turn.env[OS_TOKEN_ENV] ?? ""}`;

const connect = async (turn: OpenedSystemTurn): Promise<Client> =>
{
    const client = new Client({ name: "test", version: "0" });

    await client.connect(new StreamableHTTPClientTransport(new URL(turn.server.url), { fetch: route, requestInit: { headers: { authorization: bearer(turn) } } }));

    return client;
};

/** 머리를 바꿔 tools/list 를 한 번 부른다(옛 판의 상태 없는 요청) */
const listWith = async (url: string, authorization: string | undefined): Promise<Response> =>
    route(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25", ...(authorization === undefined ? {} : { authorization }) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });

const echo = defineTool({
    name: "test.echo",
    description: "받은 말을 돌려준다",
    input: Schema.Struct({ word: Schema.String.check(Schema.makeFilter((word: string) => word !== "금지", { description: "「금지」가 아닌 말" })) }),
    access: "deployment",
    readOnly: true,
    run: async (input, by) => (input.word === "실패" ? { ok: false, message: "실패라고 했어요." } : { ok: true, data: { word: input.word, sessionId: by.sessionId, approved: by.approved === true } }),
});

/** 클로드 코드처럼 도구 호출 번호를 `_meta` 에 실어 `test.echo` 를 부른다 */
const echoed = async (client: Client, word: string, toolUseId: string | undefined) =>
    client.callTool({ name: "test_echo", arguments: { word }, ...(toolUseId === undefined ? {} : { _meta: { "claudecode/toolUseId": toolUseId } }) });

const REFUSED = { isError: true, content: [{ type: "text", text: expect.stringContaining("알린 도구 호출이 아니거나") }] };

describe("os 창구", () =>
{
    it("차례의 서버는 창구의 주소를 가리키는 HTTP 서버이고, 열쇠는 머리가 아니라 실행기의 환경에 싣고, 도구 검색 뒤로 미루지 않는다", async () =>
    {
        const turn = await open([echo]);

        expect(turn.server).toMatchObject({ type: "http", url: systemToolsUrl(sessions.s1), alwaysLoad: true });
        expect(turn.server.headers.authorization).toBe(`Bearer \${${OS_TOKEN_ENV}}`);
        expect(bearer(turn)).toMatch(/^Bearer \S+\.\S+$/);
    });

    it("도구는 밑줄 이름 · 한국어 설명 · 읽기 표시와 함께 선다", async () =>
    {
        const { tools } = await (await connect(await open(SYSTEM_TOOLS))).listTools();

        expect(tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint, tool.annotations?.destructiveHint])).toEqual(SYSTEM_TOOLS.map((tool) => [mcpToolName(tool.name), tool.readOnly, tool.destructive]));
        expect(tools.map((tool) => tool.description)).toEqual(SYSTEM_TOOLS.map((tool) => tool.description));
        expect(tools.every((tool) => tool._meta?.["anthropic/alwaysLoad"] === true)).toBe(true);
    });

    it("도구의 입력 모양은 Effect Schema 의 JSON Schema 그대로다", async () =>
    {
        const { tools } = await (await connect(await open(SYSTEM_TOOLS))).listTools();

        for (const tool of SYSTEM_TOOLS)
        {
            expect(tools.find((each) => each.name === mcpToolName(tool.name))?.inputSchema).toEqual(Schema.toJsonSchemaDocument(tool.input).schema);
        }
    });

    it("부른 도구의 답은 JSON 글과 structuredContent 로, 처리기의 실패는 isError 와 한국어 글로 돌려준다. 처리기는 그 차례의 세션 자격으로 불린다", async () =>
    {
        const turn = await open([echo]);
        const client = await connect(turn);

        await turn.expect("tu1", "mcp__os__test_echo", { word: "가을" }, false);
        await turn.expect("tu2", "mcp__os__test_echo", { word: "실패" }, false);

        expect(await echoed(client, "가을", "tu1")).toEqual({
            content: [{ type: "text", text: `{"word":"가을","sessionId":"${sessions.s1}","approved":false}` }],
            structuredContent: { word: "가을", sessionId: sessions.s1, approved: false },
        });
        expect(await echoed(client, "실패", "tu2")).toEqual({ content: [{ type: "text", text: "실패라고 했어요." }], isError: true });
    });

    it("들어온 입력은 Effect Schema 로 확인해, JSON Schema 로 옮기지 못한 규칙도 지킨다", async () =>
    {
        const turn = await open([echo]);

        await turn.expect("tu1", "mcp__os__test_echo", { word: "금지" }, false);

        expect(await echoed(await connect(turn), "금지", "tu1")).toMatchObject({ isError: true, content: [{ type: "text", text: expect.stringContaining("입력이 맞지 않아요") }] });
    });

    it("사람이 허락한 호출이면 장부에서 그 허락을 꺼내 approved 로 싣고, 허락 하나는 같은 입력의 호출 하나에만 쓰인다", async () =>
    {
        const turn = await open([echo]);
        const client = await connect(turn);

        await turn.approve(echo.keyOf({ word: "첫째" }) ?? "");

        for (const toolUseId of ["tu1", "tu2", "tu3"])
        {
            await turn.expect(toolUseId, "mcp__os__test_echo", { word: toolUseId === "tu2" ? "둘째" : "첫째" }, false);
        }

        expect(await echoed(client, "둘째", "tu2")).toMatchObject({ structuredContent: { approved: false } });
        expect(await echoed(client, "첫째", "tu1")).toMatchObject({ structuredContent: { approved: true } });
        expect(await echoed(client, "첫째", "tu3")).toMatchObject({ structuredContent: { approved: false } });
    });

    it("훅으로 알리지 않은 호출은 처리하지 않는다. 모델이 셸에서 열쇠로 창구를 불러 권한의 물음을 건너뛰지 못한다", async () =>
    {
        const turn = await open([echo]);
        const client = await connect(turn);

        expect(await echoed(client, "몰래", "tu1")).toMatchObject(REFUSED);

        await turn.expect("tu1", "mcp__os__test_echo", { word: "가을" }, false);

        expect(await echoed(client, "가을", undefined)).toMatchObject(REFUSED);
        expect(await echoed(client, "가을", "tu9")).toMatchObject(REFUSED);
        expect(await echoed(client, "겨울", "tu1")).toMatchObject(REFUSED);
        expect(await echoed(client, "가을", "tu1")).toMatchObject({ structuredContent: { word: "가을" } });
        expect(await echoed(client, "가을", "tu1")).toMatchObject(REFUSED);
    });

    it("사람에게 묻는 동안에는 같은 호출이 와도 처리하지 않고, 허락하면 받는다", async () =>
    {
        const turn = await open([echo]);
        const client = await connect(turn);

        await turn.expect("tu1", "mcp__os__test_echo", { word: "가을" }, false);
        await turn.hold("tu1");

        expect(await echoed(client, "가을", "tu1")).toMatchObject(REFUSED);

        await turn.clear("tu1");

        expect(await echoed(client, "가을", "tu1")).toMatchObject({ structuredContent: { word: "가을" } });
    });

    it("거절되거나 끝난 호출은 지워 그 뒤로 받지 않는다", async () =>
    {
        const turn = await open([echo]);
        const client = await connect(turn);

        await turn.expect("tu1", "mcp__os__test_echo", { word: "가을" }, false);
        await turn.settle("tu1");

        expect(await echoed(client, "가을", "tu1")).toMatchObject(REFUSED);
    });

    it("$ref 로 옮겨지는 입력 모양은 목록을 낼 때 막는다. 모델이 모양 없는 도구를 받지 않게 한다", () =>
    {
        expect(() => inputSchemaOf(Schema.Struct({ word: Schema.String.annotate({ identifier: "Word" }) }), "test.ref")).toThrow("test.ref");
    });
});

describe("차례의 열쇠", () =>
{
    it("열쇠가 없거나 서명이 틀리면 401 이다", async () =>
    {
        const turn = await open([echo]);

        expect((await listWith(turn.server.url, undefined)).status).toBe(401);
        expect((await listWith(turn.server.url, `${bearer(turn)}x`)).status).toBe(401);
    });

    it("다른 세션의 창구에 내면 401 이다", async () =>
    {
        const mine = await open([echo], sessions.s1);

        await open([echo], sessions.s2);

        expect((await listWith(systemToolsUrl(sessions.s2), bearer(mine))).status).toBe(401);
        expect((await listWith(mine.server.url, bearer(mine))).status).toBe(200);
    });

    it("차례가 끝나 장부에서 지운 뒤에는 그 열쇠가 듣지 않는다", async () =>
    {
        const turn = await open([echo]);

        await turn.release();

        expect((await listWith(turn.server.url, bearer(turn))).status).toBe(401);
    });

    it("같은 비밀로 서명한 앱의 열쇠는 시스템 도구의 열쇠가 아니다", async () =>
    {
        const turn = await open([echo]);

        expect((await listWith(turn.server.url, `Bearer ${grantToken("app", sessions.s1, config.tenantId, new Date())}`)).status).toBe(401);
    });
});
