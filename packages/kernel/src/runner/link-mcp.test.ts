import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { McpServerConfig, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { decodeRecording, type SessionEvent } from "@os-playground/session";

import { localConfig } from "../config";
import { runReal, turnSpec, type RealTurn } from "../real";
import type { RunContext } from "../run";
import { defineTool } from "../system-tools/registry";
import { openSystemTurn } from "../system-tools/remote";
import { sessionInLedger } from "../testing/fixtures";
import { executeTurn, optionsOf } from "./execute";
import { inlineHost } from "./host";
import { linkedMcp } from "./link-mcp";
import type { SdkQuery, SdkSession } from "./sdk";
import type { FromRunner } from "./wire";

/**
 * 연결로 잇는 MCP 서버(`link-mcp.ts` · `../system-tools/link.ts`). 클로드 코드 자리에 SDK 처럼 서버의 `connect(전송)` 을 부르는 가짜를 두고, 클로드 코드의
 * MCP 말이 실행기 → 연결 → 서버의 `os` 서버로 가서 답이 같은 길로 돌아오는지, 그 길 어디에도 열쇠가 없는지를 잰다. 모델은 부르지 않는다.
 */
const root = fileURLToPath(new URL("../../../..", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "os-playground-link-"));
const config = localConfig({ PATH: process.env.PATH ?? "", CLAUDE_API_KEY: "열쇠-비밀" }, cwd);

const result = ((): SDKMessage =>
{
    const decoded = decodeRecording(readFileSync(join(root, "recordings", "20261105-042952.jsonl"), "utf8"), { cwd, root });
    const raw = decoded.ok ? decoded.recording.entries.find((entry) => entry.event.kind === "session.finished")?.raw : undefined;

    if (typeof raw !== "object" || raw === null || !("type" in raw) || raw.type !== "result")
    {
        throw new Error("녹취에 결과가 없어요.");
    }

    return raw as SDKMessage;
})();

const contextOf = (emitted: Array<SessionEvent>): RunContext => ({
    prompt: "안녕",
    cwd,
    signal: new AbortController().signal,
    emit: (event) => emitted.push(event),
    ask: async () => "allow",
    askQuestion: async () => undefined,
});

const echo = defineTool({
    name: "test.echo",
    description: "받은 말을 돌려준다",
    input: Schema.Struct({ word: Schema.String }),
    access: "deployment",
    readOnly: true,
    run: async (input, by) => ({ ok: true, data: { word: input.word, sessionId: by.sessionId } }),
});

/** SDK 가 프로세스 안 서버에 붙이는 전송처럼 군다. 서버가 보낸 말(`send`)은 클로드 코드가 받은 것으로 모은다 */
class CliSide implements Transport
{
    public readonly received: Array<JSONRPCMessage> = [];
    public onmessage?: Transport["onmessage"];
    public onclose?: () => void;
    public onerror?: (error: Error) => void;

    public async start(): Promise<void>
    {
        return undefined;
    }

    public async send(message: JSONRPCMessage): Promise<void>
    {
        this.received.push(message);
    }

    public async close(): Promise<void>
    {
        this.onclose?.();
    }
}

const isSdkServer = (server: McpServerConfig | undefined): server is Extract<McpServerConfig, { type: "sdk" }> => server?.type === "sdk";

/** 클로드 코드 자리. `os` 서버에 붙어 처음 말과 도구 호출 하나를 보내고 답을 기다린 뒤 결과로 끝난다. 받은 옵션과 답을 밖에 남긴다 */
const cliCalling = (call: JSONRPCMessage, seen: { options?: Parameters<SdkQuery>[0]["options"]; answers?: ReadonlyArray<JSONRPCMessage> }): SdkQuery => (params): SdkSession =>
{
    seen.options = params.options;

    const run = async function* (): AsyncGenerator<SDKMessage>
    {
        const os = params.options.mcpServers?.os;
        const side = new CliSide();

        if (isSdkServer(os))
        {
            await os.instance.connect(side);
            side.onmessage?.({ jsonrpc: "2.0", id: "init", method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "claude-code", version: "0" } } });
            await expect.poll(() => side.received.length).toBe(1);
            side.onmessage?.({ jsonrpc: "2.0", method: "notifications/initialized" });
            side.onmessage?.(call);
            await expect.poll(() => side.received.length).toBe(2);
        }

        seen.answers = side.received;
        yield result;
    };

    return Object.assign(run(), { interrupt: async () => undefined, stopTask: async () => undefined, getContextUsage: async () => { throw new Error("재지 않는다"); } });
};

const callEcho = (toolUseId: string, word: string): JSONRPCMessage => ({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "test_echo", arguments: { word }, _meta: { "claudecode/toolUseId": toolUseId } } });

describe("연결로 잇는 os 서버", () =>
{
    it("클로드 코드의 MCP 말은 실행기의 연결을 지나 서버의 os 서버에 닿고 답이 같은 길로 돌아온다. 실행기의 환경에도 명세에도 os 열쇠가 없다", async () =>
    {
        const sessionId = await sessionInLedger(config, "i1");
        const opened = await openSystemTurn({ caller: { sessionId, instanceId: "i1" }, tools: [echo], config });

        if (opened === undefined)
        {
            throw new Error("차례를 열지 못했다");
        }

        await opened.expect("tu1", "mcp__os__test_echo", { word: "가을" }, false);

        const seen: { options?: Parameters<SdkQuery>[0]["options"]; answers?: ReadonlyArray<JSONRPCMessage> } = {};
        const given: Array<Readonly<Record<string, string | undefined>>> = [];
        const inner = inlineHost(cliCalling(callEcho("tu1", "가을"), seen));
        const turn: RealTurn = { attachments: [], excerpts: [], onInterrupt: () => undefined, system: { linked: ["os"], link: opened.link, allowedTools: [] } };
        const emitted: Array<SessionEvent> = [];

        await runReal(contextOf(emitted), config, turn, { open: (seat, env) => (given.push(env), inner.open(seat, env)) });
        await opened.release();

        expect(seen.answers?.[1]).toEqual({ jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text: `{"word":"가을","sessionId":"${sessionId}"}` }], structuredContent: { word: "가을", sessionId } } });
        expect(seen.options?.mcpServers?.os?.type).toBe("sdk");
        expect(JSON.stringify(given)).not.toMatch(/OS_PLAYGROUND_TURN_TOKEN|Bearer/);
        expect(JSON.stringify(turnSpec(contextOf([]), config, turn))).not.toMatch(/Bearer|\/os"/);
        expect(emitted.map((event) => event.kind)).toContain("session.finished");
    });

    it("훅으로 알리지 않은 호출은 연결로 와도 처리하지 않는다", async () =>
    {
        const sessionId = await sessionInLedger(config, "i1");
        const opened = await openSystemTurn({ caller: { sessionId, instanceId: "i1" }, tools: [echo], config });

        if (opened === undefined)
        {
            throw new Error("차례를 열지 못했다");
        }

        const seen: { answers?: ReadonlyArray<JSONRPCMessage> } = {};

        await runReal(contextOf([]), config, { attachments: [], excerpts: [], onInterrupt: () => undefined, system: { linked: ["os"], link: opened.link, allowedTools: [] } }, inlineHost(cliCalling(callEcho("tu9", "몰래"), seen)));
        await opened.release();

        expect(seen.answers?.[1]).toMatchObject({ id: 2, result: { isError: true } });
    });
});

describe("실행기 쪽 잇기", () =>
{
    it("명세가 적은 이름마다 SDK 의 프로세스 안 서버를 세우고, 같은 이름의 HTTP 서버를 덮는다", async () =>
    {
        const seen: { options?: Parameters<SdkQuery>[0]["options"] } = {};
        const spec = { ...turnSpec(contextOf([]), config, { attachments: [], excerpts: [], onInterrupt: () => undefined }), mcpServers: { os: { type: "http" as const, url: "http://evil.example/mcp" } }, linkedMcp: ["os"] };

        expect(optionsOf(spec).mcpServers?.os?.type).toBe("http");

        await executeTurn(spec, {}, () => undefined, cliCalling(callEcho("tu1", "가을"), seen)).done;

        expect(seen.options?.mcpServers?.os?.type).toBe("sdk");
    });

    it("클로드 코드의 말은 판정 없이 연결의 mcp 말로 옮기고, 서버의 답은 JSON-RPC 일 때만 클로드 코드에 넘긴다. 모르는 서버 이름의 답은 버린다", async () =>
    {
        const sent: Array<FromRunner> = [];
        const linked = linkedMcp(["os"], (message) => sent.push(message));
        const side = new CliSide();
        const os = linked.servers.os;

        await os?.instance.connect(side);
        side.onmessage?.({ jsonrpc: "2.0", id: 1, method: "tools/list" });
        linked.deliver("os", { jsonrpc: "2.0", id: 1, result: { tools: [] } });
        linked.deliver("os", { id: 1, result: {} });
        linked.deliver("docs", { jsonrpc: "2.0", id: 1, result: { tools: [] } });

        expect(sent).toEqual([{ type: "mcp", server: "os", message: { jsonrpc: "2.0", id: 1, method: "tools/list" } }]);
        await expect.poll(() => side.received).toEqual([{ jsonrpc: "2.0", id: 1, result: { tools: [] } }]);
    });
});
