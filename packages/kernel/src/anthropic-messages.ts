import { Schema } from "effect";

import type { KernelEnv } from "./config";

/**
 * 세션 밖에서 모델을 한 번 호출하는 길(정리기 · 스킬 리뷰어). Messages API 를 바로 호출하고(새 의존 없이 `fetch`), 답은 도구 하나를 꼭 호출하게 해(`tool_choice`) 꼴을 받는다.
 *
 * ⚠ **키는 세션과 같은 길이다**(`config.ts` 의 `sdkEnv`): Console 키면 Anthropic API, 없고 게이트웨이 키가 있으면 Vercel AI Gateway 를 지난다.
 * ⚠ 테스트는 모델을 호출하지 않는다. 가짜 `fetch` 로 보낸 요청의 꼴과 답을 읽는 경로만 검증한다.
 */
const API_VERSION = "2023-06-01";

export interface MessagesRoute
{
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly model: string;
}

/** 키의 길과 모델. `override` 는 모델을 바꾸는 환경 변수의 값이다. 키가 없으면 `undefined` 다 */
export const messagesRoute = (env: KernelEnv, override: string | undefined, models: { readonly anthropic: string; readonly gateway: string }): MessagesRoute | undefined =>
{
    const model = (override ?? "") === "" ? undefined : override;
    const base = (env.sdkEnv.ANTHROPIC_BASE_URL ?? "") === "" ? "https://api.anthropic.com" : (env.sdkEnv.ANTHROPIC_BASE_URL ?? "");

    switch (env.route)
    {
        case "anthropic":
            return { url: `${base}/v1/messages`, headers: { "x-api-key": env.sdkEnv.ANTHROPIC_API_KEY ?? "" }, model: model ?? models.anthropic };
        case "gateway":
            return { url: `${base}/v1/messages`, headers: { authorization: `Bearer ${env.sdkEnv.ANTHROPIC_AUTH_TOKEN ?? ""}` }, model: model ?? models.gateway };
        case "none":
            return undefined;
    }
};

/** 모델에 닿지 못했다(네트워크 · 4xx · 5xx). 답의 꼴이 틀린 것과 달리 다음에 다시 하면 될 수 있다 */
export class ModelUnavailableError extends Error
{
    override readonly name = "ModelUnavailableError";
}

const ToolUse = Schema.Struct({ content: Schema.Array(Schema.Struct({ type: Schema.String, name: Schema.optionalKey(Schema.String), input: Schema.optionalKey(Schema.Unknown) })) });

/** 도구 하나를 꼭 호출하게 하고 그 입력을 돌려준다. `who` 는 오류에 붙이는 이름(정리기 · 리뷰어)이다 */
export const callTool = async (input: {
    readonly route: MessagesRoute;
    readonly system: string;
    readonly tool: { readonly name: string };
    readonly tools: ReadonlyArray<object>;
    readonly prompt: string;
    readonly fetcher: typeof fetch;
    readonly who: string;
    readonly maxTokens?: number;
}): Promise<unknown> =>
{
    const response = await input.fetcher(input.route.url, {
        method: "POST",
        headers: { "content-type": "application/json", "anthropic-version": API_VERSION, ...input.route.headers },
        body: JSON.stringify({ model: input.route.model, max_tokens: input.maxTokens ?? 4096, system: input.system, messages: [{ role: "user", content: input.prompt }], tools: input.tools, tool_choice: { type: "tool", name: input.tool.name } }),
    }).catch((error: unknown) =>
    {
        throw new ModelUnavailableError(`${input.who}의 모델에 닿지 못했어요: ${error instanceof Error ? error.message : String(error)}`);
    });

    if (!response.ok)
    {
        throw new ModelUnavailableError(`${input.who}의 모델이 ${response.status} 로 답했어요`);
    }

    const body = Schema.decodeUnknownSync(ToolUse)(await response.json());
    const used = body.content.find((part) => part.type === "tool_use" && part.name === input.tool.name);

    if (used === undefined)
    {
        throw new Error(`${input.who}의 모델이 도구를 호출하지 않았어요`);
    }

    return used.input;
};

/**
 * 자료의 텍스트가 울타리를 닫지 못하게 한다. 그 태그를 여닫는 꼴(`</file >` · `< /file` · `</file\n>` 따위)의 `<` 를 모두 `‹` 로 바꾼다
 */
export const fenced = (text: string, tag: string): string => text.replace(new RegExp(`<(?=\\s*/?\\s*${tag}(?![\\w-]))`, "giu"), "‹");

/** 울타리의 속성 값. 따옴표 · 꺾쇠 · `&` 를 풀어 태그를 닫지 못하게 한다 */
export const attribute = (value: string): string => value.replace(/&/gu, "&amp;").replace(/"/gu, "&quot;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
