import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { Schema } from "effect";
import * as z from "zod/v4";

import type { KernelConfig } from "../config";
import { mcpToolName, OS_SERVER, sdkToolName, type ApprovedCalls, type SystemTool, type ToolCaller, type ToolInput, type ToolOutcome } from "./registry";

/**
 * 시스템 도구를 Agent SDK 에 넘기는 어댑터. 장부의 도구로 커널 프로세스 안의 MCP 서버(`createSdkMcpServer`)를 세운다.
 *
 * ⚠ **zod 는 이 파일 한 곳에서만 쓴다.** SDK 의 `tool()` 이 입력 모양을 zod 로 받기 때문이다. ESLint 의 예외도 이 파일에만 두고,
 *    도메인 패키지와 창과 장부의 도구는 그대로 Effect Schema 만 쓴다
 *    (`docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 2번).
 * ⚠ **zod 의 모양은 손으로 적지 않고 Effect Schema 의 JSON Schema 에서 옮긴다.** 그래서 새 도구는 Effect Schema 만 적으면 되고, 두
 *    모양이 어긋날 자리가 없다. 옮기지 못하는 꼴(`$ref` · 열린 객체 · 모르는 낱말)을 만나면 서버를 세울 때 던진다. 조용히 빼면
 *    모델이 규칙을 모른 채 부르기 때문이다.
 * ⚠ **zod 는 모양을 알리고 먼저 거르는 일만 한다.** SDK 의 zod 검사를 지난 값도 `SystemTool.call` 이 Effect Schema 로 다시 확인한
 *    뒤 처리기를 부른다. JSON Schema 로 옮기지 못한 규칙(`makeFilter`)은 그 자리에서만 지켜진다.
 * ⚠ zod 는 `zod/v4` 로 부른다. SDK 의 타입이 `zod/v4` 와 `zod/v3` 를 부르고, 저장소에 깔린 zod 3.25 가 둘 다 낸다. SDK 는 zod 를
 *    제 안에 묶어 JSON Schema 로 옮기므로 실행할 때 부르는 zod 는 이 파일의 것뿐이다.
 * ⚠ 도구 검색 뒤로 미루지 않는다(`alwaysLoad`). 앱 서버와 같다. 미루면 모델이 첫 차례에 도구를 보지 못하고 검색부터 한다.
 */
type JsonObject = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

/** 옮길 줄 아는 JSON Schema 의 낱말. 여기 없는 낱말을 만나면 옮기지 않고 던진다 */
const KNOWN = new Set(["type", "description", "title", "pattern", "minLength", "maxLength", "minimum", "maximum", "enum", "const", "anyOf", "items", "properties", "required", "additionalProperties"]);

const unsupported = (where: string, schema: unknown): never =>
{
    throw new Error(`시스템 도구의 입력을 zod 로 옮기지 못했다(${where}): ${JSON.stringify(schema)}`);
};

const literal = (value: unknown, where: string): z.ZodType =>
    typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null ? z.literal(value) : unsupported(where, value);

const union = (members: ReadonlyArray<z.ZodType>, where: string): z.ZodType =>
{
    const [first, second, ...rest] = members;

    if (first === undefined)
    {
        return unsupported(where, members);
    }

    return second === undefined ? first : z.union([first, second, ...rest]);
};

const stringOf = (schema: JsonObject): z.ZodType =>
{
    let type = z.string();

    type = typeof schema.minLength === "number" ? type.min(schema.minLength) : type;
    type = typeof schema.maxLength === "number" ? type.max(schema.maxLength) : type;

    return typeof schema.pattern === "string" ? type.regex(new RegExp(schema.pattern)) : type;
};

const numberOf = (schema: JsonObject, integer: boolean): z.ZodType =>
{
    let type = integer ? z.number().int() : z.number();

    type = typeof schema.minimum === "number" ? type.min(schema.minimum) : type;

    return typeof schema.maximum === "number" ? type.max(schema.maximum) : type;
};

/** 객체의 칸. 필수 칸이 아니면 `optional` 이다. 열린 객체(`additionalProperties` 가 모양인 것)는 옮기지 않는다 */
const fieldsOf = (schema: JsonObject, where: string): Record<string, z.ZodType> =>
{
    if (schema.additionalProperties !== undefined && schema.additionalProperties !== false)
    {
        return unsupported(where, schema);
    }

    const properties = isRecord(schema.properties) ? schema.properties : {};
    const required: ReadonlyArray<unknown> = Array.isArray(schema.required) ? schema.required : [];

    return Object.fromEntries(Object.entries(properties).map(([name, field]) => [name, zodOf(field, `${where}.${name}`, !required.includes(name))]));
};

const bareOf = (schema: JsonObject, where: string): z.ZodType =>
{
    if (Array.isArray(schema.anyOf))
    {
        return union(schema.anyOf.map((member: unknown, index) => zodOf(member, `${where}[${index}]`)), where);
    }

    if ("const" in schema)
    {
        return literal(schema.const, where);
    }

    if (Array.isArray(schema.enum))
    {
        return union(schema.enum.map((value: unknown) => literal(value, where)), where);
    }

    switch (schema.type)
    {
        case "string":
            return stringOf(schema);
        case "integer":
            return numberOf(schema, true);
        case "number":
            return numberOf(schema, false);
        case "boolean":
            return z.boolean();
        case "null":
            return z.null();
        case "array":
            return z.array(zodOf(schema.items, `${where}[]`));
        case "object":
            return z.object(fieldsOf(schema, where));
        default:
            return unsupported(where, schema);
    }
};

/**
 * JSON Schema 하나를 zod 로 옮긴다.
 *
 * ⚠ 설명은 `optional` 을 씌운 뒤에 붙인다. 안쪽에 붙이면 SDK 가 옮긴 JSON Schema 에서 선택 칸의 설명이 빠진다(2026-11-05 테스트로 봤다).
 */
const zodOf = (schema: unknown, where: string, optional = false): z.ZodType =>
{
    if (!isRecord(schema) || Object.keys(schema).some((key) => !KNOWN.has(key)))
    {
        return unsupported(where, schema);
    }

    const bare = bareOf(schema, where);
    const type = optional ? bare.optional() : bare;

    return typeof schema.description === "string" ? type.describe(schema.description) : type;
};

/** 도구의 입력을 SDK 의 `tool()` 이 받는 zod 의 칸 모양으로 옮긴다. 이름을 붙여 던지므로 어느 도구가 걸렸는지 보인다 */
export const zodShape = (input: ToolInput, name: string): Record<string, z.ZodType> =>
{
    const document = Schema.toJsonSchemaDocument(input);
    const root = document.schema;

    if (Object.keys(document.definitions).length > 0 || !isRecord(root) || root.type !== "object")
    {
        return unsupported(name, document);
    }

    return fieldsOf(root, name);
};

/**
 * 처리기의 답을 MCP 의 도구 결과로 옮긴다. 성공은 JSON 글과 `structuredContent` 를 함께 싣는다. 클로드 코드는 `structuredContent`
 * 가 있으면 그 JSON 을 모델에 넘기고, 녹취의 `tool_use_result` 에도 그것이 남는다(`docs/findings.md`).
 */
const callResult = (outcome: ToolOutcome): CallToolResult =>
    outcome.ok
        ? { content: [{ type: "text", text: JSON.stringify(outcome.data) }], structuredContent: { ...outcome.data } }
        : { content: [{ type: "text", text: outcome.message }], isError: true };

/**
 * 세션 하나의 `os` 서버. 처리기는 그 세션과 그 세션을 연 배포의 자격으로 불린다.
 *
 * ⚠ 허락의 장부(`approvals`)를 주면 부를 때마다 사람이 그 호출을 허락했는지 꺼내 `approved` 로 싣는다(DM 에서 더 넓은 자리에 쓰기, 2026-11-06).
 */
export const osServer = (tools: ReadonlyArray<SystemTool>, caller: ToolCaller, config: KernelConfig, approvals?: ApprovedCalls): McpSdkServerConfigWithInstance =>
    createSdkMcpServer({
        name: OS_SERVER,
        version: "0.1.0",
        alwaysLoad: true,
        tools: tools.map((systemTool) => tool(
            mcpToolName(systemTool.name),
            systemTool.description,
            zodShape(systemTool.input, systemTool.name),
            async (args) => callResult(await systemTool.call(args, approvals?.take(sdkToolName(systemTool.name), args) === true ? { ...caller, approved: true } : caller, config)),
            { annotations: { readOnlyHint: systemTool.readOnly, destructiveHint: systemTool.destructive } },
        )),
    });
