import { randomUUID } from "node:crypto";

import { HOOK_EVENTS, query, type HookCallbackMatcher, type HookEvent, type McpServerConfig, type PermissionResult, type SDKControlGetContextUsageResponse, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { effortOf, modelOf, modeOf, QUESTION_TOOL, questionsOf, withAnswers, type AppContext, type Attachment, type TurnOptions } from "@os-playground/session";

import { appHookOutput, withAppContext, type AppTurn } from "./app-turn";
import { OFF_BUILTINS, TASK_TOOLS } from "./builtin-tools";
import { composePrompt, imageBlocks } from "./attachments";
import type { KernelConfig } from "./config";
import { contextUsageEvent, measureContext } from "./context-usage";
import { mustAsk, type DefinitionOptions } from "./instances";
import { createNormalizer } from "./normalize";
import type { RunContext } from "./run";
import { runningTasks } from "./running-tasks";
import type { WideningGate } from "./widening";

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
 * 차례가 끝날 때 문맥의 항목별 크기를 재는 훅이다. 잰 것은 결과(`session.finished`) 바로 뒤에 `context.usage` 로 낸다.
 *
 * ⚠ **결과를 받은 뒤에 물으면 늦을 때가 있다.** 프롬프트를 글 하나로 넘긴 `query()` 는 결과가 오고 CLI 가 쉬는 상태가 되면 SDK 가
 *    CLI 의 입력을 닫는다(훅도 승인 함수도 없으면 결과가 오자마자 닫는다). 닫힌 뒤에 물으면 「Query closed before response
 *    received」로 실패하고, 2026-11-05 에 훅 없이 실물로 불렀을 때 실제로 그렇게 실패했다. Stop 훅이 도는 동안에는 CLI 가 훅의
 *    답을 기다리므로 세션이 반드시 살아 있다. 그동안 차례의 끝이 잰 시간만큼 늦어진다(짧은 대화에서 0.4초쯤).
 * ⚠ 결과 앞에 Stop 훅이 오지 않는 차례가 있다. 백그라운드 작업이 끝나고 SDK 가 다시 낸 두 번째 결과와 멈춘 차례의 결과가
 *    그렇다(녹취 `20261105-002634.jsonl` · `20261105-002531.jsonl`). 그때는 결과를 받은 뒤에 한 번 묻고, 실패하면 사건 없이 넘어간다.
 */
export const MEASURED_AT: HookEvent = "Stop";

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
    /** 인스턴스로 연 세션이면 그 정의의 버전을 옮긴 선택(시스템 프롬프트 · 도구 · MCP · 훅 · 스킬 필터) */
    readonly definition?: DefinitionOptions;
    /** 배포의 예산(달러). SDK 의 `maxBudgetUsd` 로 넘겨 넘으면 세션이 멈춘다 */
    readonly budgetUsd?: number;
    /** 설치한 앱의 MCP 서버와 묻지 않을 도구, 그리고 화면이 붙여 둔 문맥(`app-turn.ts`) */
    readonly apps?: {
        readonly servers: Readonly<Record<string, McpServerConfig>>;
        readonly allowedTools: ReadonlyArray<string>;
        /** 모델의 맥락에서 뺄 앱의 도구(`app-turn.ts` 의 `hiddenTools`) */
        readonly disallowedTools?: ReadonlyArray<string>;
        readonly context: ReadonlyArray<AppContext>;
    } & Partial<Pick<AppTurn, "observe" | "prepareInput" | "afterTool" | "disallowedTools" | "note">>;
    /** 설치한 앱의 스킬을 담은 플러그인 폴더(7c-2, `app-bundles.ts`). MCP 는 커널이 싣고 SDK 는 스킬만 읽는다 */
    readonly plugins?: ReadonlyArray<{ readonly type: "local"; readonly path: string; readonly skipMcpDiscovery: true }>;
    /** 채널 스레드의 세션이면 그 차례의 브리핑(`channel-briefing.ts`). 모델 입력 맨 앞에 붙는다 */
    readonly briefing?: string;
    /** 배포가 연 세션이면 시스템 도구의 `os` 서버와 묻지 않을 도구(`system-tools/turn.ts`) */
    readonly system?: {
        readonly servers: Readonly<Record<string, McpServerConfig>>;
        readonly allowedTools: ReadonlyArray<string>;
    };
    /** DM 에서 더 넓은 자리에 쓰기의 허락 장부(`widening.ts`). 주면 그 쓰기를 권한 방식과 상관없이 사람에게 묻는다 */
    readonly widening?: WideningGate;
    /** 차례를 멈추는 손잡이를 넘겨받는다. 사람이 멈춤 단추를 누르면 부른다 */
    readonly onInterrupt: (interrupt: () => Promise<void>) => void;
    /** 백그라운드 작업 하나를 멈추는 손잡이를 넘겨받는다. 곁칸의 멈춤 단추가 부른다 */
    readonly onStopTask?: (stop: (id: string) => Promise<boolean>) => void;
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

/**
 * 차례에 넘길 MCP 서버와 묻지 않을 도구 · 모델에게서 뺄 도구. 정의의 서버 · 설치한 앱의 서버 · 시스템 도구의 `os` 서버를 모은다.
 *
 * ⚠ **`os` 서버를 맨 뒤에 싣는다.** 정의나 앱이 같은 이름의 서버를 적어도 시스템 도구가 덮이지 않는다. 그 이름은 커널이 쓴다.
 * ⚠ 작업 목록 도구는 늘 허용에 넣어 켜고, 세션 밖에서 살 수 없는 내장 도구는 늘 뺀다(`builtin-tools.ts`).
 */
export const toolOptions = (turn: Pick<RealTurn, "definition" | "apps" | "system">): { allowedTools: Array<string>; disallowedTools: Array<string>; mcpServers: Record<string, McpServerConfig> } => ({
    allowedTools: [...(turn.definition?.allowedTools ?? []), ...(turn.apps?.allowedTools ?? []), ...(turn.system?.allowedTools ?? []), ...TASK_TOOLS],
    disallowedTools: [...(turn.definition?.disallowedTools ?? []), ...(turn.apps?.disallowedTools ?? []), ...OFF_BUILTINS],
    mcpServers: { ...(turn.definition?.mcpServers ?? {}), ...(turn.apps?.servers ?? {}), ...(turn.system?.servers ?? {}) },
});

/**
 * 차례에 넘길 SDK 의 스킬 필터. 정의가 스킬을 적었을 때만 넘기고(`instances.ts` 의 `definitionOptions`), 적지 않았으면 넘기지 않아 설치한 앱의
 * 스킬이 모두 실린다.
 *
 * ⚠ **빈 목록도 넘긴다.** 정의가 적은 스킬이 모두 버려졌을 때 필터를 빼면 정의가 적지 않은 스킬이 모두 보이게 된다.
 */
export const skillOptions = (turn: Pick<RealTurn, "definition">): { skills?: Array<string> } =>
    turn.definition?.skills === undefined ? {} : { skills: [...turn.definition.skills] };

/**
 * 모델 입력의 글. 채널의 브리핑 → 같은 커넥터의 연결 목록(`app-turn.ts` 의 `note`) → 사람의 말 차례다.
 *
 * ⚠ 둘 다 사람의 말 쪽에 붙어 캐시한 앞머리(시스템 · 도구)를 흔들지 않는다. `user.said` 에는 적지 않아 재생이 같은 말로 녹취를 찾는다.
 */
export const modelText = (said: string, briefing: string | undefined, note: string | undefined): string =>
    [briefing, note, said].filter((part): part is string => part !== undefined).join("\n\n");

/**
 * 그림이 있으면 SDK 의 흐름 입력(메시지 하나)으로, 없으면 글 그대로 넘긴다.
 *
 * ⚠ 채널의 브리핑은 맨 앞에 붙인다. 사람의 말 · 발췌 · 첨부 · 앱의 문맥은 그 뒤에 그대로 선다.
 */
const promptOf = (context: RunContext, turn: RealTurn): string | AsyncIterable<SDKUserMessage> =>
{
    const said = withAppContext(composePrompt(context.prompt, turn.excerpts, turn.attachments), turn.apps?.context ?? []);
    const text = modelText(said, turn.briefing, turn.apps?.note);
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

const SKIPPED = "사용자가 답하지 않고 넘어갔어요.";

/**
 * 객관식 물음 하나를 사람에게 묻는다. 답하면 그 답을 실어 허락하고, 건너뛰거나 멈추면 거절해 모델이 그 까닭을 읽는다.
 */
const askQuestion = async (context: RunContext, requestId: string, toolUseId: string, input: Record<string, unknown>): Promise<PermissionResult> =>
{
    context.emit({ kind: "question.asked", requestId, toolUseId, questions: questionsOf(input) });

    const answers = await context.askQuestion(requestId);

    if (context.signal.aborted)
    {
        return { behavior: "deny", message: DENIED, interrupt: true };
    }

    const skipped = answers === undefined || Object.keys(answers).length === 0;

    context.emit({ kind: "question.answered", requestId, answers: answers ?? {}, ...(skipped ? { skipped: true } : {}) });

    return skipped ? { behavior: "deny", message: SKIPPED } : { behavior: "allow", updatedInput: withAnswers(input, answers) };
};

export const runReal = async (context: RunContext, config: KernelConfig, turn: RealTurn): Promise<void> =>
{
    const abortController = new AbortController();
    const normalize = createNormalizer();
    const tasks = runningTasks();
    const chosen = sdkOptions(config, turn.options);
    const definition = turn.definition;
    const settings = {
        ...(chosen.settings ?? {}),
        ...(definition === undefined || Object.keys(definition.hooks).length === 0 ? {} : { hooks: { ...definition.hooks } }),
        // ⚠ 배포의 세션은 클로드 코드의 자동 메모리를 끈다. 메모리는 서버가 조합해 넣고 메모리 도구로 고친다(2026-11-06)
        ...(definition === undefined ? {} : { autoMemoryEnabled: definition.autoMemory, autoDreamEnabled: false }),
    };
    const { allowedTools, disallowedTools, mcpServers } = toolOptions(turn);
    let finished = false;
    let measured: SDKControlGetContextUsageResponse | undefined;

    // ⚠ 정의가 늘 묻기로 둔 도구는 PreToolUse 에서 「묻기」로 돌려보낸다. 권한 방식이 「자동」이어도 사람에게 묻는다
    const alwaysAsk = definition?.alwaysAsk ?? [];
    const hooks = Object.fromEntries(OBSERVED.map((name): [HookEvent, HookCallbackMatcher[]] => [name, [{
        hooks: [async (input) =>
        {
            context.emit({ kind: "hook", name, input });

            // ⚠ DM 에서 더 넓은 자리에 쓰는 호출은 정의의 「늘 묻기」와 같은 길로 사람에게 돌려보낸다(2026-11-06). 권한 방식이 「자동」이어도 묻는다
            const widened = input.hook_event_name === "PreToolUse" && turn.widening !== undefined ? await turn.widening.check(input.tool_use_id, input.tool_name, input.tool_input) : undefined;

            if (widened !== undefined)
            {
                return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "지금 대화보다 보는 사람이 많은 자리에 써요." } };
            }

            const ask = name === "PreToolUse" && "tool_name" in input && typeof input.tool_name === "string" && mustAsk(alwaysAsk, input.tool_name);
            const apps = turn.apps?.prepareInput === undefined || turn.apps.afterTool === undefined ? undefined : { prepareInput: turn.apps.prepareInput, afterTool: turn.apps.afterTool };
            const fromApp = await appHookOutput(name, input, apps, ask);

            if (fromApp !== undefined)
            {
                return fromApp;
            }

            if (ask)
            {
                return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "정의의 도구 정책이 늘 묻기예요." } };
            }

            // `session` 은 아래에서 만든다. 훅은 `query()` 가 돌기 시작한 뒤에만 불리므로 그때는 이미 있다
            if (name === MEASURED_AT && !context.signal.aborted)
            {
                measured = await measureContext(session);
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
            ...(allowedTools.length === 0 ? {} : { allowedTools }),
            ...(disallowedTools.length === 0 ? {} : { disallowedTools }),
            ...(Object.keys(mcpServers).length === 0 ? {} : { mcpServers }),
            ...(turn.plugins === undefined || turn.plugins.length === 0 ? {} : { plugins: turn.plugins.map((plugin) => ({ ...plugin })) }),
            ...skillOptions(turn),
            ...(turn.budgetUsd === undefined ? {} : { maxBudgetUsd: turn.budgetUsd }),
            settingSources: [...SETTING_SOURCES],
            includePartialMessages: true,
            // 하위 에이전트의 글도 받는다. 끄면 SDK 는 하위 에이전트의 도구 호출과 결과만 보내 그 에이전트의 페이지에 답이 서지 않는다
            forwardSubagentText: true,
            hooks,
            ...(turn.resume === undefined ? {} : { resume: turn.resume }),
            canUseTool: async (toolName, input, options): Promise<PermissionResult> =>
            {
                const requestId = randomUUID();

                // ⚠ 에이전트의 객관식 물음은 승인이 아니라 질문 카드로 묻고, 답을 도구 입력의 `answers` 에 실어 허락한다(2026-11-06)
                if (toolName === QUESTION_TOOL)
                {
                    return askQuestion(context, requestId, options.toolUseID, input);
                }
                const widened = turn.widening?.asked(options.toolUseID);
                // ⚠ 더 넓은 자리에 쓰는 물음은 「항상 허용」을 두지 않는다. 허락 하나는 그 호출 하나에만 쓰인다
                const suggestions = widened === undefined ? options.suggestions ?? [] : [];

                context.emit({ kind: "permission.asked", requestId, toolUseId: options.toolUseID, toolName, input, canAlwaysAllow: suggestions.length > 0, ...(widened === undefined ? {} : { widening: widened.widening }) });

                const decision = await context.ask(requestId);

                if (context.signal.aborted)
                {
                    return { behavior: "deny", message: DENIED, interrupt: true };
                }

                context.emit({ kind: "permission.answered", requestId, decision });

                if (widened !== undefined)
                {
                    if (decision === "deny")
                    {
                        return { behavior: "deny", message: widened.refusal };
                    }

                    turn.widening?.allow(options.toolUseID);

                    return { behavior: "allow", updatedInput: input };
                }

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

    // ⚠ 이 차례가 아는 작업만 SDK 에 넘긴다. 모르는 번호를 넘기면 SDK 가 거절할 때까지 기다려야 한다
    turn.onStopTask?.(async (id) =>
    {
        const taskId = tasks.resolve(id);

        if (taskId === undefined)
        {
            return false;
        }

        await session.stopTask(taskId);

        return true;
    });

    try
    {
        for await (const message of session)
        {
            tasks.observe(message);
            turn.apps?.observe?.(message);

            for (const event of normalize(message))
            {
                finished = finished || event.kind === "session.finished";
                context.emit(event, message);
            }

            if (message.type === "result" && !context.signal.aborted)
            {
                const usage = measured ?? await measureContext(session);

                measured = undefined;

                if (usage !== undefined)
                {
                    context.emit(contextUsageEvent(usage), usage);
                }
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
