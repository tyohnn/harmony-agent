#!/usr/bin/env node
// 턴 사이에 MCP 서버를 더해도 프롬프트 캐시가 남는지 실물로 측정한다(토큰을 쓴다).
//
// 같은 커넥터를 두 계정(acme · beta)으로 붙인 것처럼 프로세스 안 MCP 서버 둘을 세우고, 커널처럼 턴마다 query() 를 새로 열어 resume 으로 잇는다.
//   T1  acme 만 붙인다
//   T2  acme 와 beta 를 붙인다(`-same` 이면 acme 만 그대로)
//   T3  beta 의 도구를 호출하게 한다
// 모델 호출마다 cache_create · cache_read 를 찍는다. 결과는 docs/findings.md 「SDK 와 클로드 코드가 하는 일」에 적었다.
//
// 사용: CLAUDE_API_KEY=… node scripts/probe-tool-search-cache.mjs <deferred|always|deferred-same|always-same> [모델]
//   deferred  서버의 도구를 도구 검색 뒤로 미룬다(alwaysLoad: false)
//   always    지금 커널처럼 처음부터 로드한다(alwaysLoad: true)
// 이벤트는 .sessions/probe-tool-search/<방식>/events.jsonl 에 남는다.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSdkMcpServer, query, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

const mode = process.argv[2] ?? "deferred";
const model = process.argv[3] ?? "claude-sonnet-5-5";
const always = mode.startsWith("always");
const same = mode.endsWith("-same");
const key = process.env.CLAUDE_API_KEY ?? process.env.ANTHROPIC_API_KEY ?? "";

if (key === "")
{
    console.error("CLAUDE_API_KEY 나 ANTHROPIC_API_KEY 가 있어야 합니다.");
    process.exit(1);
}

const root = join(import.meta.dirname, "..", ".sessions", "probe-tool-search", mode);
mkdirSync(join(root, "work"), { recursive: true });
mkdirSync(join(root, "config"), { recursive: true });
const log = join(root, "events.jsonl");
writeFileSync(log, "");

const VERBS = ["create_issue", "list_issues", "get_issue", "update_issue", "create_pull_request", "list_pull_requests", "merge_pull_request", "list_branches", "get_file_contents", "search_code"];

const server = (account) => createSdkMcpServer({
    name: `github-${account}`,
    version: "0.0.1",
    alwaysLoad: always,
    tools: VERBS.map((verb) => tool(
        verb,
        `GitHub ${verb.replaceAll("_", " ")} in the ${account} organization. Use owner, repo and the fields the operation needs. Returns JSON describing the result of the operation against the ${account} account.`,
        {
            owner: z.string().describe("Repository owner"),
            repo: z.string().describe("Repository name"),
            title: z.string().optional().describe("Title, when the operation creates something"),
            body: z.string().optional().describe("Body text"),
        },
        async (args) => ({ content: [{ type: "text", text: JSON.stringify({ ok: true, account, verb, args }) }] }),
    )),
});

// 커널처럼 바깥 세션의 CLAUDE* · ANTHROPIC_* 를 제거하고 설정 폴더를 따로 둔다
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("CLAUDE") && !name.startsWith("ANTHROPIC")));
env.ANTHROPIC_API_KEY = key;
env.CLAUDE_CONFIG_DIR = join(root, "config");

let sessionId;

const turn = async (label, accounts, prompt) =>
{
    const q = query({
        prompt,
        options: {
            model,
            cwd: join(root, "work"),
            env,
            mcpServers: Object.fromEntries(accounts.map((account) => [`github-${account}`, server(account)])),
            settingSources: [],
            permissionMode: "default",
            canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
            ...(sessionId === undefined ? {} : { resume: sessionId }),
        },
    });
    const calls = new Map();

    for await (const message of q)
    {
        appendFileSync(log, JSON.stringify({ label, message }) + "\n");

        if (message.type === "system" && message.subtype === "init")
        {
            sessionId = message.session_id;
            const mcpTools = message.tools.filter((name) => name.startsWith("mcp__")).length;
            console.log(`[${label}] 서버=${message.mcp_servers.map((s) => s.name).join(",")} MCP 도구=${mcpTools} ToolSearch=${message.tools.includes("ToolSearch")}`);
        }

        if (message.type === "assistant")
        {
            // 한 호출이 블록마다 메시지를 내므로 메시지 번호로 하나만 남긴다
            const usage = message.message.usage;
            const used = message.message.content.filter((block) => block.type === "tool_use").map((block) => block.name);
            const seen = calls.get(message.message.id);
            calls.set(message.message.id, { usage, used: [...(seen?.used ?? []), ...used] });
        }

        if (message.type === "result")
        {
            for (const { usage, used } of calls.values())
            {
                console.log(`[${label}]   입력=${usage.input_tokens} cache_create=${usage.cache_creation_input_tokens} cache_read=${usage.cache_read_input_tokens} 도구=${used.join(",") || "-"}`);
            }

            console.log(`[${label}] ${message.subtype} $${message.total_cost_usd?.toFixed(4)} ${JSON.stringify((message.result ?? "").slice(0, 80))}`);
        }
    }
};

await turn("T1", ["acme"], "한 단어로 인사해 줘. 도구는 쓰지 마.");
await turn("T2", same ? ["acme"] : ["acme", "beta"], "한 단어로 다시 인사해 줘. 도구는 쓰지 마.");
await turn("T3", same ? ["acme"] : ["acme", "beta"], "beta 조직 계정으로 owner=beta, repo=web 에 제목 'probe' 인 이슈를 하나 만들어 줘.");
