import { randomUUID } from "node:crypto";

import { HOOK_EVENTS, query, type HookCallbackMatcher, type HookEvent, type PermissionResult, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { effortOf, modelOf, modeOf, type Attachment, type TurnOptions } from "@os-playground/session";

import { composePrompt, imageBlocks } from "./attachments";
import type { KernelConfig } from "./config";
import { mustAsk, type DefinitionOptions } from "./instances";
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

/**
 * SDK 가 읽는 설정의 자리. 작업 폴더의 `.claude/settings.json` 과 `.claude/settings.local.json` 이다.
 *
 * ⚠ **로컬 설정을 빼면 「항상 허용」이 다음 차례에 사라진다.** SDK 는 그 규칙을 `settings.local.json` 에 적고(2026-11-05 녹취),
 *    우리는 차례마다 `query()` 를 새로 열기 때문에 그 파일을 읽어야 규칙이 이어진다.
 * ⚠ 사람의 `~/.claude` 설정(`user`)은 읽지 않는다.
 */
export const SETTING_SOURCES: ReadonlyArray<"project" | "local"> = ["project", "local"];

/** 실물 차례 하나에 필요한 것 */
export interface RealTurn
{
    /** SDK 의 세션 번호. 주면 그 세션의 대화를 이어 간다 */
    readonly resume?: string;
    readonly options?: TurnOptions;
    readonly attachments: ReadonlyArray<Attachment>;
    readonly excerpts: ReadonlyArray<string>;
    /** 인스턴스로 연 세션이면 그 정의의 버전을 옮긴 선택(시스템 프롬프트 · 도구 · MCP · 훅) */
    readonly definition?: DefinitionOptions;
    /** 배포의 예산(달러). SDK 의 `maxBudgetUsd` 로 넘겨 넘으면 세션이 멈춘다 */
    readonly budgetUsd?: number;
    /** 차례를 멈추는 손잡이를 넘겨받는다. 사람이 멈춤 단추를 누르면 부른다 */
    readonly onInterrupt: (interrupt: () => Promise<void>) => void;
}

/**
 * 입력칸에서 고른 것을 SDK 옵션으로 옮긴다.
 *
 * ⚠ 모델을 고르지 않았으면 `KERNEL_MODEL`(없으면 Opus 5.5)을 쓴다. 고른 모델은 열쇠의 길에 맞는 이름으로 넘긴다.
 * ⚠ 권한 방식의 기본은 「자동」이다. 실물 앱이 「자동」으로 연다(화면 사진). 「모든 권한 허용」은 SDK 가 따로 동의를 요구한다.
 * ⚠ Ultracode 는 SDK 의 세션 설정(`settings.ultracode`)으로 켠다.
 */
export const sdkOptions = (config: KernelConfig, options: TurnOptions | undefined): { model: string; effort: ReturnType<typeof effortOf>["key"]; permissionMode: ReturnType<typeof modeOf>["key"]; settings?: { ultracode: boolean } } =>
{
    const chosen = options?.model === undefined ? undefined : modelOf(options.model);

    return {
        model: chosen === undefined ? config.model : (config.route === "gateway" ? chosen.gatewayId : chosen.id),
        effort: effortOf(options?.effort).key,
        permissionMode: modeOf(options?.mode).key,
        ...(options?.ultracode === true ? { settings: { ultracode: true } } : {}),
    };
};

/** 그림이 있으면 SDK 의 흐름 입력(메시지 하나)으로, 없으면 글 그대로 넘긴다 */
const promptOf = (context: RunContext, turn: RealTurn): string | AsyncIterable<SDKUserMessage> =>
{
    const text = composePrompt(context.prompt, turn.excerpts, turn.attachments);
    const images = imageBlocks(context.cwd, turn.attachments);

    if (images.length === 0)
    {
        return text;
    }

    const message: SDKUserMessage = {
        type: "user",
        message: { role: "user", content: [...images, { type: "text", text }] },
        parent_tool_use_id: null,
        origin: { kind: "human" },
    };

    return (async function* single(): AsyncGenerator<SDKUserMessage>
    {
        yield message;
    })();
};

export const runReal = async (context: RunContext, config: KernelConfig, turn: RealTurn): Promise<void> =>
{
    const abortController = new AbortController();
    const normalize = createNormalizer();
    const chosen = sdkOptions(config, turn.options);
    const definition = turn.definition;
    const settings = {
        ...(chosen.settings ?? {}),
        ...(definition === undefined || Object.keys(definition.hooks).length === 0 ? {} : { hooks: { ...definition.hooks } }),
        ...(definition?.memoryDirectory === undefined ? {} : { autoMemoryDirectory: definition.memoryDirectory }),
    };
    let finished = false;

    // ⚠ 정의가 늘 묻기로 둔 도구는 PreToolUse 에서 「묻기」로 돌려보낸다. 권한 방식이 「자동」이어도 사람에게 묻는다
    const alwaysAsk = definition?.alwaysAsk ?? [];
    const hooks = Object.fromEntries(OBSERVED.map((name): [HookEvent, HookCallbackMatcher[]] => [name, [{
        hooks: [async (input) =>
        {
            context.emit({ kind: "hook", name, input });

            if (name === "PreToolUse" && "tool_name" in input && typeof input.tool_name === "string" && mustAsk(alwaysAsk, input.tool_name))
            {
                return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "정의의 도구 정책이 늘 묻기예요." } };
            }

            return {};
        }],
    }]]));

    const session = query({
        prompt: promptOf(context, turn),
        options: {
            cwd: context.cwd,
            model: chosen.model,
            effort: chosen.effort,
            env: { ...config.sdkEnv },
            abortController,
            permissionMode: chosen.permissionMode,
            ...(chosen.permissionMode === "bypassPermissions" ? { allowDangerouslySkipPermissions: true } : {}),
            ...(Object.keys(settings).length === 0 ? {} : { settings }),
            systemPrompt: { type: "preset", preset: "claude_code", ...(definition === undefined || definition.appendSystemPrompt === "" ? {} : { append: definition.appendSystemPrompt }) },
            ...(definition === undefined || definition.allowedTools.length === 0 ? {} : { allowedTools: [...definition.allowedTools] }),
            ...(definition === undefined || definition.disallowedTools.length === 0 ? {} : { disallowedTools: [...definition.disallowedTools] }),
            ...(definition === undefined || Object.keys(definition.mcpServers).length === 0 ? {} : { mcpServers: { ...definition.mcpServers } }),
            ...(turn.budgetUsd === undefined ? {} : { maxBudgetUsd: turn.budgetUsd }),
            settingSources: [...SETTING_SOURCES],
            includePartialMessages: true,
            hooks,
            ...(turn.resume === undefined ? {} : { resume: turn.resume }),
            canUseTool: async (toolName, input, options): Promise<PermissionResult> =>
            {
                const requestId = randomUUID();
                const suggestions = options.suggestions ?? [];

                context.emit({ kind: "permission.asked", requestId, toolUseId: options.toolUseID, toolName, input, canAlwaysAllow: suggestions.length > 0 });

                const decision = await context.ask(requestId);

                if (context.signal.aborted)
                {
                    return { behavior: "deny", message: DENIED, interrupt: true };
                }

                context.emit({ kind: "permission.answered", requestId, decision });

                switch (decision)
                {
                    case "allow":
                        return { behavior: "allow", updatedInput: input };
                    case "always":
                        return { behavior: "allow", updatedInput: input, updatedPermissions: suggestions };
                    case "deny":
                        return { behavior: "deny", message: DENIED };
                }
            },
        },
    });

    turn.onInterrupt(async () =>
    {
        await session.interrupt();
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

        if (!finished && !context.signal.aborted)
        {
            context.emit({ kind: "session.failed", message: "SDK 가 결과 없이 끝났어요." });
        }
    }
    catch (error)
    {
        if (!finished && !context.signal.aborted)
        {
            context.emit({ kind: "session.failed", message: error instanceof Error ? error.message : String(error) });
        }
    }
};
