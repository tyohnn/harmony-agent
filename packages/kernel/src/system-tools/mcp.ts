import { randomUUID } from "node:crypto";

import { createMcpHandler, Server } from "@modelcontextprotocol/server";
import { Schema } from "effect";

import { kernelEnv, type KernelEnv } from "../config";
import { SYSTEM_TOOLS } from "./index";
import { mcpToolName, OS_SERVER, type SystemTool, type ToolInput, type ToolOutcome } from "./registry";
import { systemTurnOf, takeApproval, takeExpected, type LiveSystemTurn } from "./remote";

/**
 * 시스템 도구의 HTTP MCP 창구(실행 구조 C-2). 실행기의 클로드 코드가 `os` 서버로 붙는 자리다. 창의 라우트가 요청을 그대로 넘긴다.
 *
 * ⚠ **열쇠를 먼저 본다.** 머리의 열쇠가 그 세션의 도는 차례를 가리키지 않으면 MCP 를 열지 않고 401 이다(`remote.ts`).
 * ⚠ **도구의 모양은 Effect Schema 의 JSON Schema 를 그대로 싣는다.** MCP 는 JSON Schema 를 받는다. 들어온 값은
 *    `SystemTool.call` 이 Effect Schema 로 다시 확인한 뒤 처리기를 부른다. 옮기지 못하는 꼴(`$ref` · 객체가 아닌 뿌리)을 만나면
 *    목록을 낼 때 던진다. 조용히 빼면 모델이 규칙을 모른 채 부르기 때문이다.
 * ⚠ 두 시대를 함께 받는다(SDK 2.x 의 `createMcpHandler`: 2026-07-28 과 옛 판). 클로드 코드가 어느 판으로 묻든 같은 도구가 선다.
 * ⚠ 허락의 장부(DM 에서 더 넓은 자리에 쓰기)는 부를 때마다 장부에서 꺼내 `approved` 로 싣는다.
 * ⚠ 차례는 요청마다 장부에서 다시 읽는다(`remote.ts` 의 `systemTurnOf`). 어느 인스턴스가 요청을 받아도 같다.
 * ⚠ 훅으로 알리지 않은 호출은 처리하지 않는다(`remote.ts` 의 `takeExpected`).
 */
type JsonObject = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

/** 도구의 입력을 MCP 의 `inputSchema` 로 옮긴다. 이름을 붙여 던지므로 어느 도구가 걸렸는지 보인다 */
export const inputSchemaOf = (input: ToolInput, name: string): JsonObject & { readonly type: "object" } =>
{
    const document = Schema.toJsonSchemaDocument(input);
    const root = document.schema;

    if (Object.keys(document.definitions).length > 0 || !isRecord(root) || root.type !== "object")
    {
        throw new Error(`시스템 도구의 입력을 JSON Schema 로 옮기지 못했다(${name}): ${JSON.stringify(document)}`);
    }

    return { ...root, type: "object" };
};

/**
 * 처리기의 답을 MCP 의 도구 결과로 옮긴다. 성공은 JSON 글과 `structuredContent` 를 함께 싣는다. 클로드 코드는 `structuredContent`
 * 가 있으면 그 JSON 을 모델에 넘기고, 녹취의 `tool_use_result` 에도 그것이 남는다(`docs/findings.md`).
 */
export const callResult = (outcome: ToolOutcome) =>
    outcome.ok
        ? { content: [{ type: "text" as const, text: JSON.stringify(outcome.data) }], structuredContent: { ...outcome.data } }
        : { content: [{ type: "text" as const, text: outcome.message }], isError: true };

export const toolList = (tools: ReadonlyArray<SystemTool>) =>
    tools.map((tool) => ({
        name: mcpToolName(tool.name),
        description: tool.description,
        inputSchema: inputSchemaOf(tool.input, tool.name),
        annotations: { readOnlyHint: tool.readOnly, destructiveHint: tool.destructive },
        // 도구 검색 뒤로 미루지 않는다. 서버 설정의 `alwaysLoad` 와 같은 뜻을 도구마다 적는다
        _meta: { "anthropic/alwaysLoad": true },
    }));

/** 클로드 코드가 도구 호출마다 `_meta` 에 싣는 도구 호출 번호 */
const toolUseIdOf = (meta: unknown): string | undefined =>
{
    const id = isRecord(meta) ? meta["claudecode/toolUseId"] : undefined;

    return typeof id === "string" ? id : undefined;
};

const serverFor = (turn: LiveSystemTurn): Server =>
{
    const server = new Server({ name: OS_SERVER, version: "0.1.0" }, { capabilities: { tools: {} } });

    server.setRequestHandler("tools/list", async () => ({ tools: toolList(turn.tools) }));
    server.setRequestHandler("tools/call", async (request) =>
    {
        const tool = turn.tools.find((candidate) => mcpToolName(candidate.name) === request.params.name);

        if (tool === undefined)
        {
            return { content: [{ type: "text" as const, text: `이 대화에서 쓸 수 없는 도구예요(${request.params.name}).` }], isError: true };
        }

        const args = request.params.arguments ?? {};

        if (!(await takeExpected(turn, tool, args, toolUseIdOf(request.params._meta))))
        {
            return { content: [{ type: "text" as const, text: "이 차례가 알린 도구 호출이 아니거나 아직 사람의 허락을 기다려요. 도구는 클로드 코드의 도구 호출로만 불러요." }], isError: true };
        }

        const approved = await takeApproval(turn, tool, args);

        return callResult(await tool.call(args, approved ? { ...turn.caller, approved: true } : turn.caller, turn.config));
    });

    return server;
};

/**
 * 요청마다 그 차례의 서버를 세운다. 창구가 열쇠로 찾은 차례를 요청 번호(`authInfo.extra.request`)에 걸어 두고, 요청이 끝나면 걷는다.
 */
const holder = globalThis as typeof globalThis & { osPlaygroundSystemMcp?: ReturnType<typeof createMcpHandler>; osPlaygroundSystemRequests?: Map<string, LiveSystemTurn> };

const requests = (): Map<string, LiveSystemTurn> =>
{
    holder.osPlaygroundSystemRequests ??= new Map();

    return holder.osPlaygroundSystemRequests;
};

const handler = (): ReturnType<typeof createMcpHandler> =>
{
    holder.osPlaygroundSystemMcp ??= createMcpHandler((context) =>
    {
        const request = context.authInfo?.extra?.request;
        const turn = typeof request === "string" ? requests().get(request) : undefined;

        if (turn === undefined)
        {
            throw new Error("열쇠를 확인하지 않은 요청이에요.");
        }

        return serverFor(turn);
    });

    return holder.osPlaygroundSystemMcp;
};

const UNAUTHORIZED = { error: "이 대화의 시스템 도구 열쇠가 아니에요. 차례가 끝났거나 다른 대화의 열쇠예요." };

/** 창구가 쓰는 장부와 도구. 창의 라우트는 넘기지 않고, 테스트가 제 장부와 도구를 넘긴다 */
export interface SystemToolsDesk
{
    readonly env?: KernelEnv;
    readonly tools?: ReadonlyArray<SystemTool>;
    readonly now?: Date;
}

/** 창구 하나. 열쇠가 그 세션의 도는 차례를 가리키면 MCP 로 답하고, 아니면 401 이다 */
export const answerSystemTools = async (sessionId: string, request: Request, desk: SystemToolsDesk = {}): Promise<Response> =>
{
    const turn = await systemTurnOf(sessionId, request.headers.get("authorization"), desk.tools ?? SYSTEM_TOOLS, desk.env ?? kernelEnv(), desk.now ?? new Date());

    if (turn === undefined)
    {
        return Response.json(UNAUTHORIZED, { status: 401 });
    }

    const key = randomUUID();

    requests().set(key, turn);

    try
    {
        return await handler().fetch(request, { authInfo: { token: "", clientId: OS_SERVER, scopes: [], extra: { request: key } } });
    }
    finally
    {
        requests().delete(key);
    }
};
