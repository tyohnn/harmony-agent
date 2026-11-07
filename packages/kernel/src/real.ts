import { randomUUID } from "node:crypto";

import type { HookEvent, McpHttpServerConfig, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { effortOf, modelOf, modeOf, QUESTION_TOOL, SessionEvent, type AppContext, type Attachment, type TurnOptions } from "@os-playground/session";
import { Result, Schema } from "effect";

import { appHookOutput, withAppContext, type AppTurn } from "./app-turn";
import { OFF_BUILTINS, TASK_TOOLS } from "./builtin-tools";
import { composePrompt, imageBlocks } from "./attachments";
import type { KernelConfig } from "./config";
import { mustAsk, type DefinitionOptions } from "./instances";
import { createNormalizer } from "./normalize";
import type { RunContext } from "./run";
import { DENIED, questionAnswer } from "./question";
import { runnerEnv } from "./runner/host";
import { runnerHost, type RunnerHost, type RunnerLink } from "./runner/local";
import type { TurnSpec } from "./runner/spec";
import type { FromRunner, HookOutput, PermissionAnswer } from "./runner/wire";
import { runningTasks } from "./running-tasks";
import { driveAnswer, type SeatDrive } from "./seat-drive";
import { transcriptAnswer, type TurnTranscripts } from "./transcripts";
import { behindProxy, modelEnvOf, type OpenedProxy } from "./turn-proxy";
import type { WideningGate } from "./widening";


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
        readonly servers: Readonly<Record<string, McpHttpServerConfig>>;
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
        readonly servers: Readonly<Record<string, McpHttpServerConfig>>;
        readonly allowedTools: ReadonlyArray<string>;
        /** 실행기의 환경에 더할 것. `os` 서버의 열쇠는 머리가 아니라 여기에 있다(`system-tools/remote.ts`) */
        readonly env?: Readonly<Record<string, string>>;
        /** 클로드 코드가 훅으로 알린 호출을 창구에 적고 지운다(`system-tools/remote.ts`). 창구는 적어 둔 호출만 처리한다 */
        readonly expect?: (toolUseId: string, toolName: string, input: unknown, held: boolean) => Promise<void>;
        readonly hold?: (toolUseId: string) => Promise<void>;
        readonly clear?: (toolUseId: string) => Promise<void>;
        readonly settle?: (toolUseId: string) => Promise<void>;
    };
    /**
     * 모델의 길과 앱 서버의 비밀을 서버의 대리 창구 뒤로 옮긴 차례(`turn-proxy.ts`). 주면 실행기에는 짧은 대리 열쇠만 가고 앱 서버는 창구를 가리킨다.
     * 주지 않으면(테스트 · `KERNEL_TURN_PROXY=off`) 모델의 열쇠를 실행기의 환경으로, 앱의 열쇠를 MCP 머리로 준다
     */
    readonly proxy?: OpenedProxy;
    /** DM 에서 더 넓은 자리에 쓰기의 허락 장부(`widening.ts`). 주면 그 쓰기를 권한 방식과 상관없이 사람에게 묻는다 */
    readonly widening?: WideningGate;
    /** 배포의 세션이면 자리의 디스크에 맞춘 드라이브(실행 구조 C-3, `seat-drive.ts`). 실행기가 차례 앞에 받고 차례 끝에 올린다 */
    readonly drive?: SeatDrive;
    /** 대화 기록을 옮겨 적을 그 세션의 장부(`transcripts.ts`). 주면 실행기가 SDK 의 `sessionStore` 로 기록을 장부에 적고 `resume` 도 장부에서 한다 */
    readonly transcripts?: TurnTranscripts;
    /** 실행기의 자리(`runner/host.ts` 의 `seatKey`). 배포가 있으면 `<배포>/<자리>`, 없으면 `session/<세션>` 이다. 주지 않으면(테스트) `session` 이다 */
    readonly seat?: string;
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
export const toolOptions = (turn: Pick<RealTurn, "definition" | "apps" | "system">): { allowedTools: Array<string>; disallowedTools: Array<string>; mcpServers: Record<string, McpHttpServerConfig> } => ({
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
 * 모델 입력. 채널의 브리핑을 맨 앞에 붙이고, 사람의 말 · 발췌 · 첨부 · 앱의 문맥은 그 뒤에 그대로 선다. 그림은 작업 폴더에서 읽어 싣는다.
 */
const promptOf = (context: RunContext, turn: RealTurn): TurnSpec["prompt"] =>
{
    const said = withAppContext(composePrompt(context.prompt, turn.excerpts, turn.attachments), turn.apps?.context ?? []);

    return { text: modelText(said, turn.briefing, turn.apps?.note), images: imageBlocks(context.cwd, turn.attachments).map((image) => ({ type: image.type, source: { ...image.source } })) };
};

/**
 * 차례 명세를 조합한다(실행 구조 C-1). 입력칸의 고른 것 · 정의 · 설치한 앱 · 시스템 도구 · 예산 · 이어 갈 세션을 실행기가 받을 값 하나로 모은다.
 *
 * ⚠ 배포의 세션은 클로드 코드의 자동 메모리를 끈다. 메모리는 서버가 조합해 넣고 메모리 도구로 고친다(2026-11-06).
 */
export const turnSpec = (context: RunContext, config: KernelConfig, turn: RealTurn): TurnSpec =>
{
    const chosen = sdkOptions(config, turn.options);
    const definition = turn.definition;
    const { allowedTools, disallowedTools, mcpServers: direct } = toolOptions(turn);
    // ⚠ 대리 창구 뒤로 옮긴 서버는 주소와 머리를 창구의 것으로 바꾼다. `os` 서버는 건드리지 않는다
    const mcpServers = behindProxy(direct, turn.proxy, turn.system?.servers);

    return {
        cwd: context.cwd,
        prompt: promptOf(context, turn),
        model: chosen.model,
        effort: chosen.effort,
        permissionMode: chosen.permissionMode,
        settings: {
            ...(chosen.settings ?? {}),
            ...(definition === undefined || Object.keys(definition.hooks).length === 0 ? {} : { hooks: definition.hooks }),
            ...(definition === undefined ? {} : { autoMemoryEnabled: definition.autoMemory, autoDreamEnabled: false }),
        },
        appendSystemPrompt: [definition?.appendSystemPrompt ?? "", turn.drive?.guide ?? ""].filter((part) => part !== "").join("\n\n"),
        allowedTools,
        disallowedTools,
        mcpServers: Object.fromEntries(Object.entries(mcpServers).map(([name, server]) => [name, {
            type: "http",
            url: server.url,
            ...(server.headers === undefined ? {} : { headers: server.headers }),
            ...(server.alwaysLoad === undefined ? {} : { alwaysLoad: server.alwaysLoad }),
        }])),
        plugins: turn.plugins ?? [],
        ...skillOptions(turn),
        ...(turn.budgetUsd === undefined ? {} : { maxBudgetUsd: turn.budgetUsd }),
        ...(turn.resume === undefined ? {} : { resume: turn.resume }),
        ...(turn.drive === undefined ? {} : { drive: turn.drive.spec }),
        ...(turn.transcripts === undefined ? {} : { transcripts: true }),
    };
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 실행기가 옮긴 SDK 메시지. 모양은 SDK 가 정하고 정규화(`normalize.ts`)가 읽는다 */
const isSdkMessage = (value: unknown): value is SDKMessage => isRecord(value) && typeof value.type === "string";

const toolCallOf = (input: unknown): { readonly toolUseId: string; readonly toolName: string; readonly toolInput: unknown } | undefined =>
    isRecord(input) && typeof input.tool_use_id === "string" && typeof input.tool_name === "string" ? { toolUseId: input.tool_use_id, toolName: input.tool_name, toolInput: input.tool_input } : undefined;

const ASK_DEFINITION: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "정의의 도구 정책이 늘 묻기예요." } };

const ASK_FAILED: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "이 도구를 써도 되는지 확인하지 못했어요." } };

const ASK_WIDENING: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "지금 대화보다 보는 사람이 많은 자리에 써요." } };

/**
 * 훅 하나의 답(서버가 판정한다). DM 의 더 넓은 쓰기 → 앱의 넣은 값 고치기 → 정의의 늘 묻기 차례로 보고, 아무것도 아니면 빈 답이다.
 * 차례 끝의 Stop 훅이면 실행기에게 문맥을 재라고 한다.
 *
 * ⚠ DM 에서 더 넓은 자리에 쓰는 호출은 정의의 「늘 묻기」와 같은 길로 사람에게 돌려보낸다(2026-11-06). 권한 방식이 「자동」이어도 묻는다.
 */
const hookAnswer = async (context: RunContext, turn: RealTurn, name: string, input: unknown): Promise<{ readonly output: HookOutput; readonly measure: boolean }> =>
{
    const call = name === "PreToolUse" ? toolCallOf(input) : undefined;
    const widened = call === undefined || turn.widening === undefined ? undefined : await turn.widening.check(call.toolUseId, call.toolName, call.toolInput);

    if (widened !== undefined)
    {
        return { output: ASK_WIDENING, measure: false };
    }

    const ask = call !== undefined && mustAsk(turn.definition?.alwaysAsk ?? [], call.toolName);
    const apps = turn.apps?.prepareInput === undefined || turn.apps.afterTool === undefined ? undefined : { prepareInput: turn.apps.prepareInput, afterTool: turn.apps.afterTool };
    const fromApp = await appHookOutput(name, input, apps, ask);

    if (fromApp !== undefined)
    {
        return { output: fromApp, measure: false };
    }

    if (ask)
    {
        return { output: ASK_DEFINITION, measure: false };
    }

    return { output: {}, measure: name === MEASURED_AT && !context.signal.aborted };
};

/**
 * 승인 하나의 답(서버가 판정한다). 사람에게 묻고(`permission.asked` → `ask` → `permission.answered`) 그 답을 실행기의 말로 옮긴다.
 *
 * ⚠ 더 넓은 자리에 쓰는 물음은 「항상 허용」을 두지 않는다. 허락 하나는 그 호출 하나에만 쓰인다.
 */
const permissionAnswer = async (context: RunContext, turn: RealTurn, asked: Extract<FromRunner, { type: "permission" }>): Promise<PermissionAnswer> =>
{
    const requestId = randomUUID();

    // ⚠ 에이전트의 객관식 물음은 승인이 아니라 질문 카드로 묻고, 답을 도구 입력의 `answers` 에 실어 허락한다(2026-11-06)
    if (asked.toolName === QUESTION_TOOL)
    {
        return questionAnswer(context, requestId, asked);
    }

    const widened = turn.widening?.asked(asked.toolUseId);

    context.emit({ kind: "permission.asked", requestId, toolUseId: asked.toolUseId, toolName: asked.toolName, input: asked.input, canAlwaysAllow: widened === undefined && asked.canAlwaysAllow, ...(widened === undefined ? {} : { widening: widened.widening }) });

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

        await turn.widening?.allow(asked.toolUseId);

        return { behavior: "allow", keepRules: false };
    }

    switch (decision)
    {
        case "allow":
            return { behavior: "allow", keepRules: false };
        case "always":
            return { behavior: "allow", keepRules: true };
        case "deny":
            return { behavior: "deny", message: DENIED };
    }
};

const decodeEvent = Schema.decodeUnknownResult(SessionEvent);

/** 호출이 끝났거나 거절된 것을 알리는 훅. 그 호출은 창구에서 더 받지 않는다 */
const SETTLING: ReadonlyArray<string> = ["PostToolUse", "PostToolUseFailure", "PermissionDenied"];

/** 창구의 장부에 쓰기를 기다린다. 쓰지 못하면 기록만 남기고 `false` 다 */
const settled = async (work: Promise<void> | undefined, what: string): Promise<boolean> =>
{
    try
    {
        await work;

        return true;
    }
    catch (error: unknown)
    {
        console.error(`[kernel] os 창구의 장부에 쓰지 못했어요(${what})`, error);

        return false;
    }
};

/**
 * 클로드 코드가 훅으로 알린 시스템 도구의 호출을 창구에 적는다(`system-tools/remote.ts`). 창구는 적어 둔 호출만 처리하므로, 모델이 셸에서
 * 열쇠로 창구를 직접 불러 권한의 물음을 건너뛰지 못한다. 묻기로 답할 호출(`held`)은 붙든 채로 적고, 끝났거나 거절된 호출은 지운다. 적지 못한 호출은
 * 창구가 찾지 못해 거절하는 쪽으로 닫힌다.
 */
const noteSystemCall = async (turn: RealTurn, name: string, input: unknown, held: boolean): Promise<void> =>
{
    const call = toolCallOf(input);
    const work = call === undefined ? undefined : name === "PreToolUse" ? turn.system?.expect?.(call.toolUseId, call.toolName, call.toolInput, held) : SETTLING.includes(name) ? turn.system?.settle?.(call.toolUseId) : undefined;

    await settled(work, `${name} ${call?.toolUseId ?? ""}`);
};

/** 붙들기를 적지 못한 승인의 답. 사람이 허락해도 창구가 그 호출을 붙들지 못했으므로 거절한다 */
const HOLD_FAILED = "이 도구 호출을 안전하게 기다리지 못해서 거절했어요. 다시 시도해 주세요.";

/**
 * 실물 차례 하나. 서버가 명세를 조합해 실행기에 넘기고, 실행기가 보낸 말을 받은 차례대로 사건으로 옮긴다(실행 구조 C-1).
 *
 * ⚠ **사건은 받은 차례대로 낸다.** 훅 · 승인의 물음은 받자마자 사건을 내고, 답은 따로 지어 보낸다. 승인을 기다리는 사이에도
 *    `PermissionRequest` 훅 같은 말이 오기 때문이다. 그래서 나누기 전과 사건의 차례가 같다(`real-order.test.ts`).
 * ⚠ 판정이 실패해도 답은 보내 실행기가 멈춰 서지 않게 한다. 도구를 쓰기 전의 훅은 묻기, 다른 훅은 빈 답, 승인은 거절이다.
 */
export const runReal = async (context: RunContext, config: KernelConfig, turn: RealTurn, host: RunnerHost = runnerHost(config)): Promise<void> =>
{
    const normalize = createNormalizer();
    const tasks = runningTasks();
    const stops = new Map<string, () => void>();
    // ⚠ 실행기에는 고른 환경과 그 차례의 열쇠만 넘긴다. 실행기 안의 모델이 셸로 환경을 읽을 수 있다(`runner/host.ts` 의 `runnerEnv`)
    const link: RunnerLink = host.open({ key: turn.seat ?? "session" }, { ...runnerEnv(config.sdkEnv), ...modelEnvOf(config.sdkEnv, turn.proxy), ...(turn.system?.env ?? {}) });
    let finished = false;
    let ended: { readonly error?: string } | undefined;
    // ⚠ 대화 기록의 쓰기는 받은 차례대로 하나씩 한다(`transcripts.ts`)
    let transcribed: Promise<unknown> = Promise.resolve();

    turn.onInterrupt(async () =>
    {
        link.send({ type: "interrupt" });
    });

    // ⚠ 이 차례가 아는 작업만 실행기에 넘긴다. 모르는 번호를 넘기면 SDK 가 거절할 때까지 기다려야 한다
    turn.onStopTask?.(async (id) =>
    {
        const taskId = tasks.resolve(id);

        if (taskId === undefined)
        {
            return false;
        }

        const requestId = randomUUID();

        await new Promise<void>((resolve) =>
        {
            stops.set(requestId, resolve);
            link.send({ type: "stop-task", id: requestId, taskId });
        });

        return true;
    });

    link.send({ type: "start", spec: turnSpec(context, config, turn) });

    try
    {
        for await (const message of link.received)
        {
            switch (message.type)
            {
                case "message":
                    if (isSdkMessage(message.message))
                    {
                        tasks.observe(message.message);
                        turn.apps?.observe?.(message.message);

                        for (const event of normalize(message.message))
                        {
                            finished = finished || event.kind === "session.finished";
                            context.emit(event, message.message);
                        }
                    }
                    break;
                case "hook":
                    context.emit({ kind: "hook", name: message.name, input: message.input });
                    // ⚠ 훅의 답은 창구의 장부에 호출을 적은 뒤에 보낸다. 클로드 코드는 답을 받고 곧바로 창구를 부른다
                    void hookAnswer(context, turn, message.name, message.input)
                        .catch((error: unknown) =>
                        {
                            console.error(`[kernel] 훅의 답을 짓지 못했어요(${message.name})`, error);

                            // ⚠ 도구를 쓰기 전의 판정이 실패하면 빈 답(허용)이 아니라 사람에게 묻는다
                            return { output: message.name === "PreToolUse" ? ASK_FAILED : {}, measure: false };
                        })
                        .then(async (answer) =>
                        {
                            // ⚠ 묻기로 답한 호출은 붙든 채로 적어 사람이 허락할 때까지 창구가 받지 않는다(`system-tools/remote.ts`)
                            const decision = answer.output.hookSpecificOutput;
                            const asks = decision !== undefined && "permissionDecision" in decision && decision.permissionDecision === "ask";

                            await noteSystemCall(turn, message.name, message.input, asks);
                            link.send({ type: "hook.answer", id: message.id, output: answer.output, measure: answer.measure });
                        });
                    break;
                case "permission":
                {
                    const held = settled(turn.system?.hold?.(message.toolUseId), `hold ${message.toolUseId}`);

                    void permissionAnswer(context, turn, message)
                        .catch((error: unknown): PermissionAnswer => ({ behavior: "deny", message: error instanceof Error ? error.message : String(error) }))
                        .then(async (asked) =>
                        {
                            // ⚠ 붙들기를 적지 못했으면 사람이 기다리는 동안 창구가 그 호출을 받았을 수 있다. 허락했어도 거절로 닫는다
                            const answer: PermissionAnswer = (await held) ? asked : { behavior: "deny", message: HOLD_FAILED };

                            await settled(answer.behavior === "deny" ? turn.system?.settle?.(message.toolUseId) : turn.system?.clear?.(message.toolUseId), `answer ${message.toolUseId}`);
                            link.send({ type: "permission.answer", id: message.id, answer });
                        });
                    break;
                }
                case "context":
                {
                    const decoded = decodeEvent(message.event);

                    if (!context.signal.aborted && Result.isSuccess(decoded) && decoded.success.kind === "context.usage")
                    {
                        context.emit(decoded.success, message.usage);
                    }
                    break;
                }
                case "task.stopped":
                    stops.get(message.id)?.();
                    stops.delete(message.id);
                    break;
                case "drive.have":
                case "drive.changed":
                    void driveAnswer(context, turn.drive, message).then((answer) => link.send(answer));
                    break;
                case "transcript.append":
                {
                    const answered = transcribed.then(() => transcriptAnswer(turn.transcripts, message));

                    transcribed = answered;
                    void answered.then((answer) => link.send(answer));
                    break;
                }
                // ⚠ 읽기는 줄을 세우지 않는다. SDK 는 `query()` 를 열기 전에 한 번만 읽으므로 앞선 쓰기가 없다
                case "transcript.load":
                    void transcriptAnswer(turn.transcripts, message).then((answer) => link.send(answer));
                    break;
                case "end":
                    ended = message.error === undefined ? {} : { error: message.error };
                    break;
            }

            if (ended !== undefined)
            {
                break;
            }
        }
    }
    finally
    {
        link.close();
    }

    if (finished || context.signal.aborted)
    {
        return;
    }

    context.emit({ kind: "session.failed", message: ended === undefined ? "실행기가 끝을 알리지 않고 닫혔어요." : ended.error ?? "SDK 가 결과 없이 끝났어요." });
};
