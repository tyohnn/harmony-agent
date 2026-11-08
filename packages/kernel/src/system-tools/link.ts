import { parseJSONRPCMessage, type JSONRPCMessage, type Transport } from "@modelcontextprotocol/server";

import { serverFor } from "./mcp";
import type { LiveSystemTurn } from "./remote";

/**
 * 시스템 도구의 `os` 서버를 실행기의 연결에 잇는다(2026-11-08, 셸에서 `os` 열쇠 걷기). 클로드 코드의 MCP 말은 실행기가 연결의 `mcp` 말로 옮겨 오고
 * (`../runner/link-mcp.ts`), 서버는 그 말을 이 차례의 MCP 서버(`mcp.ts` 의 `serverFor`)에 넣고 답을 같은 연결로 돌려보낸다.
 *
 * ⚠ **열쇠가 없다.** 연결은 서버가 그 차례를 위해 연 것이라 연결이 곧 차례다. 실행기의 환경 · 명세 · MCP 머리에 `os` 열쇠가 없으니 모델이 셸로
 *    읽어 창구를 직접 부를 길이 없다. HTTP 창구(`/api/sessions/[id]/os`)도 걷었다.
 * ⚠ **판정은 그대로다.** 훅으로 알린 호출만 처리하고(`takeExpected`) 사람에게 묻는 동안은 붙든다. 실행기 안의 것이 연결에 말을 끼워 넣는 길(같은
 *    사용자의 관)이 남아서다. 샌드박스(C-6)에서는 그 관마저 셸이 닿지 않는 자리에 둔다(결정 노트).
 * ⚠ 받은 말은 JSON-RPC 로 다시 읽어 모양이 틀리면 버린다. 연결이 열리기 전에 온 말은 열린 뒤에 차례대로 넣는다.
 */
export interface SystemLink
{
    /** 실행기가 옮겨 온 클로드 코드의 MCP 말 하나 */
    readonly deliver: (message: unknown) => void;
    readonly close: () => Promise<void>;
}

const parsed = (message: unknown): JSONRPCMessage | undefined =>
{
    try
    {
        return parseJSONRPCMessage(message);
    }
    catch
    {
        return undefined;
    }
};

export const linkSystemTurn = (turn: LiveSystemTurn, send: (message: unknown) => void): SystemLink =>
{
    let closed = false;
    const transport: Transport = {
        start: async () => undefined,
        send: async (message) =>
        {
            if (!closed)
            {
                send(JSON.parse(JSON.stringify(message)));
            }
        },
        close: async () =>
        {
            closed = true;
            transport.onclose?.();
        },
    };
    const server = serverFor(turn);
    const connected = server.connect(transport);

    return {
        deliver: (message) =>
        {
            const decoded = parsed(message);

            if (decoded !== undefined)
            {
                void connected.then(() => transport.onmessage?.(decoded));
            }
        },
        close: async () =>
        {
            // ⚠ 잇지 못한 서버도 닫는다. 잇지 못한 까닭은 아래 `close` 가 다시 던지지 않으므로 여기서 남긴다
            await connected.catch((error: unknown) => console.warn("[kernel] os 서버를 연결에 잇지 못했어요", error));
            await server.close();
        },
    };
};
