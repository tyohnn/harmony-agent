import { Server } from "@modelcontextprotocol/server";
import { Schema } from "effect";

import { mcpToolName, OS_SERVER, type SystemTool, type ToolInput, type ToolOutcome } from "./registry";
import { takeApproval, takeExpected, type LiveSystemTurn } from "./remote";

/**
 * 시스템 도구의 `os` MCP 서버(실행 구조 C-2). 실행기의 클로드 코드가 연결을 거쳐 붙는 지점이다(`link.ts`, 2026-11-08 에 HTTP 창구와 키를 제거했다).
 *
 * ⚠ **도구의 모양은 Effect Schema 의 JSON Schema 를 그대로 담는다.** MCP 는 JSON Schema 를 받는다. 들어온 값은
 *    `SystemTool.call` 이 Effect Schema 로 다시 확인한 뒤 처리기를 호출한다. 옮기지 못하는 꼴(`$ref` · 객체가 아닌 뿌리)을 만나면
 *    목록을 낼 때 던진다. 조용히 빼면 모델이 규칙을 모른 채 호출하기 때문이다.
 * ⚠ 허락의 DB(DM 에서 더 넓은 범위에 쓰기)는 호출할 때마다 DB 에서 꺼내 `approved` 로 넘긴다.
 * ⚠ 훅으로 알리지 않은 호출은 처리하지 않는다(`remote.ts` 의 `takeExpected`). 연결이 그 차례여도 지킨다. 실행기 안의 무엇이 연결에 말을
 *    끼워 넣어도(로컬 어댑터의 관, 클로드 코드의 관) 클로드 코드가 알린 호출만 실행된다.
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
 * 처리기의 답을 MCP 의 도구 결과로 옮긴다. 성공은 JSON 텍스트와 `structuredContent` 를 함께 담는다. 클로드 코드는 `structuredContent`
 * 가 있으면 그 JSON 을 모델에 넘기고, 녹화의 `tool_use_result` 에도 그것이 남는다(`docs/findings.md`).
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

/** 클로드 코드가 도구 호출마다 `_meta` 에 담는 도구 호출 번호 */
const toolUseIdOf = (meta: unknown): string | undefined =>
{
    const id = isRecord(meta) ? meta["claudecode/toolUseId"] : undefined;

    return typeof id === "string" ? id : undefined;
};

/** 그 턴의 `os` MCP 서버. 연결로 잇는 쪽(`link.ts`)이 전송을 붙인다 */
export const serverFor = (turn: LiveSystemTurn): Server =>
{
    const server = new Server({ name: OS_SERVER, version: "0.1.0" }, { capabilities: { tools: {} } });

    server.setRequestHandler("tools/list", async () => ({ tools: toolList(turn.tools) }));
    server.setRequestHandler("tools/call", async (request) =>
    {
        const tool = turn.tools.find((candidate) => mcpToolName(candidate.name) === request.params.name);

        if (tool === undefined)
        {
            return { content: [{ type: "text" as const, text: `이 세션에서 쓸 수 없는 도구예요(${request.params.name}).` }], isError: true };
        }

        const args = request.params.arguments ?? {};

        if (!(await takeExpected(turn, tool, args, toolUseIdOf(request.params._meta))))
        {
            return { content: [{ type: "text" as const, text: "이 턴이 알린 도구 호출이 아니거나 아직 사람의 허락을 기다려요. 도구는 클로드 코드의 도구 호출로만 호출해요." }], isError: true };
        }

        const approved = await takeApproval(turn, tool, args);

        return callResult(await tool.call(args, approved ? { ...turn.caller, approved: true } : turn.caller, turn.config));
    });

    return server;
};
