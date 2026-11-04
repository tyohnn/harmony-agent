import { randomUUID } from "node:crypto";

import { HOOK_EVENTS, query, type HookCallbackMatcher, type HookEvent, type PermissionResult } from "@anthropic-ai/claude-agent-sdk";

import type { KernelConfig } from "./config";
import { createNormalizer } from "./normalize";
import type { RunContext } from "./run";

/**
 * 훅은 SDK 가 아는 것을 모두 듣는다. 이벤트를 적고 `{}` 를 돌려줘 SDK 의 기본 동작을 그대로 둔다.
 *
 * ⚠ **목록을 손으로 적지 않고 SDK 의 `HOOK_EVENTS` 에서 읽는다.** SDK 의 판을 올려 훅이 늘어도 빠지지 않는다.
 * ⚠ **빼는 것은 훅이 기본 동작을 대신하는 둘뿐이다.** `WorktreeCreate` 는 훅이 작업 트리의 경로(`worktreePath`)를 돌려줘야 하고,
 *    `WorktreeRemove` 는 훅이 지우는 일을 맡는다. 빈 답을 돌려주면 작업 트리가 서지 않는다. `PermissionRequest` ·
 *    `Elicitation` · `Setup` 은 결정 칸이 모두 선택이라 빈 답이면 결정을 내리지 않고, 승인은 그대로 `canUseTool` 로 간다.
 */
export const REPLACING: ReadonlySet<HookEvent> = new Set(["WorktreeCreate", "WorktreeRemove"]);

export const OBSERVED: ReadonlyArray<HookEvent> = HOOK_EVENTS.filter((name) => !REPLACING.has(name));

const DENIED = "사용자가 이 도구를 쓰지 않기로 했어요.";

/** `resume` 에 SDK 의 세션 번호를 주면 그 세션의 대화를 이어 간다 */
export const runReal = async (context: RunContext, config: KernelConfig, resume?: string): Promise<void> =>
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
            ...(resume === undefined ? {} : { resume }),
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
