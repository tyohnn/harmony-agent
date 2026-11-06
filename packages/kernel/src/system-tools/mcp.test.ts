import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Schema } from "effect";
import { afterEach, describe, expect, it } from "vitest";

import { localConfig } from "../config";
import { grantToken } from "../grants";
import { SYSTEM_TOOLS } from "./index";
import { answerSystemTools, inputSchemaOf } from "./mcp";
import { defineTool, mcpToolName, type ApprovedCalls, type SystemTool } from "./registry";
import { openSystemTurn, systemToolsUrl, type OpenedSystemTurn } from "./remote";

/**
 * 시스템 도구의 HTTP MCP 창구(실행 구조 C-2). 실물 클로드 코드처럼 MCP 클라이언트를 창구에 붙여, 받는 도구 목록과 도구를 부른 답,
 * 차례의 열쇠가 어디까지 듣는지를 잰다. 창구의 HTTP 는 커널의 함수(`answerSystemTools`)를 바로 부른다. 모델은 부르지 않는다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });
const opened: Array<OpenedSystemTurn> = [];

afterEach(() =>
{
    for (const turn of opened.splice(0))
    {
        turn.release();
    }
});

/** 창구의 라우트를 흉내 낸다. 주소의 세션으로 커널의 창구를 부른다 */
const route = async (input: string | URL | Request, init?: RequestInit): Promise<Response> =>
{
    const request = new Request(input, init);
    const sessionId = decodeURIComponent(/\/api\/sessions\/([^/]+)\/os$/.exec(new URL(request.url).pathname)?.[1] ?? "");

    return answerSystemTools(sessionId, request);
};

const open = (tools: ReadonlyArray<SystemTool>, approvals?: ApprovedCalls, sessionId = "s1"): OpenedSystemTurn =>
{
    const turn = openSystemTurn({ caller: { sessionId, instanceId: "i1" }, tools, config, ...(approvals === undefined ? {} : { approvals }) });

    opened.push(turn);

    return turn;
};

const connect = async (turn: OpenedSystemTurn): Promise<Client> =>
{
    const client = new Client({ name: "test", version: "0" });

    await client.connect(new StreamableHTTPClientTransport(new URL(turn.server.url), { fetch: route, requestInit: { headers: { ...turn.server.headers } } }));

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

describe("os 창구", () =>
{
    it("차례의 서버는 창구의 주소를 가리키는 HTTP 서버이고, 머리에 그 차례의 열쇠를 싣고, 도구 검색 뒤로 미루지 않는다", () =>
    {
        const turn = open([echo]);

        expect(turn.server).toMatchObject({ type: "http", url: systemToolsUrl("s1"), alwaysLoad: true });
        expect(turn.server.headers.authorization).toMatch(/^Bearer \S+\.\S+$/);
    });

    it("도구는 밑줄 이름 · 한국어 설명 · 읽기 표시와 함께 선다", async () =>
    {
        const { tools } = await (await connect(open(SYSTEM_TOOLS))).listTools();

        expect(tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint, tool.annotations?.destructiveHint])).toEqual(SYSTEM_TOOLS.map((tool) => [mcpToolName(tool.name), tool.readOnly, tool.destructive]));
        expect(tools.map((tool) => tool.description)).toEqual(SYSTEM_TOOLS.map((tool) => tool.description));
        expect(tools.every((tool) => tool._meta?.["anthropic/alwaysLoad"] === true)).toBe(true);
    });

    it("도구의 입력 모양은 Effect Schema 의 JSON Schema 그대로다", async () =>
    {
        const { tools } = await (await connect(open(SYSTEM_TOOLS))).listTools();

        for (const tool of SYSTEM_TOOLS)
        {
            expect(tools.find((each) => each.name === mcpToolName(tool.name))?.inputSchema).toEqual(Schema.toJsonSchemaDocument(tool.input).schema);
        }
    });

    it("부른 도구의 답은 JSON 글과 structuredContent 로, 처리기의 실패는 isError 와 한국어 글로 돌려준다. 처리기는 그 차례의 세션 자격으로 불린다", async () =>
    {
        const client = await connect(open([echo]));

        expect(await client.callTool({ name: "test_echo", arguments: { word: "가을" } })).toEqual({
            content: [{ type: "text", text: "{\"word\":\"가을\",\"sessionId\":\"s1\",\"approved\":false}" }],
            structuredContent: { word: "가을", sessionId: "s1", approved: false },
        });
        expect(await client.callTool({ name: "test_echo", arguments: { word: "실패" } })).toEqual({ content: [{ type: "text", text: "실패라고 했어요." }], isError: true });
    });

    it("들어온 입력은 Effect Schema 로 확인해, JSON Schema 로 옮기지 못한 규칙도 지킨다", async () =>
    {
        const outcome = await (await connect(open([echo]))).callTool({ name: "test_echo", arguments: { word: "금지" } });

        expect(outcome).toMatchObject({ isError: true, content: [{ type: "text", text: expect.stringContaining("입력이 맞지 않아요") }] });
    });

    it("허락의 장부를 주면 부를 때마다 사람이 허락한 호출인지 꺼내 approved 로 싣는다", async () =>
    {
        const taken: Array<string> = [];
        const client = await connect(open([echo], { take: (name) => taken.push(name) === 1 }));

        expect(await client.callTool({ name: "test_echo", arguments: { word: "첫째" } })).toMatchObject({ structuredContent: { approved: true } });
        expect(await client.callTool({ name: "test_echo", arguments: { word: "둘째" } })).toMatchObject({ structuredContent: { approved: false } });
        expect(taken).toEqual(["mcp__os__test_echo", "mcp__os__test_echo"]);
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
        const turn = open([echo]);

        expect((await listWith(turn.server.url, undefined)).status).toBe(401);
        expect((await listWith(turn.server.url, `${turn.server.headers.authorization ?? ""}x`)).status).toBe(401);
    });

    it("다른 세션의 창구에 내면 401 이다", async () =>
    {
        const mine = open([echo], undefined, "s1");

        open([echo], undefined, "s2");

        expect((await listWith(systemToolsUrl("s2"), mine.server.headers.authorization)).status).toBe(401);
        expect((await listWith(mine.server.url, mine.server.headers.authorization)).status).toBe(200);
    });

    it("차례가 끝나 장부에서 지운 뒤에는 그 열쇠가 듣지 않는다", async () =>
    {
        const turn = open([echo]);

        turn.release();

        expect((await listWith(turn.server.url, turn.server.headers.authorization)).status).toBe(401);
    });

    it("같은 비밀로 서명한 앱의 열쇠는 시스템 도구의 열쇠가 아니다", async () =>
    {
        const turn = open([echo]);

        expect((await listWith(turn.server.url, `Bearer ${grantToken("app", "s1", config.tenantId, new Date())}`)).status).toBe(401);
    });
});
