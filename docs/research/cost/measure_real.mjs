#!/usr/bin/env node
/**
 * 실물 원가 측정(2026-11-06): 긴 계약서를 폴더에 두고 Agent SDK 로 차례 하나(+ 이어 간 차례 하나)를 실물로 돌려
 * result 의 usage · modelUsage 에서 토큰과 비용을 모은다. 커널의 실물 길과 같은 SDK 를 쓴다.
 * 도구는 Read · Write 만 열고 폴더 밖은 건드리지 못한다.
 *
 * 사용: CLAUDE_API_KEY=… node measure_real.mjs <모델> <폴더> > 결과.json   (SDK 가 깔린 워크스페이스 안에서)
 */
import { query } from "@anthropic-ai/claude-agent-sdk";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [model, dir] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });

// 서로 다른 조항 120개(조마다 항 5개)를 결정적으로 만든다. 반복이 아니라서 캐시 · 압축 효과가 부풀지 않는다
const topics = ["대금 지급", "검수", "지식재산권", "비밀유지", "손해배상", "해지", "하자담보", "재위탁", "개인정보", "분쟁 해결", "책임 제한", "준거법"];
const rng = (s) => () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
const r = rng(42);
let text = "# 소프트웨어 개발 및 유지보수 용역 계약서\n\n";
for (let i = 1; i <= 120; i++)
{
    const t = topics[i % topics.length];
    text += `## 제${i}조 (${t} ${i})\n`;
    for (let j = 1; j <= 5; j++)
    {
        const days = Math.floor(r() * 90) + 1, pct = (r() * 30).toFixed(1), won = (Math.floor(r() * 9000) + 1000) * 10000;
        text += `${j}. 갑과 을은 ${t}에 관하여 계약 체결일로부터 ${days}일 이내에 서면으로 통지하여야 하며, 이를 어긴 당사자는 미이행 금액 ${won.toLocaleString("ko-KR")}원의 ${pct}%에 해당하는 지체상금을 상대방에게 지급한다. 다만 천재지변, 전쟁, 법령의 개폐 등 당사자가 통제할 수 없는 사유로 인한 경우에는 제${(i * 7 + j) % 120 + 1}조 제${(j % 5) + 1}항에 따라 ${Math.floor(r() * 30) + 1}일의 범위에서 면책된다.\n`;
    }
    text += "\n";
}
writeFileSync(join(dir, "계약서.md"), text);

const prompts = [
    "계약서.md 를 처음부터 끝까지 읽고, 을에게 불리한 조항 상위 10개를 뽑아 이유와 수정안을 적은 검토의견서를 의견서.md 로 저장해 줘.",
    "의견서.md 의 1번 항목만 고객에게 보낼 메일 초안으로 줄여 메일.md 로 저장해 줘.",
];

const rows = [];
let sessionId;
for (const prompt of prompts)
{
    const t0 = Date.now();
    let result;
    const calls_usage = [];
    for await (const m of query({ prompt, options: { model, cwd: dir, permissionMode: "acceptEdits", tools: ["Read", "Write"], allowedTools: ["Read", "Write"], maxBudgetUsd: 6, ...(sessionId ? { resume: sessionId } : {}), env: { ...process.env, ANTHROPIC_API_KEY: process.env.CLAUDE_API_KEY ?? process.env.ANTHROPIC_API_KEY } } }))
    {
        if (m.type === "system" && m.subtype === "init") { sessionId = m.session_id; }
        if (m.type === "assistant" && m.message?.usage && !m.parent_tool_use_id)
        {
            const u = m.message.usage;
            calls_usage.push({ in: u.input_tokens, cr: u.cache_read_input_tokens, cw: u.cache_creation_input_tokens, out: u.output_tokens });
        }
        if (m.type === "result") { result = m; }
    }
    rows.push({ prompt, wall_s: (Date.now() - t0) / 1000, calls: calls_usage.length, calls_usage, cost: result?.total_cost_usd, turns: result?.num_turns, api_ms: result?.duration_api_ms, usage: result?.usage, modelUsage: result?.modelUsage, subtype: result?.subtype });
}
console.log(JSON.stringify({ model, contract_chars: text.length, rows }, null, 1));
