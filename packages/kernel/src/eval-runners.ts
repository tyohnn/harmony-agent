import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { query } from "@anthropic-ai/claude-agent-sdk";
import { appToolOf, type AppVersion, type EvalCase, type EvalOutcome, type EvalRunner } from "@os-playground/apps";

import { versionManifest } from "./app-bundles";
import type { KernelConfig } from "./config";
import { withAppClient } from "./mcp-client";

/**
 * 평가의 실행기(7d-4). 케이스 하나를 버전 하나에 돌려 그 앱의 도구를 무엇을 호출했고 무엇이 실패했는지와 답을 낸다. 판정은 도메인의 `gradeCase` 가 한다.
 *
 * - `real`: Agent SDK 로 모델을 호출한다. 그 버전의 MCP 서버 하나만 붙이고 그 서버의 도구만 허용한다. 실물 모드(`KERNEL_MODE=real`)에서만 선택한다.
 * - `scripted`: 모델 없이 케이스가 기대한 도구를 빈 입력으로 직접 호출한다. 앱 서버가 닿고 그 도구가 답하는지만 확인한다. `KERNEL_EVAL_RUNNER=scripted`
 *   일 때만 선택하고, e2e 가 쓴다. 화면은 이 실행기의 결과를 「시험 실행기」로 적는다.
 *
 * ⚠ 테스트는 실물 모델을 호출하지 않는다. 커널 테스트는 가짜 실행기를 넘긴다.
 * ⚠ 지켜지는 앱(OAuth)은 개발자 조직의 금고에 토큰이 있을 때만 그 토큰으로 호출한다. 없으면 도구가 실패로 적힌다.
 */
export interface CaseRunner
{
    readonly kind: EvalRunner;
    readonly run: (evalCase: EvalCase, version: AppVersion) => Promise<EvalOutcome>;
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : "알 수 없는 오류");

/** 모델 없이 기대한 도구를 빈 입력으로 호출한다 */
export const scriptedRunner = (config: KernelConfig): CaseRunner => ({
    kind: "scripted",
    run: async (evalCase, version) =>
    {
        if (evalCase.kind === "negative" || evalCase.expectTools.length === 0)
        {
            return { toolsCalled: [], failedTools: [], answer: "시험 실행기는 모델을 호출하지 않아 기대한 도구만 호출해요." };
        }

        try
        {
            return await withAppClient(versionManifest(version), config, async ({ client }) =>
            {
                const failed: Array<string> = [];
                const answers: Array<string> = [];

                for (const tool of evalCase.expectTools)
                {
                    const result = await client.callTool({ name: tool, arguments: {} }).catch((error: unknown) => ({ isError: true, content: [{ type: "text", text: reason(error) }] }));
                    const text = Array.isArray(result.content) ? result.content.flatMap((part: unknown) => (typeof part === "object" && part !== null && "text" in part && typeof part.text === "string" ? [part.text] : [])).join("\n") : "";

                    if (result.isError === true)
                    {
                        failed.push(tool);
                    }

                    answers.push(`${tool}: ${text.slice(0, 500)}`);
                }

                return { toolsCalled: [...evalCase.expectTools], failedTools: failed, answer: answers.join("\n") };
            }, 30_000);
        }
        catch (error)
        {
            return { toolsCalled: [], failedTools: [], answer: "", error: reason(error) };
        }
    },
});

/** Agent SDK 로 모델을 호출한다. 그 버전의 서버 하나만 붙인다 */
export const realRunner = (config: KernelConfig): CaseRunner => ({
    kind: "real",
    run: async (evalCase, version) =>
    {
        const appId = version.read.appId;
        const cwd = mkdtempSync(join(tmpdir(), "os-playground-eval-"));
        const called: Array<string> = [];
        const failed: Array<string> = [];
        const names = new Map<string, string>();
        let answer = "";

        try
        {
            for await (const message of query({
                prompt: evalCase.prompt,
                options: {
                    cwd,
                    model: config.model,
                    env: { ...config.sdkEnv },
                    mcpServers: { [appId]: { type: "http", url: version.read.server.url } },
                    allowedTools: [`mcp__${appId}`],
                    permissionMode: "dontAsk",
                    settingSources: [],
                    maxTurns: 8,
                },
            }))
            {
                if (message.type === "assistant")
                {
                    for (const block of message.message.content)
                    {
                        const tool = block.type === "tool_use" ? appToolOf(block.name) : undefined;

                        if (block.type === "tool_use" && tool?.appId === appId)
                        {
                            called.push(tool.tool);
                            names.set(block.id, tool.tool);
                        }
                    }
                }

                if (message.type === "user" && Array.isArray(message.message.content))
                {
                    for (const block of message.message.content)
                    {
                        const tool = typeof block === "object" && block.type === "tool_result" ? names.get(block.tool_use_id) : undefined;

                        if (tool !== undefined && typeof block === "object" && block.type === "tool_result" && block.is_error === true)
                        {
                            failed.push(tool);
                        }
                    }
                }

                if (message.type === "result")
                {
                    answer = message.subtype === "success" ? message.result : `멈췄어요(${message.subtype})`;
                }
            }

            return { toolsCalled: called, failedTools: failed, answer };
        }
        catch (error)
        {
            return { toolsCalled: called, failedTools: failed, answer, error: reason(error) };
        }
        finally
        {
            rmSync(cwd, { recursive: true, force: true });
        }
    },
});

/** 지금 설정에서 선택할 실행기. 선택할 것이 없으면(재생 모드) `undefined` 다 */
export const evalRunnerFor = (config: KernelConfig, env: NodeJS.ProcessEnv = process.env): CaseRunner | undefined =>
    env.KERNEL_EVAL_RUNNER === "scripted" ? scriptedRunner(config) : config.mode === "real" ? realRunner(config) : undefined;
