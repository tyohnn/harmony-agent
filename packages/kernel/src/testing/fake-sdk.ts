import type { HookInput, Options, PermissionResult, PermissionUpdate, SDKControlGetContextUsageResponse, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { RecordingEntry } from "@os-playground/session";

import type { SdkQuery, SdkSession } from "../runner/sdk";

/**
 * 모델 없이 실행되는 가짜 SDK. 녹화의 SDK 메시지 · 훅 · 승인을 그 차례대로 `query()` 의 흐름과 콜백으로 다시 낸다.
 *
 * ⚠ **실물 턴의 경로(조합 · 실행기 · 이벤트)를 테스트한다.** 녹화 재생(`replay.ts`)은 이벤트를 그대로 내고, 이것은 SDK 대신 앉아
 *    커널의 실물 경로가 그 녹화와 같은 이벤트를 같은 차례로 내는지 확인한다(실행기를 나누기 전과 후가 같아야 한다).
 * ⚠ 승인은 기다리지 않고 연다. 녹화에서 SDK 가 승인을 묻는 사이에 `PermissionRequest` 훅이 실행됐으므로, 승인의 답은 그 밖의 다음
 *    훅이나 메시지 앞에서 받는다.
 */
export type FakeStep =
    | { readonly kind: "message"; readonly message: SDKMessage }
    | { readonly kind: "hook"; readonly input: HookInput }
    /** 승인의 질문. `suggestions` 는 SDK 가 「항상 허용」으로 제안하는 규칙이고, 없으면 제안 없이 묻는다 */
    | { readonly kind: "permission"; readonly toolName: string; readonly toolUseId: string; readonly input: Record<string, unknown>; readonly suggestions?: ReadonlyArray<PermissionUpdate> }
    /** SDK 의 흐름이 이 오류로 던지며 끝난다. 멈춘 뒤의 SDK 가 결과 대신 이렇게 끝난다(2026-11-07 실물) */
    | { readonly kind: "throw"; readonly message: string };

export interface FakeSdk
{
    readonly sdk: SdkQuery;
    /** 넘겨받은 옵션. 턴마다 하나씩 쌓인다 */
    readonly options: Array<Options>;
    /** 훅마다 커널이 돌려준 답 */
    readonly hookOutputs: Array<{ readonly name: string; readonly output: unknown }>;
    readonly permissions: Array<PermissionResult>;
    readonly interrupted: { count: number };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const isSdkMessage = (value: unknown): value is SDKMessage => isRecord(value) && typeof value.type === "string";

const isHookInput = (value: unknown): value is HookInput => isRecord(value) && typeof value.hook_event_name === "string";

/** 녹화의 줄을 가짜 SDK 의 차례로 옮긴다. 이벤트를 낸 SDK 메시지 · 훅의 입력 · 승인의 질문만 옮기고 커널이 낸 이벤트는 버린다 */
export const stepsOf = (entries: ReadonlyArray<RecordingEntry>): ReadonlyArray<FakeStep> =>
    entries.flatMap((entry): ReadonlyArray<FakeStep> =>
    {
        const event = entry.event;

        if (event.kind === "hook")
        {
            return isHookInput(event.input) ? [{ kind: "hook", input: event.input }] : [];
        }

        if (event.kind === "permission.asked")
        {
            return [{ kind: "permission", toolName: event.toolName, toolUseId: event.toolUseId, input: isRecord(event.input) ? event.input : {} }];
        }

        return event.kind !== "context.usage" && isSdkMessage(entry.raw) ? [{ kind: "message", message: entry.raw }] : [];
    });

const toolUseIdOf = (input: HookInput): string | undefined => ("tool_use_id" in input && typeof input.tool_use_id === "string" ? input.tool_use_id : undefined);

/** 턴마다 같은 녹화를 다시 낸다. `usage` 를 주면 턴 끝에 문맥을 물을 때 그것을 돌려준다 */
export const fakeSdk = (steps: ReadonlyArray<FakeStep>, usage?: SDKControlGetContextUsageResponse): FakeSdk =>
{
    const options: Array<Options> = [];
    const hookOutputs: Array<{ readonly name: string; readonly output: unknown }> = [];
    const permissions: Array<PermissionResult> = [];
    const interrupted = { count: 0 };

    const sdk: SdkQuery = (params: { readonly prompt: string | AsyncIterable<SDKUserMessage>; readonly options: Options }): SdkSession =>
    {
        const given = params.options;
        const signal = new AbortController().signal;

        options.push(given);

        const run = async function* (): AsyncGenerator<SDKMessage>
        {
            const pending: Array<Promise<void>> = [];

            for (const step of steps)
            {
                if (step.kind === "hook")
                {
                    // ⚠ 승인을 묻는 사이에 실행되는 훅은 `PermissionRequest` 뿐이다. 다른 훅은 도구가 실행된 뒤라 승인의 답을 먼저 받는다
                    if (step.input.hook_event_name !== "PermissionRequest")
                    {
                        await Promise.all(pending.splice(0));
                    }

                    for (const matcher of given.hooks?.[step.input.hook_event_name] ?? [])
                    {
                        for (const hook of matcher.hooks)
                        {
                            hookOutputs.push({ name: step.input.hook_event_name, output: await hook(step.input, toolUseIdOf(step.input), { signal }) });
                        }
                    }

                    continue;
                }

                if (step.kind === "throw")
                {
                    await Promise.all(pending.splice(0));

                    throw new Error(step.message);
                }

                if (step.kind === "permission")
                {
                    const ask = given.canUseTool;

                    if (ask !== undefined)
                    {
                        pending.push(ask(step.toolName, step.input, { signal, toolUseID: step.toolUseId, requestId: `fake-${step.toolUseId}`, suggestions: [...(step.suggestions ?? [])] }).then((result) =>
                        {
                            if (result !== null)
                            {
                                permissions.push(result);
                            }
                        }));
                    }

                    continue;
                }

                await Promise.all(pending.splice(0));

                yield step.message;
            }

            await Promise.all(pending.splice(0));
        };

        return Object.assign(run(), {
            interrupt: async (): Promise<undefined> =>
            {
                interrupted.count += 1;

                return undefined;
            },
            stopTask: async (): Promise<void> => undefined,
            getContextUsage: async (): Promise<SDKControlGetContextUsageResponse> =>
            {
                if (usage === undefined)
                {
                    throw new Error("문맥을 측정하지 않는 가짜 SDK 예요.");
                }

                return usage;
            },
        });
    };

    return { sdk, options, hookOutputs, permissions, interrupted };
};
