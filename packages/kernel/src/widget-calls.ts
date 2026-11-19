import type { Progress } from "@modelcontextprotocol/client";
import { callHints, fileParamsOf, SESSION_META, userLocationOf } from "@os-playground/apps";

import { listAllResources, listAllTemplates, listAllTools, widgetTools } from "./app-catalog";
import { toolFilterOf } from "./app-tool-filter";
import { resolveToolFiles } from "./app-files";
import { callAppTool, failureOf, getApp, withClient, type AppResult } from "./apps";
import { personOf, type KernelConfig } from "./config";
import { pseudonymDigest } from "./developer";
import { sessionAppConfig } from "./session-spec";
import { widgetGrant } from "./widgets";

/**
 * 화면이 앱 서버에 묻는 일(7b): 도구 호출하기와 목록 읽기. 창의 API(`/api/apps/[id]/tools` · `…/lists`)가 여기로 넘긴다.
 *
 * ⚠ **화면이 호출한 도구에는 ChatGPT 가 싣는 힌트(`openai/locale` · `openai/userAgent`)를 `_meta` 에 싣는다.** 앱 서버는 이 값을
 *    표시 형식에만 쓰고 판정에 쓰지 않는다(OpenAI 문서). 모델이 호출한 도구는 SDK 가 앱 서버를 바로 호출해서 `_meta` 를 더할 수 없다.
 * ⚠ **가명 · 세션 · 지역의 힌트도 싣는다**(`openai/subject` · `openai/organization` · `openai/session` · `openai/userLocation`). 가명은 개발자
 *    기록과 같은 다이제스트(`pseudonymDigest`)라 앱마다 다르고, 지역은 좌표 없이 사람의 시간대와 locale 의 나라뿐이다. 모두 힌트이고 이 창도
 *    앱도 판정에 쓰지 않는다. 모델이 호출한 도구에는 같은 이유로 싣지 못한다.
 * ⚠ 파일 칸(`openai/fileParams`)은 세션의 파일로 다시 채운다. 화면이 넣은 `download_url` 은 버린다(`app-files.ts`).
 * ⚠ 화면의 `tools/list` 에는 화면이 호출할 수 있는 도구만 돌려준다. 여러 쪽은 호스트가 모두 읽어 한 번에 준다.
 * ⚠ 세션에서 호출한 화면은 그 세션이 실행되는 환경의 「앱 자격 증명」을 따른다(`withSessionCredentials`). 빠진 지켜지는 앱은 연결부터 하라는 답이다.
 * ⚠ 세션의 앱은 그 세션의 실행 주체만 부른다(`sessionAppConfig`, 2026-11-18). 보기만 하는 사람이 부르면 `view-only` 다.
 */
export interface WidgetCall
{
    readonly sessionId?: string;
    readonly locale?: string;
    readonly userAgent?: string;
    /** 사람의 브라우저 시간대(IANA). `openai/userLocation` 의 `timezone` 이 된다 */
    readonly timeZone?: string;
    readonly signal?: AbortSignal;
    readonly onProgress?: (progress: Progress) => void;
}

export const callWidgetTool = async (appId: string, name: string, args: Readonly<Record<string, unknown>>, call: WidgetCall, config: KernelConfig): Promise<AppResult<unknown>> =>
{
    // ⚠ 볼 수 없는 세션이면 `forbidden`, 보기만 하는 세션(실행 주체가 호출한 사람이 아니다)이면 `view-only` 다. 그 세션의 자격 증명으로 앱을 호출하지 않는다
    const session = call.sessionId === undefined ? undefined : await sessionAppConfig(call.sessionId, config);

    if (session !== undefined && !session.ok)
    {
        return { ok: false, reason: session.reason };
    }

    const grant = call.sessionId === undefined ? undefined : await widgetGrant(appId, call.sessionId, config);
    const digest = pseudonymDigest(config.tenantId, appId);
    const person = personOf(config);
    const location = userLocationOf(call.locale, call.timeZone);
    const meta = {
        ...(grant === undefined ? {} : { [SESSION_META]: grant }),
        ...(call.locale === undefined ? {} : { "openai/locale": call.locale }),
        ...(call.userAgent === undefined ? {} : { "openai/userAgent": call.userAgent }),
        ...callHints({
            ...(person === undefined ? {} : { subject: digest("person", person.userId).slice(0, 32) }),
            organization: digest("organization", config.tenantId).slice(0, 32),
            ...(call.sessionId === undefined ? {} : { session: digest("session", call.sessionId).slice(0, 32) }),
            ...(location === undefined ? {} : { userLocation: location }),
        }),
    };
    const sessionId = grant?.id;
    const scoped = session === undefined ? config : session.config;

    return callAppTool(appId, name, args, meta, scoped, {
        ...(call.signal === undefined ? {} : { signal: call.signal }),
        ...(call.onProgress === undefined ? {} : { onProgress: call.onProgress }),
        // ⚠ 세션이 없으면 파일 칸을 채울 수 없다. 파일 칸이 없는 도구만 그대로 호출한다
        prepare: async (toolMeta, given) => (sessionId !== undefined ? resolveToolFiles(sessionId, toolMeta, given, config) : fileParamsOf(toolMeta).length === 0 ? given : undefined),
    });
};

export type WidgetList = "tools" | "resources" | "templates";

/** 화면이 묻는 목록. MCP 의 답 모양(`tools` · `resources` · `resourceTemplates`)으로 돌려준다. 세션에서 물었으면 그 세션의 금고 줄을 따른다 */
export const widgetList = async (appId: string, kind: WidgetList, config: KernelConfig, sessionId?: string): Promise<AppResult<unknown>> =>
{
    const session = sessionId === undefined ? undefined : await sessionAppConfig(sessionId, config);

    if (session !== undefined && !session.ok)
    {
        return { ok: false, reason: session.reason };
    }

    const app = await getApp(appId, config);
    const scoped = session === undefined ? config : session.config;

    if (app === undefined)
    {
        return { ok: false, reason: "missing-app" };
    }

    // ⚠ 스토어의 목록으로 설치한 앱이면 보류한 도구를 뺀다(7c-4)
    const shown = await toolFilterOf(app, config);

    try
    {
        return {
            ok: true,
            value: await withClient(app, scoped, async (client) =>
            {
                switch (kind)
                {
                    case "tools":
                        return { tools: widgetTools((await listAllTools(client)).filter((tool) => shown === undefined || shown(tool.name))) };
                    case "resources":
                        return { resources: await listAllResources(client) };
                    case "templates":
                        return { resourceTemplates: await listAllTemplates(client) };
                }
            }),
        };
    }
    catch (error)
    {
        return { ok: false, reason: failureOf(error) };
    }
};
