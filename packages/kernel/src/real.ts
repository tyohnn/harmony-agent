import { randomUUID } from "node:crypto";

import type { HookEvent, McpHttpServerConfig, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { effortOf, modelOf, modeOf, SessionEvent, type AppContext, type Attachment, type TurnOptions } from "@os-playground/session";
import { Result, Schema } from "effect";

import { withAppContext, type AppTurn } from "./app-turn";
import { OFF_BUILTINS, TASK_TOOLS } from "./builtin-tools";
import { composePrompt, imageBlocks } from "./attachments";
import type { KernelConfig } from "./config";
import type { DefinitionOptions } from "./instances";
import { createNormalizer } from "./normalize";
import type { TurnRules } from "./permission-rules";
import { ASK_FAILED, HOLD_FAILED, holdsUntilAnswered, hookAnswer, noteSystemCall, permissionAnswer, settled, toolCallOf } from "./real-answers";

export { MEASURED_AT } from "./real-answers";
import type { RunContext } from "./run";
import { BROWSER_GUIDE, DESKTOP_GUIDE, runnerEnv, type SeatComputer, type SeatSecrets } from "./runner/host";
import { runnerHost, type RunnerHost, type RunnerLink } from "./runner/select";
import type { TurnSpec } from "./runner/spec";
import type { PermissionAnswer } from "./runner/wire";
import { runningTasks } from "./running-tasks";
import type { SystemLink } from "./system-tools/link";
import { sliceWatch, type SliceDeadlines, type SliceOutcome } from "./slice";
import { driveAnswer, type SeatDrive } from "./seat-drive";
import { transcriptAnswer, type TurnTranscripts } from "./transcripts";
import { behindProxy, modelEnvOf, type OpenedProxy } from "./turn-proxy";
import type { Seed } from "./workspace";


/** 실물 턴 하나에 필요한 것 */
export interface RealTurn
{
    /** SDK 의 세션 번호. 주면 그 세션의 대화를 이어 간다 */
    readonly resume?: string;
    readonly options?: TurnOptions;
    readonly attachments: ReadonlyArray<Attachment>;
    readonly excerpts: ReadonlyArray<string>;
    /** 인스턴스로 연 세션이면 그 에이전트 정의의 버전을 옮긴 선택(시스템 프롬프트 · 도구 · MCP · 훅 · 스킬 필터) */
    readonly definition?: DefinitionOptions;
    /** 고용한 에이전트의 예산(달러). SDK 의 `maxBudgetUsd` 로 넘겨 넘으면 세션이 멈춘다 */
    readonly budgetUsd?: number;
    /** 설치한 앱의 MCP 서버와 묻지 않을 도구, 그리고 화면이 붙여 둔 문맥(`app-turn.ts`) */
    readonly apps?: {
        readonly servers: Readonly<Record<string, McpHttpServerConfig>>;
        readonly allowedTools: ReadonlyArray<string>;
        /** 모델의 맥락에서 뺄 앱의 도구(`app-turn.ts` 의 `hiddenTools`) */
        readonly disallowedTools?: ReadonlyArray<string>;
        readonly context: ReadonlyArray<AppContext>;
    } & Partial<Pick<AppTurn, "observe" | "prepareInput" | "afterTool" | "disallowedTools" | "alwaysAsk" | "note">>;
    /** 설치한 앱의 스킬을 담은 플러그인 폴더(7c-2, `app-bundles.ts`). MCP 는 커널이 싣고 SDK 는 스킬만 읽는다 */
    readonly plugins?: ReadonlyArray<{ readonly type: "local"; readonly path: string; readonly skipMcpDiscovery: true }>;
    /** 채널 스레드의 세션이면 그 턴의 브리핑(`channel-briefing.ts`). 모델 입력 맨 앞에 붙는다 */
    readonly briefing?: string;
    /** 고용한 에이전트가 연 세션이면 시스템 도구의 `os` 서버와 묻지 않을 도구(`system-tools/turn.ts`) */
    readonly system?: {
        readonly allowedTools: ReadonlyArray<string>;
        /** 실행기의 연결로 잇는 MCP 서버의 이름(`os`). 명세의 `linkedMcp` 로 가고, 키는 없다 */
        readonly linked?: ReadonlyArray<string>;
        /** 그 서버를 연결에 잇는다(`system-tools/link.ts`). 실행기가 옮겨 온 MCP 말을 넣고, 답은 `send` 로 연결에 싣는다 */
        readonly link?: (send: (message: unknown) => void) => SystemLink;
        /** 클로드 코드가 훅으로 알린 호출을 창구에 적고 삭제한다(`system-tools/remote.ts`). 창구는 적어 둔 호출만 처리한다 */
        readonly expect?: (toolUseId: string, toolName: string, input: unknown, held: boolean) => Promise<void>;
        readonly hold?: (toolUseId: string) => Promise<void>;
        readonly clear?: (toolUseId: string) => Promise<void>;
        readonly settle?: (toolUseId: string) => Promise<void>;
    };
    /**
     * 모델의 길과 앱 서버의 비밀을 서버의 대리 창구 뒤로 옮긴 턴(`turn-proxy.ts`). 주면 실행기에는 짧은 대리 키만 가고 앱 서버는 창구를 가리킨다.
     * 주지 않으면(테스트 · `KERNEL_TURN_PROXY=off`) 모델의 키를 실행기의 환경으로, 앱의 키를 MCP 머리로 준다
     */
    readonly proxy?: OpenedProxy;
    /**
     * 이 턴을 시작한 사람이 이 자리에서 「항상 허용」으로 허락해 둔 규칙과, 이 턴에서 허락한 규칙을 DB 에 적는 길(`permission-rules.ts`).
     * 시작한 사람이 없는 턴(시스템이 실행한 턴)에는 주지 않는다
     */
    readonly rules?: TurnRules;
    /** 고용한 에이전트의 세션이면 자리의 디스크에 맞춘 드라이브(실행 구조 C-3, `seat-drive.ts`). 실행기가 턴 앞에 받고 턴 끝에 올린다 */
    readonly drive?: SeatDrive;
    /** 대화 기록을 옮겨 적을 그 세션의 DB(`transcripts.ts`). 주면 실행기가 SDK 의 `sessionStore` 로 기록을 DB 에 적고 `resume` 도 DB 에서 한다 */
    readonly transcripts?: TurnTranscripts;
    /** 실행기의 자리(`runner/host.ts` 의 `seatKey`). 고용한 에이전트가 있으면 `<고용한 에이전트>/<자리>`, 없으면 `session/<세션>` 이다. 주지 않으면(테스트) `session` 이다 */
    readonly seat?: string;
    /** 자리의 컴퓨터 규격(고용한 에이전트의 컴퓨터가 뜬 설정, 없으면 고용한 에이전트가 가리키는 환경). 샌드박스 어댑터가 자리의 샌드박스를 켤 때 읽는다 */
    readonly computer?: SeatComputer;
    /** 자리에 브라우저(13b)가 있는지. `runReal` 이 어댑터를 보고 채우고, 시스템 프롬프트에 브라우저의 안내가 붙는다 */
    readonly browser?: true;
    /** 자리에 데스크톱(2026-11-19)이 있는지. `runReal` 이 어댑터를 보고 채우고, 시스템 프롬프트에 데스크톱의 안내가 붙는다 */
    readonly desktop?: true;
    /** 자리의 환경이 든 비밀(푼 값). 어댑터가 실행기의 환경과 네트워크 정책에 싣는다(`runner/host.ts` 의 `SeatSecrets`). 명세에는 싣지 않는다 */
    readonly secrets?: SeatSecrets;
    /** 자리의 작업 폴더를 처음 펼칠 원본(환경의 저장소). 샌드박스 어댑터가 자리를 처음 켤 때 읽는다. 없으면 본보기다 */
    readonly seed?: () => Promise<Seed>;
    /** 조각으로 실행되는 턴의 마감(`slice.ts`). 주면 도구의 경계에서 끊고 `turn.sliced` 로 끝난다. 주지 않으면 끝까지 실행된다 */
    readonly slice?: SliceDeadlines;
    /** 턴을 멈추는 손잡이를 넘겨받는다. 사람이 멈춤 단추를 누르면 호출한다 */
    readonly onInterrupt: (interrupt: () => Promise<void>) => void;
    /** 백그라운드 작업 하나를 멈추는 손잡이를 넘겨받는다. 사이드 패널의 멈춤 단추가 호출한다 */
    readonly onStopTask?: (stop: (id: string) => Promise<boolean>) => void;
}

/**
 * 입력칸에서 선택한 것을 SDK 옵션으로 옮긴다.
 *
 * ⚠ 모델을 선택하지 않았으면 `KERNEL_MODEL`(없으면 Opus 5.5)을 쓴다. 선택한 모델은 키의 길에 맞는 이름으로 넘긴다.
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
 * 턴에 넘길 MCP 서버와 묻지 않을 도구 · 모델에게서 뺄 도구. 서버는 설치한 앱의 서버뿐이다(에이전트 정의는 서버를 적지 않는다, 2026-11-18).
 * 묻지 않을 도구 · 뺄 도구는 고용한 에이전트의 도구 권한(`definition`)과 조직의 상한(`apps`)을 함께 싣는다.
 *
 * ⚠ **`os` 서버는 여기 없다.** 실행기의 연결로 잇고(`linkedMcp`), 에이전트 정의나 앱이 같은 이름의 서버를 적으면 명세에서 뺀다(`turnSpec`). 그 이름은 커널이 쓴다.
 * ⚠ 작업 목록 도구는 늘 허용에 넣어 켜고, 세션 밖에서 살 수 없는 내장 도구는 늘 뺀다(`builtin-tools.ts`).
 */
export const toolOptions = (turn: Pick<RealTurn, "definition" | "apps" | "system">): { allowedTools: Array<string>; disallowedTools: Array<string>; mcpServers: Record<string, McpHttpServerConfig> } => ({
    allowedTools: [...(turn.definition?.allowedTools ?? []), ...(turn.apps?.allowedTools ?? []), ...(turn.system?.allowedTools ?? []), ...TASK_TOOLS],
    disallowedTools: [...(turn.definition?.disallowedTools ?? []), ...(turn.apps?.disallowedTools ?? []), ...OFF_BUILTINS],
    mcpServers: { ...(turn.apps?.servers ?? {}) },
});

/**
 * 턴에 넘길 SDK 의 스킬 필터. 그 자리에서 끈 스킬이 실렸을 때만 넘기고(`toggles.ts` 의 `withoutOffSkills`), 아니면 넘기지 않아 실린 앱의 스킬이 모두 보인다.
 *
 * ⚠ **빈 목록도 넘긴다.** 실린 스킬을 모두 껐을 때 필터를 빼면 끈 스킬이 다시 보이게 된다.
 */
export const skillOptions = (turn: Pick<RealTurn, "definition">): { skills?: Array<string> } =>
    turn.definition?.skills === undefined ? {} : { skills: [...turn.definition.skills] };

/**
 * 모델 입력의 글. 채널의 브리핑 → 같은 커넥터의 연결 목록(`app-turn.ts` 의 `note`) → 사람의 메시지 턴이다.
 *
 * ⚠ 둘 다 사람의 메시지 쪽에 붙어 캐시한 앞머리(시스템 · 도구)를 흔들지 않는다. `user.said` 에는 적지 않아 재생이 같은 말로 녹화를 찾는다.
 */
export const modelText = (said: string, briefing: string | undefined, note: string | undefined): string =>
    [briefing, note, said].filter((part): part is string => part !== undefined).join("\n\n");

/**
 * 모델 입력. 채널의 브리핑을 맨 앞에 붙이고, 사람의 메시지 · 발췌 · 첨부 · 앱의 문맥은 그 뒤에 그대로 선다. 그림은 작업 폴더에서 읽어 싣는다.
 */
const promptOf = (context: RunContext, turn: RealTurn): TurnSpec["prompt"] =>
{
    const said = withAppContext(composePrompt(context.prompt, turn.excerpts, turn.attachments), turn.apps?.context ?? []);

    return { text: modelText(said, turn.briefing, turn.apps?.note), images: imageBlocks(context.cwd, turn.attachments).map((image) => ({ type: image.type, source: { ...image.source } })) };
};

/**
 * 덧붙일 시스템 프롬프트: 에이전트 정의의 것 · 자리의 드라이브 안내 · 브라우저의 안내(13b). 브라우저의 안내는 브라우저가 있는 어댑터에서만 붙인다.
 * 없는 곳에서 안내하면 모델이 없는 도구를 호출한다.
 */
export const appendedPrompt = (definition: string | undefined, drive: string | undefined, browser: boolean, desktop = false): string =>
    [definition ?? "", drive ?? "", browser ? BROWSER_GUIDE : "", desktop ? DESKTOP_GUIDE : ""].filter((part) => part !== "").join("\n\n");

/**
 * 턴 명세를 조합한다(실행 구조 C-1). 입력칸의 선택한 것 · 에이전트 정의 · 설치한 앱 · 시스템 도구 · 예산 · 이어 갈 세션을 실행기가 받을 값 하나로 모은다.
 *
 * ⚠ 고용한 에이전트의 세션은 클로드 코드의 자동 메모리를 끈다. 메모리는 서버가 조합해 넣고 메모리 도구로 고친다(2026-11-06).
 * ⚠ 「항상 허용」의 규칙은 설정의 `permissions.allow` 로 싣는다(2026-11-11). 작업 폴더의 설정 파일은 읽지 않으므로 규칙이 가는 길은 이것뿐이다.
 */
export const turnSpec = (context: RunContext, config: KernelConfig, turn: RealTurn): TurnSpec =>
{
    const chosen = sdkOptions(config, turn.options);
    const definition = turn.definition;
    const { allowedTools, disallowedTools, mcpServers: direct } = toolOptions(turn);
    // ⚠ 대리 창구 뒤로 옮긴 서버는 주소와 머리를 창구의 것으로 바꾼다. 연결로 잇는 서버와 이름이 같은 서버는 싣지 않는다
    const linked = turn.system?.linked ?? [];
    const mcpServers = Object.fromEntries(Object.entries(behindProxy(direct, turn.proxy)).filter(([name]) => !linked.includes(name)));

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
            ...(turn.rules === undefined || turn.rules.allow.length === 0 ? {} : { permissions: { allow: [...turn.rules.allow] } }),
        },
        appendSystemPrompt: appendedPrompt(definition?.appendSystemPrompt, turn.drive?.guide, turn.browser === true, turn.desktop === true),
        allowedTools,
        disallowedTools,
        mcpServers: Object.fromEntries(Object.entries(mcpServers).map(([name, server]) => [name, {
            type: "http",
            url: server.url,
            ...(server.headers === undefined ? {} : { headers: server.headers }),
            ...(server.alwaysLoad === undefined ? {} : { alwaysLoad: server.alwaysLoad }),
        }])),
        ...(linked.length === 0 ? {} : { linkedMcp: [...linked] }),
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

const decodeEvent = Schema.decodeUnknownResult(SessionEvent);

/**
 * 실물 턴 하나. 서버가 명세를 조합해 실행기에 넘기고, 실행기가 보낸 메시지를 받은 차례대로 이벤트로 옮긴다(실행 구조 C-1).
 *
 * ⚠ **이벤트는 받은 차례대로 낸다.** 훅 · 승인의 질문은 받자마자 이벤트를 내고, 답은 따로 지어 보낸다. 승인을 기다리는 사이에도
 *    `PermissionRequest` 훅 같은 말이 오기 때문이다. 그래서 나누기 전과 이벤트의 턴이 같다(`real-order.test.ts`).
 * ⚠ 판정이 실패해도 답은 보내 실행기가 멈춰 서지 않게 한다. 도구를 쓰기 전의 훅은 묻기, 다른 훅은 빈 답, 승인은 거절이다.
 */
export const runReal = async (context: RunContext, config: KernelConfig, turn: RealTurn, host: RunnerHost = runnerHost(config)): Promise<SliceOutcome> =>
{
    const normalize = createNormalizer();
    const tasks = runningTasks();
    const stops = new Map<string, () => void>();
    // ⚠ 실행기에는 선택한 환경과 모델의 길만 넘긴다. 실행기 안의 모델이 셸로 환경을 읽을 수 있다(`runner/host.ts` 의 `runnerEnv`).
    //    `os` 서버는 키 없이 이 연결로 잇는다(`system-tools/link.ts`)
    const link: RunnerLink = host.open({ key: turn.seat ?? "session", ...(turn.computer === undefined ? {} : { computer: turn.computer }), ...(turn.secrets === undefined ? {} : { secrets: turn.secrets }), ...(turn.seed === undefined ? {} : { seed: turn.seed }) }, { ...runnerEnv(config.sdkEnv), ...modelEnvOf(config.sdkEnv, turn.proxy) });
    const systemLinks = new Map((turn.system?.linked ?? []).flatMap((server) =>
    {
        const opened = turn.system?.link?.((message) => link.send({ type: "mcp", server, message }));

        return opened === undefined ? [] : [[server, opened] as const];
    }));
    // ⚠ 조각을 멈추려고 실행기에 멈춤을 보냈는지. 멈춘 SDK 는 결과 대신 오류로 끝나므로(2026-11-07 실물) 그 오류는 실패가 아니다
    let interrupted = false;
    const watch = turn.slice === undefined ? undefined : sliceWatch(turn.slice, () =>
    {
        interrupted = true;
        link.send({ type: "interrupt" });
    });
    // ⚠ 멈추기로 한 뒤의 SDK 결과는 턴의 끝이 아니다. 비용만 옮겨 `turn.sliced` 에 싣는다
    let slicedCost = 0;
    let finished = false;
    let ended: { readonly error?: string } | undefined;
    // ⚠ 대화 기록의 쓰기는 받은 차례대로 하나씩 한다(`transcripts.ts`)
    let transcribed: Promise<unknown> = Promise.resolve();

    turn.onInterrupt(async () =>
    {
        link.send({ type: "interrupt" });
    });

    // ⚠ 이 턴이 아는 작업만 실행기에 넘긴다. 모르는 번호를 넘기면 SDK 가 거절할 때까지 기다려야 한다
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

    link.send({ type: "start", spec: turnSpec(context, config, { ...turn, ...(host.browser === undefined ? {} : { browser: true }), ...(host.desktop === true ? { desktop: true } : {}) }) });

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
                            // ⚠ 멈춘 뒤에 온 끝은 멈춤 때문에 끝난 것만 삼킨다. 잘 끝난 결과(`success`)는 멈춤보다 먼저 끝난 턴이라 그대로 낸다.
                            //    비용은 흐름의 누계라 마지막 것을 싣는다
                            if (watch?.stopping === true && !finished && (event.kind === "session.failed" || (event.kind === "session.finished" && event.subtype !== "success")))
                            {
                                slicedCost = event.kind === "session.finished" ? event.costUsd : slicedCost;
                                continue;
                            }

                            finished = finished || event.kind === "session.finished";
                            context.emit(event, message.message);
                        }
                    }
                    break;
                case "hook":
                {
                    context.emit({ kind: "hook", name: message.name, input: message.input });

                    const call = toolCallOf(message.input);
                    const sliced = watch?.hook(message.name, call === undefined ? undefined : { toolUseId: call.toolUseId, toolName: call.toolName });

                    // ⚠ 마감 뒤에 새 도구를 열려 하면 판정 없이 거절하고 멈춘다. 그 호출은 창구에 적지 않으므로 창구가 받지 않는다
                    if (sliced?.output !== undefined)
                    {
                        link.send({ type: "hook.answer", id: message.id, output: sliced.output, measure: false });
                        watch?.stop();
                        break;
                    }

                    // ⚠ 훅의 답은 창구의 DB 에 호출을 적은 뒤에 보낸다. 클로드 코드는 답을 받고 곧바로 창구를 호출한다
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
                            const allows = decision !== undefined && "permissionDecision" in decision && decision.permissionDecision === "allow";
                            // ⚠ 훅이 허용하지 않은 쓰기 도구는 「승인 요청」 방식이면 SDK 가 물을 것이라 처음부터 붙든다(`holdsUntilAnswered`)
                            const holds = !allows && call !== undefined && holdsUntilAnswered(turn, call.toolName);

                            await noteSystemCall(turn, message.name, message.input, asks || holds);
                            link.send({ type: "hook.answer", id: message.id, output: answer.output, measure: answer.measure });

                            // ⚠ 마감 뒤에 도구 하나가 끝났으면 그 답을 보낸 뒤에 멈춘다
                            if (sliced?.stop === true)
                            {
                                watch?.stop();
                            }
                        });
                    break;
                }
                case "permission":
                {
                    const held = settled(turn.system?.hold?.(message.toolUseId), `hold ${message.toolUseId}`);

                    void permissionAnswer(context, turn, message, watch)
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
                // ⚠ 연결로 잇는 서버의 말만 받는다. 모르는 이름은 버린다
                case "mcp":
                    systemLinks.get(message.server)?.deliver(message.message);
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
        watch?.dispose();
        link.close();
        await Promise.all([...systemLinks].map(([server, opened]) => opened.close().catch((error: unknown) => console.warn(`[kernel] 연결로 잇는 MCP 서버를 닫지 못했어요(${server})`, error))));
    }

    const outcome = watch?.outcome();

    // ⚠ 실행기가 오류로 끝났으면 끊긴 조각이 아니라 실패다. 다음 조각이 같은 오류를 되풀이하지 않게 한다. 다만 조각을 멈추려고 멈춤을 보낸 뒤의 오류는
    //    멈춤 때문이라 끊긴 조각이다(실물에서 SDK 가 「returned an error result: [ede_diagnostic] result_type=user」로 던졌다)
    if (outcome?.kind === "sliced" && !finished && !context.signal.aborted && (ended?.error === undefined || interrupted))
    {
        context.emit({ kind: "turn.sliced", reason: outcome.reason, retry: outcome.retry.map((call) => call.toolUseId), cut: outcome.cut.map((call) => call.toolUseId), costUsd: slicedCost });

        return outcome;
    }

    if (!finished && !context.signal.aborted)
    {
        context.emit({ kind: "session.failed", message: ended === undefined ? "실행기가 끝을 알리지 않고 닫혔어요." : ended.error ?? "SDK 가 결과 없이 끝났어요." });
    }

    return { kind: "finished" };
};
