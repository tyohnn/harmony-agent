import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { localConfig } from "../config";
import { SYSTEM_TOOLS } from "./index";
import { defineTool, mcpToolName, type SystemTool, type ToolCaller } from "./registry";
import { osServer } from "./sdk";

/**
 * 시스템 도구를 SDK 에 넘기는 어댑터. `createSdkMcpServer` 가 만든 서버에 MCP 클라이언트를 프로세스 안에서 붙여, 클로드 코드가
 * 받는 도구 목록과 도구를 부른 답을 그대로 잰다. 모델은 부르지 않는다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });
const caller: ToolCaller = { sessionId: "s1", instanceId: "i1" };

const connect = async (tools: ReadonlyArray<SystemTool>): Promise<Client> =>
{
    const server = osServer(tools, caller, config);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });

    await server.instance.connect(serverSide);
    await client.connect(clientSide);

    return client;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 칸마다 모델이 읽는 꼴(타입 · 무늬 · 하한 · 설명 · 고를 값)만 남긴다. zod 가 더하는 정수의 상한 같은 것은 견주지 않는다 */
const shapeOf = (schema: unknown): Record<string, unknown> =>
{
    const properties = isRecord(schema) && isRecord(schema.properties) ? schema.properties : {};
    const required = isRecord(schema) && Array.isArray(schema.required) ? [...schema.required].sort() : [];
    const pick = (field: unknown): Record<string, unknown> => Object.fromEntries(Object.entries(isRecord(field) ? field : {}).filter(([key]) => ["type", "pattern", "minimum", "minLength", "description", "enum"].includes(key)));

    return { required, properties: Object.fromEntries(Object.entries(properties).map(([name, field]) => [name, pick(field)])) };
};

const echo = defineTool({
    name: "test.echo",
    description: "받은 말을 돌려준다",
    input: Schema.Struct({ word: Schema.String.check(Schema.makeFilter((word: string) => word !== "금지", { description: "「금지」가 아닌 말" })) }),
    access: "deployment",
    readOnly: true,
    run: async (input, by) => (input.word === "실패" ? { ok: false, message: "실패라고 했어요." } : { ok: true, data: { word: input.word, sessionId: by.sessionId } }),
});

describe("os 서버", () =>
{
    it("SDK 의 프로세스 안 MCP 서버(type sdk)이고 이름은 os 다", () =>
    {
        const server = osServer(SYSTEM_TOOLS, caller, config);

        expect([server.type, server.name]).toEqual(["sdk", "os"]);
    });

    it("도구는 밑줄 이름 · 한국어 설명 · 읽기 표시와 함께 서고, 도구 검색 뒤로 미루지 않는다", async () =>
    {
        const { tools } = await (await connect(SYSTEM_TOOLS)).listTools();

        expect(tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint, tool.annotations?.destructiveHint])).toEqual([
            ["drive_list", true, false],
            ["drive_read", true, false],
            ["drive_write", false, false],
            ["drive_history", true, false],
            ["channel_read", true, false],
            ["channel_search", true, false],
            ["thread_open", false, false],
            ["summary_update", false, false],
            ["inbox_report", false, false],
            ["thread_send", false, false],
            ["coordinator_send", false, false],
            ["thread_done", false, false],
            ["memory_view", true, false],
            ["memory_create", false, false],
            ["memory_str_replace", false, false],
            ["memory_insert", false, false],
            ["memory_delete", false, false],
            ["memory_rename", false, false],
        ]);
        expect(tools.map((tool) => tool.description)).toEqual(SYSTEM_TOOLS.map((tool) => tool.description));
        expect(tools.every((tool) => tool._meta?.["anthropic/alwaysLoad"] === true)).toBe(true);
    });

    it("도구의 입력 모양은 Effect Schema 에서 옮긴 것이라 칸 · 꼴 · 설명 · 필수 칸이 같다", async () =>
    {
        const { tools } = await (await connect(SYSTEM_TOOLS)).listTools();

        for (const tool of SYSTEM_TOOLS)
        {
            const listed = tools.find((each) => each.name === mcpToolName(tool.name));

            expect(shapeOf(listed?.inputSchema)).toEqual(shapeOf(Schema.toJsonSchemaDocument(tool.input).schema));
        }
    });

    it("부른 도구의 답은 JSON 글과 structuredContent 로, 처리기의 실패는 isError 와 한국어 글로 돌려준다. 처리기는 세션의 자격으로 불린다", async () =>
    {
        const client = await connect([echo]);

        expect(await client.callTool({ name: "test_echo", arguments: { word: "가을" } })).toEqual({
            content: [{ type: "text", text: "{\"word\":\"가을\",\"sessionId\":\"s1\"}" }],
            structuredContent: { word: "가을", sessionId: "s1" },
        });
        expect(await client.callTool({ name: "test_echo", arguments: { word: "실패" } })).toEqual({ content: [{ type: "text", text: "실패라고 했어요." }], isError: true });
    });

    it("SDK 의 zod 검사를 지난 입력도 Effect Schema 로 다시 확인해, JSON Schema 로 옮기지 못한 규칙도 지킨다", async () =>
    {
        const outcome = await (await connect([echo])).callTool({ name: "test_echo", arguments: { word: "금지" } });

        expect(outcome).toMatchObject({ isError: true, content: [{ type: "text", text: expect.stringContaining("입력이 맞지 않아요") }] });
    });

    it("zod 로 옮기지 못하는 입력 모양은 서버를 세울 때 막는다. 모델이 모양 없는 도구를 받지 않게 한다", () =>
    {
        const loose = defineTool({ ...echo, name: "test.loose", input: Schema.Struct({ tags: Schema.Record(Schema.String, Schema.Number) }), run: async () => ({ ok: true, data: {} }) });

        expect(() => osServer([loose], caller, config)).toThrow("test.loose");
    });
});
