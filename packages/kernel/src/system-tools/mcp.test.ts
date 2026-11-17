import { Client, type Transport } from "@modelcontextprotocol/client";
import { Schema } from "effect";
import { randomUUID } from "node:crypto";

import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { localConfig } from "../config";
import { SYSTEM_TOOLS } from "./index";
import { inputSchemaOf } from "./mcp";
import { defineTool, mcpToolName, type SystemTool } from "./registry";
import { openSystemTurn, type OpenedSystemTurn } from "./remote";

/**
 * 시스템 도구의 `os` 서버(실행 구조 C-2). 실물 클로드 코드처럼 MCP 클라이언트를 실행기의 연결 지점에 붙여(`link.ts`), 받는 도구 목록과 도구를 호출한 답,
 * 훅으로 알린 호출만 받는 판정을 테스트한다. 연결은 줄마다 JSON 이라 메시지를 JSON 으로 옮겼다 다시 읽어 넘긴다. 모델은 호출하지 않는다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });
const opened: Array<OpenedSystemTurn> = [];
// ⚠ 턴은 DB 의 세션 아래에 선다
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

const open = async (tools: ReadonlyArray<SystemTool>, sessionId: string = sessions.s1): Promise<OpenedSystemTurn> =>
{
    const turn = await openSystemTurn({ caller: { sessionId, instanceId: "i1" }, tools, config });

    if (turn === undefined)
    {
        throw new Error("턴을 열지 못했다");
    }

    opened.push(turn);

    return turn;
};

const json = (message: unknown): unknown => JSON.parse(JSON.stringify(message));

/** 실행기의 연결 지점에 MCP 클라이언트를 붙인다. 클라이언트가 보낸 메시지는 연결의 `mcp` 메시지처럼 서버에 넘기고, 서버의 답은 클라이언트에 돌려준다 */
const connect = async (turn: OpenedSystemTurn): Promise<Client> =>
{
    const client = new Client({ name: "test", version: "0" });
    let toClient: (message: unknown) => void = () => undefined;
    const link = turn.link((message) => toClient(json(message)));
    const transport: Transport = {
        start: async () => undefined,
        send: async (message) => link.deliver(json(message)),
        close: async () =>
        {
            await link.close();
        },
    };

    toClient = (message) => transport.onmessage?.(message as Parameters<NonNullable<Transport["onmessage"]>>[0]);
    await client.connect(transport);

    return client;
};

const echo = defineTool({
    name: "test.echo",
    description: "받은 말을 돌려준다",
    input: Schema.Struct({ word: Schema.String.check(Schema.makeFilter((word: string) => word !== "금지", { description: "「금지」가 아닌 말" })) }),
    access: "deployment",
    readOnly: true,
    run: async (input, by) => (input.word === "실패" ? { ok: false, message: "실패라고 했어요." } : { ok: true, data: { word: input.word, sessionId: by.sessionId, approved: by.approved === true } }),
});

/** 클로드 코드처럼 도구 호출 번호를 `_meta` 에 담아 `test.echo` 를 호출한다 */
const echoed = async (client: Client, word: string, toolUseId: string | undefined) =>
    client.callTool({ name: "test_echo", arguments: { word }, ...(toolUseId === undefined ? {} : { _meta: { "claudecode/toolUseId": toolUseId } }) });

const REFUSED = { isError: true, content: [{ type: "text", text: expect.stringContaining("알린 도구 호출이 아니거나") }] };

describe("os 서버", () =>
{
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

    it("호출한 도구의 답은 JSON 텍스트와 structuredContent 로, 처리기의 실패는 isError 와 한국어 메시지로 돌려준다. 처리기는 그 턴의 세션 자격으로 호출된다", async () =>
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

    it("사람이 허락한 호출이면 DB 에서 그 허락을 꺼내 approved 로 넘기고, 허락 하나는 같은 입력의 호출 하나에만 쓰인다", async () =>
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

    it("훅으로 알리지 않은 호출은 처리하지 않는다. 실행기 안의 무엇이 연결에 말을 끼워 넣어도 권한의 질문을 건너뛰지 못한다", async () =>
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

    it("거절되거나 끝난 호출은 삭제해 그 뒤로 받지 않는다", async () =>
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

describe("실행기의 연결로 잇기", () =>
{
    it("턴의 os 서버에는 키도 주소도 없다. 실행기의 환경에 담을 것이 없어 모델이 셸로 읽을 것도 없다", async () =>
    {
        const turn = await open([echo]);

        expect(Object.keys(turn)).not.toContain("env");
        expect(Object.keys(turn)).not.toContain("server");
        expect(JSON.stringify(turn)).not.toMatch(/Bearer|https?:/);
    });

    it("JSON-RPC 가 아닌 말은 버리고, 그 뒤의 말에는 그대로 답한다", async () =>
    {
        const turn = await open([echo]);
        const answered: Array<unknown> = [];
        const link = turn.link((message) => answered.push(message));

        link.deliver("tools/list");
        link.deliver({ method: "tools/list", id: 1 });
        link.deliver({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "0" } } });

        await expect.poll(() => answered.length).toBe(1);
        expect(answered[0]).toMatchObject({ jsonrpc: "2.0", id: 1, result: { serverInfo: { name: "os" } } });
        await link.close();
    });

    it("DB 에서 삭제한 턴의 호출은 연결이 살아 있어도 처리하지 않는다", async () =>
    {
        const turn = await open([echo]);
        const client = await connect(turn);

        await turn.expect("tu1", "mcp__os__test_echo", { word: "가을" }, false);
        await turn.release();

        expect(await echoed(client, "가을", "tu1")).toMatchObject(REFUSED);
    });
});
