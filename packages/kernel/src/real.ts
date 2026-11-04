import { randomUUID } from "node:crypto";

import { query, type HookCallbackMatcher, type HookEvent, type PermissionResult } from "@anthropic-ai/claude-agent-sdk";

import type { KernelConfig } from "./config";
import { createNormalizer } from "./normalize";
import type { RunContext } from "./run";

/**
 * 훅 중에서 듣기만 하는 것. 이벤트를 적고 `{}` 를 돌려줘 SDK 의 기본 동작을 그대로 둔다.
 *
 * ⚠ **빼 둔 훅이 있다.** `WorktreeCreate` · `WorktreeRemove` 는 훅이 기본 동작을 대신하고, `Elicitation` 계열은 답을
 *    돌려줘야 하며, `PermissionRequest` 는 `canUseTool` 보다 먼저 결정을 낼 수 있다. 빈 답을 돌려주면 동작이 바뀔 수 있어서
 *    2단계에서 하나씩 확인하고 들인다. `Setup` · `TeammateIdle` 은 이 창에서 일어나지 않는다.
 */
const OBSERVED: ReadonlyArray<HookEvent> = [
    "SessionStart", "SessionEnd", "UserPromptSubmit", "UserPromptExpansion",
    "PreToolUse", "PostToolUse", "PostToolUseFailure", "PostToolBatch", "PermissionDenied",
    "Notification", "MessageDisplay", "Stop", "StopFailure", "SubagentStart", "SubagentStop",
    "PreCompact", "PostCompact", "PreModelSwitch", "PostModelSwitch",
    "TaskCreated", "TaskCompleted", "InstructionsLoaded", "ConfigChange", "CwdChanged", "FileChanged", "DirectoryAdded",
];

const DENIED = "사용자가 이 도구를 쓰지 않기로 했어요.";

export const runReal = async (context: RunContext, config: KernelConfig): Promise<void> =>
{
    const abortController = new AbortController();
    const normalize = createNormalizer();
    let finished = false;

    context.signal.addEventListener("abort", () => abortController.abort());

    const hooks = Object.fromEntries(OBSERVED.map((name): [HookEvent, HookCallbackMatcher[]] => [name, [{
        hooks: [async (input) =>
        {
            context.emit({ kind: "hook", name, input });

            return {};
        }],
    }]]));

    const session = query({
        prompt: context.prompt,
        options: {
            cwd: context.cwd,
            model: config.model,
            env: { ...config.sdkEnv },
            abortController,
            // ⚠ 비우면 SDK 가 `auto`(분류기가 승인)로 시작한다. 클로드 코드처럼 사람에게 묻도록 `default` 를 준다
            permissionMode: "default",
            systemPrompt: { type: "preset", preset: "claude_code" },
            // ⚠ 사람의 `~/.claude` 설정은 읽지 않는다. 작업 폴더의 CLAUDE.md 와 `.claude/settings.json` 만 읽는다
            settingSources: ["project"],
            includePartialMessages: true,
            hooks,
            canUseTool: async (toolName, input, options): Promise<PermissionResult> =>
            {
                const requestId = randomUUID();

                context.emit({ kind: "permission.asked", requestId, toolUseId: options.toolUseID, toolName, input });

                const decision = await context.ask(requestId);

                context.emit({ kind: "permission.answered", requestId, decision });

                return decision === "allow"
                    ? { behavior: "allow", updatedInput: input }
                    : { behavior: "deny", message: DENIED };
            },
        },
    });

    try
    {
        for await (const message of session)
        {
            for (const event of normalize(message))
            {
                finished = finished || event.kind === "session.finished";
                context.emit(event, message);
            }
        }

        if (!finished)
        {
            context.emit({ kind: "session.failed", message: "SDK 가 결과 없이 끝났어요." });
        }
    }
    catch (error)
    {
        if (!finished)
        {
            context.emit({ kind: "session.failed", message: error instanceof Error ? error.message : String(error) });
        }
    }
};
