import { randomUUID } from "node:crypto";

import { HOOK_EVENTS, type HookCallbackMatcher, type HookEvent, type Options, type PermissionResult, type PermissionUpdate, type SDKControlGetContextUsageResponse, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

import { contextUsageEvent, measureContext } from "../context-usage";
import { pullDrive, pushDrive } from "./drive";
import { linkedMcp } from "./link-mcp";
import type { SdkQuery, SdkSession } from "./sdk";
import type { TurnSpec } from "./spec";
import { transcriptLink } from "./transcript";
import type { DrivePull, DriveSaved, FromRunner, HookOutput, PermissionAnswer, ToRunner } from "./wire";
import { errorText } from "../failure";

/**
 * 실행기의 몸통(실행 구조 C-1). 턴 명세 하나로 SDK 의 `query()` 를 열고, 흐름과 콜백을 연결의 말로 옮긴다.
 *
 * ⚠ **판정하지 않는다.** 훅과 승인은 서버에 묻고 받은 답을 SDK 에 돌려준다. 실행기가 스스로 하는 것은 디스크 위의 일(SDK 가 도구를
 *    실행한다)과 문맥 측정(SDK 의 핸들이 실행기에만 있다)뿐이다. 「항상 허용」의 제안도 질문에 담아 서버로 보내고, 무엇을 DB 에 적을지는 서버가 정한다.
 * ⚠ 턴 하나가 끝나면 `end` 를 보내고 끝난다. 실행기 프로세스는 턴마다 새로 실행된다(`local.ts`).
 * ⚠ **명세에 드라이브가 있으면 SDK 를 열기 전에 받고, `end` 를 보내기 전에 올린다**(실행 구조 C-3, `drive.ts`). 멈춘 턴도 올린다. 맞추기가 실패해도
 *    턴은 실행된다(드라이브 없이).
 */

/**
 * 훅은 SDK 가 아는 것을 모두 듣는다.
 *
 * ⚠ **목록을 손으로 적지 않고 SDK 의 `HOOK_EVENTS` 에서 읽는다.** SDK 의 버전을 올려 훅이 늘어도 빠지지 않는다.
 * ⚠ **빼는 것은 훅이 기본 동작을 대신하는 둘뿐이다.** `WorktreeCreate` 는 훅이 작업 트리의 경로(`worktreePath`)를 돌려줘야 하고,
 *    `WorktreeRemove` 는 훅이 삭제하는 일을 맡는다. 빈 답을 돌려주면 작업 트리가 서지 않는다. `PermissionRequest` ·
 *    `Elicitation` · `Setup` 은 결정 칸이 모두 선택이라 빈 답이면 결정을 내리지 않고, 승인은 그대로 `canUseTool` 로 간다.
 */
export const REPLACING: ReadonlySet<HookEvent> = new Set(["WorktreeCreate", "WorktreeRemove"]);

export const OBSERVED: ReadonlyArray<HookEvent> = HOOK_EVENTS.filter((name) => !REPLACING.has(name));

/**
 * SDK 가 디스크에서 읽는 설정의 위치. 하나도 읽지 않는다(2026-11-11,
 * `docs/decisions/2026-11-11-턴은-작업-폴더의-설정을-읽지-않고-항상-허용은-DB에-자리와-사람마다-둔다.md`).
 *
 * ⚠ **작업 폴더의 `CLAUDE.md` · `.claude/settings.json` · `.claude/settings.local.json` 을 읽지 않는다.** 작업 폴더는 에이전트가 쓰는 곳이라서, 읽으면
 *    에이전트나 받아 온 저장소가 적은 내용이 다음 턴의 지침과 허용 규칙이 된다. 설정은 서버가 조합한 명세의 것(`optionsOf` 의 `settings`)만 쓴다.
 * ⚠ 「항상 허용」의 규칙도 그 파일에 두지 않는다. 서버가 DB 에 적고 명세의 `settings.permissions.allow` 로 담는다(`../permission-rules.ts`).
 * ⚠ 사람의 `~/.claude` 설정(`user`)도 읽지 않는다.
 */
export const SETTING_SOURCES: NonNullable<Options["settingSources"]> = [];

/** 드라이브 맞추기의 답을 기다리는 상한 */
const DRIVE_WAIT_MS = 120_000;

/** 실행기가 서버와 주고받는 핸들. 서버의 말은 `deliver` 로 넣는다 */
export interface RunnerTurn
{
    readonly deliver: (message: ToRunner) => void;
    readonly done: Promise<void>;
}

/** 그림이 있으면 SDK 의 흐름 입력(메시지 하나)으로, 없으면 텍스트 그대로 넘긴다 */
const promptOf = (spec: TurnSpec): string | AsyncIterable<SDKUserMessage> =>
{
    if (spec.prompt.images.length === 0)
    {
        return spec.prompt.text;
    }

    const message: SDKUserMessage = {
        type: "user",
        message: { role: "user", content: [...spec.prompt.images.map((image) => ({ type: image.type, source: { ...image.source } })), { type: "text", text: spec.prompt.text }] },
        parent_tool_use_id: null,
        origin: { kind: "human" },
    };

    return (async function* single(): AsyncGenerator<SDKUserMessage>
    {
        yield message;
    })();
};

/** 명세를 SDK 의 옵션으로 옮긴다. 훅 · 승인 · 환경은 실행기가 붙인다 */
export const optionsOf = (spec: TurnSpec): Options =>
{
    const settings = {
        ...(spec.settings.ultracode === undefined ? {} : { ultracode: spec.settings.ultracode }),
        ...(spec.settings.hooks === undefined ? {} : { hooks: Object.fromEntries(Object.entries(spec.settings.hooks).map(([name, matchers]) => [name, matchers.map((matcher) => ({ hooks: matcher.hooks.map((hook) => ({ ...hook })) }))])) }),
        ...(spec.settings.autoMemoryEnabled === undefined ? {} : { autoMemoryEnabled: spec.settings.autoMemoryEnabled }),
        ...(spec.settings.autoDreamEnabled === undefined ? {} : { autoDreamEnabled: spec.settings.autoDreamEnabled }),
        ...(spec.settings.permissions === undefined ? {} : { permissions: { allow: [...spec.settings.permissions.allow] } }),
    };

    return {
        cwd: spec.cwd,
        model: spec.model,
        effort: spec.effort,
        permissionMode: spec.permissionMode,
        ...(spec.permissionMode === "bypassPermissions" ? { allowDangerouslySkipPermissions: true } : {}),
        ...(Object.keys(settings).length === 0 ? {} : { settings }),
        systemPrompt: { type: "preset", preset: "claude_code", ...(spec.appendSystemPrompt === "" ? {} : { append: spec.appendSystemPrompt }) },
        ...(spec.allowedTools.length === 0 ? {} : { allowedTools: [...spec.allowedTools] }),
        ...(spec.disallowedTools.length === 0 ? {} : { disallowedTools: [...spec.disallowedTools] }),
        ...(Object.keys(spec.mcpServers).length === 0 ? {} : { mcpServers: Object.fromEntries(Object.entries(spec.mcpServers).map(([name, server]) => [name, { ...server, ...(server.headers === undefined ? {} : { headers: { ...server.headers } }) }])) }),
        ...(spec.plugins.length === 0 ? {} : { plugins: spec.plugins.map((plugin) => ({ ...plugin })) }),
        ...(spec.skills === undefined ? {} : { skills: [...spec.skills] }),
        ...(spec.maxBudgetUsd === undefined ? {} : { maxBudgetUsd: spec.maxBudgetUsd }),
        settingSources: [...SETTING_SOURCES],
        includePartialMessages: true,
        // 하위 에이전트의 텍스트도 받는다. 끄면 SDK 는 하위 에이전트의 도구 호출과 결과만 보내 그 에이전트의 페이지에 답이 서지 않는다
        forwardSubagentText: true,
        ...(spec.resume === undefined ? {} : { resume: spec.resume }),
        ...(spec.drive === undefined ? {} : { additionalDirectories: [spec.drive.root] }),
    };
};

/**
 * 「항상 허용」으로 그 턴 안에 더할 허용. 서버가 승인 카드에 보인 규칙만 그 턴 안에서만 쓰이는 위치(`session`)로 더한다.
 *
 * ⚠ **SDK 의 제안을 그대로 돌려주지 않는다.** 제안에는 카드에 보이지 않은 폴더 더하기 · 권한 방식 바꾸기 · 다른 도구의 규칙이 섞여 올 수 있다(2026-11-11).
 * ⚠ **작업 폴더의 설정 파일에 적게 두지 않는다.** 다음 턴은 그 파일을 읽지 않고, 다음 턴에도 쓰일 규칙은 서버가 DB 에 적어 명세에 담는다
 *    (`../permission-rules.ts`).
 */
export const inTurnOnly = (rules: ReadonlyArray<{ readonly toolName: string; readonly ruleContent?: string }>): Array<PermissionUpdate> =>
    rules.length === 0 ? [] : [{ type: "addRules", rules: rules.map((rule) => ({ ...rule })), behavior: "allow", destination: "session" }];

/** 서버의 승인 답을 SDK 의 답으로 옮긴다. 넣은 값은 실행기가 들고 있던 것이다 */
const permissionResult = (answer: PermissionAnswer, input: Record<string, unknown>): PermissionResult =>
    answer.behavior === "allow"
        ? { behavior: "allow", updatedInput: answer.answers === undefined ? input : { ...input, answers: answer.answers }, ...(answer.keepRules && answer.rules !== undefined && answer.rules.length > 0 ? { updatedPermissions: inTurnOnly(answer.rules) } : {}) }
        : { behavior: "deny", message: answer.message, ...(answer.interrupt === true ? { interrupt: true } : {}) };

/**
 * 턴 하나를 실행한다. `send` 로 서버에 말하고, 서버의 말은 돌려준 `deliver` 로 받는다.
 *
 * ⚠ 환경(`env`)은 실행한 쪽이 준다. 자식 프로세스면 그 프로세스의 환경이고, 비밀은 명세에 담지 않는다.
 */
export const executeTurn = (spec: TurnSpec, env: Readonly<Record<string, string | undefined>>, send: (message: FromRunner) => void, sdk: SdkQuery): RunnerTurn =>
{
    const hookAnswers = new Map<string, (answer: { readonly output: HookOutput; readonly measure: boolean }) => void>();
    const permissionAnswers = new Map<string, (answer: PermissionAnswer) => void>();
    const pendingStops: Array<{ readonly id: string; readonly taskId: string }> = [];
    let session: SdkSession | undefined;
    let interrupted = false;
    let measured: SDKControlGetContextUsageResponse | undefined;
    const driveAnswers: { pull?: (answer: DrivePull | undefined) => void; saved?: (answer: DriveSaved | undefined) => void } = {};
    // ⚠ 대화 기록은 명세가 켤 때만 서버의 DB 에 옮겨 적는다(`transcript.ts`). 끄면 지금처럼 디스크에만 남는다
    const transcripts = spec.transcripts === true ? transcriptLink(send, env, randomUUID) : undefined;
    // ⚠ 연결로 잇는 MCP 서버(`os`)는 키 없이 이 연결로 오간다(`link-mcp.ts`). 명세의 HTTP 서버와 이름이 겹치면 이쪽이 이긴다
    const linked = linkedMcp(spec.linkedMcp ?? [], send);

    /** 드라이브 맞추기의 질문 하나. 서버가 답하지 않으면 2분 뒤 답 없이 끝난다(맞추기를 건너뛴다) */
    const askDrive = <A>(message: FromRunner, hold: (resolve: (answer: A | undefined) => void) => void): Promise<A | undefined> =>
        new Promise<A | undefined>((resolve) =>
        {
            const timer = setTimeout(() => resolve(undefined), DRIVE_WAIT_MS);

            hold((answer) =>
            {
                clearTimeout(timer);
                resolve(answer);
            });
            send(message);
        });

    const syncDrive = async (phase: "pull" | "push"): Promise<void> =>
    {
        const drive = spec.drive;

        if (drive === undefined || (phase === "pull" && interrupted))
        {
            return;
        }

        try
        {
            await (phase === "pull"
                ? pullDrive(drive, (files) => askDrive<DrivePull>({ type: "drive.have", files: [...files] }, (resolve) =>
                {
                    driveAnswers.pull = resolve;
                }))
                : pushDrive(drive, (files) => askDrive<DriveSaved>({ type: "drive.changed", files: [...files] }, (resolve) =>
                {
                    driveAnswers.saved = resolve;
                })));
        }
        catch (error)
        {
            console.error(`[runner] 드라이브를 맞추지 못했어요(${phase}): ${errorText(error)}`);
        }
    };

    const stopTask = (id: string, taskId: string): void =>
    {
        if (session === undefined)
        {
            pendingStops.push({ id, taskId });

            return;
        }

        void session.stopTask(taskId).catch(() => undefined).finally(() => send({ type: "task.stopped", id }));
    };

    const deliver = (message: ToRunner): void =>
    {
        switch (message.type)
        {
            case "hook.answer":
                hookAnswers.get(message.id)?.({ output: message.output, measure: message.measure });
                hookAnswers.delete(message.id);
                break;
            case "permission.answer":
                permissionAnswers.get(message.id)?.(message.answer);
                permissionAnswers.delete(message.id);
                break;
            case "interrupt":
                interrupted = true;
                void session?.interrupt().catch(() => undefined);
                // ⚠ 받는 중에 멈추면 받기를 그만두고 턴을 끝낸다. 올리기는 멈춘 턴도 끝까지 한다
                driveAnswers.pull?.(undefined);
                break;
            case "drive.pull":
                driveAnswers.pull?.(message);
                driveAnswers.pull = undefined;
                break;
            case "drive.saved":
                driveAnswers.saved?.(message);
                driveAnswers.saved = undefined;
                break;
            case "stop-task":
                stopTask(message.id, message.taskId);
                break;
            case "transcript.saved":
                transcripts?.settle(message.id, message.ok);
                break;
            case "transcript.loaded":
                transcripts?.settle(message.id, message.entries === null && message.legacy === true ? "legacy" : message.entries);
                break;
            case "mcp":
                linked.deliver(message.server, message.message);
                break;
            case "start":
                break;
        }
    };

    const hooks = Object.fromEntries(OBSERVED.map((name): [HookEvent, HookCallbackMatcher[]] => [name, [{
        hooks: [async (input) =>
        {
            const id = randomUUID();
            const answer = await new Promise<{ readonly output: HookOutput; readonly measure: boolean }>((resolve) =>
            {
                hookAnswers.set(id, resolve);
                send({ type: "hook", id, name, input });
            });

            // ⚠ 턴 끝의 문맥은 Stop 훅이 실행되는 동안 측정한다. 결과를 받은 뒤에 물으면 SDK 가 입력을 닫아 실패할 때가 있다(`context-usage.ts`)
            if (answer.measure && !interrupted && session !== undefined)
            {
                measured = await measureContext(session);
            }

            return { ...answer.output };
        }],
    }]]));

    const run = async (): Promise<void> =>
    {
        // ⚠ 드라이브가 없으면 기다리지 않는다. SDK 를 연 핸들이 바로 서야 곧바로 온 멈춤을 받는다
        if (spec.drive !== undefined)
        {
            await syncDrive("pull");
        }

        const abortController = new AbortController();
        const options = optionsOf(spec);
        const mcpServers = { ...(options.mcpServers ?? {}), ...linked.servers };
        const opened = sdk({
            prompt: promptOf(spec),
            options: {
                ...options,
                ...(Object.keys(mcpServers).length === 0 ? {} : { mcpServers }),
                ...(transcripts === undefined ? {} : { sessionStore: transcripts.store }),
                env: { ...env },
                abortController,
                hooks,
                canUseTool: async (toolName, input, options): Promise<PermissionResult> =>
                {
                    const id = randomUUID();
                    const suggestions = options.suggestions ?? [];
                    const answer = await new Promise<PermissionAnswer>((resolve) =>
                    {
                        permissionAnswers.set(id, resolve);
                        send({ type: "permission", id, toolName, toolUseId: options.toolUseID, input, canAlwaysAllow: suggestions.length > 0, ...(suggestions.length === 0 ? {} : { suggestions }) });
                    });

                    return permissionResult(answer, input);
                },
            },
        });

        session = opened;

        // ⚠ 받는 동안 온 멈춤은 연 SDK 에 바로 넘긴다
        if (interrupted)
        {
            void opened.interrupt().catch(() => undefined);
        }

        for (const waiting of pendingStops.splice(0))
        {
            stopTask(waiting.id, waiting.taskId);
        }

        try
        {
            for await (const message of opened)
            {
                send({ type: "message", message });

                if (message.type === "result" && !interrupted)
                {
                    const usage = measured ?? await measureContext(opened);

                    measured = undefined;

                    if (usage !== undefined)
                    {
                        send({ type: "context", event: contextUsageEvent(usage), usage });
                    }
                }
            }

            await syncDrive("push");
            send({ type: "end" });
        }
        catch (error)
        {
            await syncDrive("push");
            send({ type: "end", error: errorText(error) });
        }
    };

    return { deliver, done: run() };
};
