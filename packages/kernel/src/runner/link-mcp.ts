import type { McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";

import type { FromRunner } from "./wire";

/**
 * 연결로 잇는 MCP 서버의 실행기 쪽(실행 구조 C-6 앞, 2026-11-08). 서버에서 실행되는 MCP 서버(`os` 시스템 도구)를 SDK 의 프로세스 안 서버(`type: "sdk"`)로
 * 세우고, 클로드 코드가 보낸 JSON-RPC 를 서버로 가는 연결 하나(`mcp` 메시지)에 그대로 담는다. 서버의 답도 같은 메시지로 와서 클로드 코드에 그대로 돌려준다.
 *
 * ⚠ **키가 없다.** 연결 자체가 그 턴이다. 그래서 실행기의 환경 · 명세 · 프로세스 목록 어디에도 `os` 키가 없고, 모델이 셸로 읽을 것도 없다.
 * ⚠ **실행기는 판정하지 않고 말을 읽지도 않는다.** 도구 목록 · 처리기 · 훅으로 알린 호출만 받는 판정은 모두 서버가 한다(`../system-tools/link.ts`).
 * ⚠ SDK 는 넘긴 서버의 `connect(전송)` 만 호출한다(0.3.318 을 읽어 확인). 그래서 `McpServer` 를 물려받아 `connect` 만 바꾼다. 도구는 이쪽에 등록하지 않는다.
 * ⚠ 말은 JSON 으로 옮겼다 다시 읽은 값만 오간다. 연결이 줄마다 JSON 이라 자식 프로세스와 같은 프로세스 어댑터가 같다.
 */
class LinkedServer extends McpServer
{
    public transport: Transport | undefined;

    public constructor(name: string, private readonly forward: (message: unknown) => void)
    {
        super({ name, version: "0.1.0" });
    }

    public override async connect(transport: Transport): Promise<void>
    {
        this.transport = transport;
        transport.onmessage = (message) => this.forward(message);
        await transport.start();
    }
}

/** JSON-RPC 의 말인가. 칸의 모양은 받는 쪽(클로드 코드)이 다시 확인하므로 버전만 본다 */
const isJsonRpc = (value: unknown): value is JSONRPCMessage => typeof value === "object" && value !== null && "jsonrpc" in value && value.jsonrpc === "2.0";

export interface LinkedMcp
{
    /** SDK 의 `mcpServers` 에 더할 서버. 이름마다 하나다 */
    readonly servers: Readonly<Record<string, McpSdkServerConfigWithInstance>>;
    /** 서버가 보낸 MCP 말 하나를 그 서버의 클로드 코드 쪽으로 넘긴다. 모르는 서버 이름이면 버린다 */
    readonly deliver: (server: string, message: unknown) => void;
}

/** 명세가 연결로 잇겠다고 적은 서버 이름마다 프로세스 안 서버를 세운다 */
export const linkedMcp = (names: ReadonlyArray<string>, send: (message: FromRunner) => void): LinkedMcp =>
{
    const linked = new Map(names.map((name) => [name, new LinkedServer(name, (message) => send({ type: "mcp", server: name, message }))]));

    return {
        servers: Object.fromEntries([...linked].map(([name, instance]) => [name, { type: "sdk", name, instance }])),
        deliver: (server, message) =>
        {
            const transport = linked.get(server)?.transport;

            if (transport === undefined || !isJsonRpc(message))
            {
                return;
            }

            void transport.send(message).catch((error: unknown) => console.warn(`[runner] 연결로 잇는 MCP 서버의 답을 클로드 코드에 넘기지 못했어요(${server})`, error));
        },
    };
};
