import { parseBearerChallenge, type BearerChallenge } from "./oauth-discovery";
import { coversScope, scopeUnion } from "./oauth-flow";

/**
 * ChatGPT Apps SDK 가 도구 설명 · 도구 결과 · 도구 호출에 더 담는 칸(OpenAI 레퍼런스 `developers.openai.com/apps-sdk/reference`, 2026-11-06 에 읽음).
 *
 * | 칸 | 위치 | 여기서 하는 일 |
 * |---|---|---|
 * | `securitySchemes` | 도구 설명(`_meta` 에도 거울) | 도구마다 `noauth` · `oauth2`(범위)를 읽어, 연결하지 않았거나 범위가 모자란 도구를 가린다 |
 * | `mcp/www_authenticate` | 오류 결과의 `_meta` | RFC 7235 의 도전을 읽어 HTTP 401 · 403 과 같은 처리기로 넘긴다 |
 * | `openai/widgetSessionId` | 화면에 가는 결과의 `_meta` | 호스트가 화면 하나(마운트)마다 짓는 번호를 담는다 |
 * | `openai/profile` | 도구 설명의 `_meta` | 그 표시가 붙은 읽기 전용 도구로 연결한 계정을 읽는다 |
 * | `openai/subject` · `openai/organization` · `openai/session` · `openai/userLocation` | 도구 호출의 `_meta` | 힌트를 담는 모양을 정한다 |
 *
 * ⚠ **호출의 힌트는 힌트일 뿐이다.** 앱은 이 값으로 판정하지 말아야 하고(레퍼런스: "Never use them for authorization"), 이 셸도 판정에 쓰지
 *    않는다. 가명은 커널이 비밀과 함께 지으며 앱마다 달라 다른 앱의 기록과 이어 볼 수 없다. 지역은 좌표 없이 시간대와 나라만 담는다.
 * ⚠ `securitySchemes` 도 판정이 아니라 선택이다. 서버는 호출할 때마다 토큰 · 범위 · 자원을 스스로 확인해야 한다(레퍼런스). 이 셸은 연결하지 않은 앱의
 *    `oauth2` 도구를 모델에 넘기지 않고, 화면이 호출하면 서버에 보내기 전에 연결부터 청한다.
 */
export const WIDGET_SESSION_META = "openai/widgetSessionId";

export const WWW_AUTHENTICATE_META = "mcp/www_authenticate";

export const PROFILE_META = "openai/profile";

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const strings = (value: unknown): ReadonlyArray<string> => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/** 도구 하나가 받는 인증. `oauth2` 가 없으면 OAuth 를 적지 않은 것이다 */
export interface SecuritySchemes
{
    readonly noauth: boolean;
    readonly oauth2?: ReadonlyArray<string>;
}

/** 도구 설명. 목록에서 읽은 칸 그대로(`securitySchemes` 는 맨 위, `meta` 는 `_meta`) */
export interface ToolDescriptor
{
    readonly securitySchemes?: unknown;
    readonly meta?: unknown;
}

/**
 * 도구의 인증 방식. 도구 설명의 `securitySchemes` 를 먼저 보고, 없으면 `_meta.securitySchemes`(옛 클라이언트를 위한 거울)를 본다.
 * 적지 않았거나 아는 방식(`noauth` · `oauth2`)이 하나도 없으면 `undefined` 이고, 그 도구는 서버의 기본(전송의 401)을 따른다.
 */
export const securitySchemesOf = (tool: ToolDescriptor): SecuritySchemes | undefined =>
{
    const given = Array.isArray(tool.securitySchemes) ? tool.securitySchemes : isRecord(tool.meta) && Array.isArray(tool.meta.securitySchemes) ? tool.meta.securitySchemes : undefined;
    const schemes: ReadonlyArray<Readonly<Record<string, unknown>>> = (given ?? []).filter(isRecord);
    const noauth = schemes.some((scheme) => scheme.type === "noauth");
    const oauth = schemes.filter((scheme) => scheme.type === "oauth2");

    if (!noauth && oauth.length === 0)
    {
        return undefined;
    }

    const scopes = [...new Set(oauth.flatMap((scheme) => strings(scheme.scopes)))];

    return { noauth, ...(oauth.length === 0 ? {} : { oauth2: scopes }) };
};

/** 그 앱의 지금 연결. `scope` 는 받은 범위, `blockedTools` 는 범위를 적지 않았는데 403 을 받아 막힌 도구의 이름이다 */
export interface ToolConnection
{
    readonly connected: boolean;
    readonly scope?: string;
    readonly blockedTools?: ReadonlyArray<string>;
}

/**
 * 도구를 지금 호출할 수 있는가. `open` 은 호출한다, `connect` 는 연결부터, `scope` 는 다시 연결해 범위를 더 받아야 한다(단계 업로드).
 *
 * ⚠ `noauth` 를 함께 적은 도구는 언제나 호출한다. 연결하지 않았으면 익명으로, 범위가 모자라면 서버가 익명으로 받는 몫을 한다.
 * ⚠ 도구 이름(`name`)을 주면, 연결한 앱에서 403 을 받아 막힌 도구(`blockedTools`)는 `securitySchemes` 와 상관없이 단계 업로드다. 서버가 이미 거절했다.
 */
export const toolAccess = (schemes: SecuritySchemes | undefined, connection: ToolConnection, name?: string): "open" | "connect" | "scope" =>
{
    if (name !== undefined && connection.connected && (connection.blockedTools ?? []).includes(name))
    {
        return "scope";
    }

    if (schemes === undefined || schemes.noauth || schemes.oauth2 === undefined)
    {
        return "open";
    }

    if (!connection.connected)
    {
        return "connect";
    }

    return coversScope(connection.scope, schemes.oauth2.join(" ")) ? "open" : "scope";
};

/** 도구들이 청하는 oauth2 범위를 겹치지 않게 모은다. 없으면 `undefined` */
export const oauthScopesOf = (tools: ReadonlyArray<ToolDescriptor>): string | undefined =>
    scopeUnion(...tools.map((tool) => securitySchemesOf(tool)?.oauth2?.join(" ")));

/** 도구 하나라도 oauth2 를 적었는가. 전송은 열려 있어도 연결할 것이 있는 앱이다 */
export const protectedByTools = (tools: ReadonlyArray<ToolDescriptor>): boolean => tools.some((tool) => securitySchemesOf(tool)?.oauth2 !== undefined);

/**
 * 오류 결과의 `_meta["mcp/www_authenticate"]` 에서 첫 Bearer 도전을 읽는다. 값은 텍스트 하나나 텍스트의 배열이다.
 * 오류가 아닌 결과에 담긴 도전은 보지 않는다(레퍼런스: "error results").
 */
export const resultChallenge = (result: unknown): BearerChallenge | undefined =>
{
    if (!isRecord(result) || result.isError !== true || !isRecord(result._meta))
    {
        return undefined;
    }

    const value = result._meta[WWW_AUTHENTICATE_META];
    const headers = typeof value === "string" ? [value] : strings(value);

    return headers.map((header) => parseBearerChallenge(header)).find((challenge) => challenge !== undefined);
};

/** 화면에 가는 결과의 `_meta` 에 화면 번호를 담는다. 결과가 객체가 아니면 그대로 돌려준다 */
export const withWidgetSession = <T>(result: T, widgetSessionId: string): T | Readonly<Record<string, unknown>> =>
{
    if (!isRecord(result))
    {
        return result;
    }

    const meta = isRecord(result._meta) ? result._meta : {};

    return { ...result, _meta: { ...meta, [WIDGET_SESSION_META]: widgetSessionId } };
};

export interface ProfileCandidate
{
    readonly name: string;
    readonly meta?: unknown;
    readonly annotations?: { readonly readOnlyHint?: boolean };
}

/**
 * 연결한 계정을 알려 주는 도구. `_meta["openai/profile"]` 이 꼭 `true` 이고 읽기 전용(`readOnlyHint`)인 첫 도구다.
 *
 * ⚠ 텍스트 · 수 · null 은 표시가 아니다(레퍼런스: "Strings, numbers, and null are invalid marker values").
 */
export const profileToolOf = <T extends ProfileCandidate>(tools: ReadonlyArray<T>): T | undefined =>
    tools.find((tool) => isRecord(tool.meta) && tool.meta[PROFILE_META] === true && tool.annotations?.readOnlyHint === true);

export interface AppProfile
{
    readonly id: string;
    readonly name?: string;
    readonly email?: string;
    readonly nickname?: string;
    /** 화면에 보일 이름. 이름 → 별명 → 이메일 → id 턴이다 */
    readonly label: string;
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, 120) : undefined);

/** 계정 도구의 답에서 계정을 읽는다. 오류이거나 `id` 가 비었으면 `undefined` */
export const readProfile = (result: unknown): AppProfile | undefined =>
{
    if (!isRecord(result) || result.isError === true || !isRecord(result.structuredContent))
    {
        return undefined;
    }

    const content = result.structuredContent;
    const id = text(content.id);

    if (id === undefined)
    {
        return undefined;
    }

    const name = text(content.name);
    const email = text(content.email);
    const nickname = text(content.nickname);

    return { id, ...(name === undefined ? {} : { name }), ...(email === undefined ? {} : { email }), ...(nickname === undefined ? {} : { nickname }), label: name ?? nickname ?? email ?? id };
};

/** 사람의 대략적인 위치. 좌표 · 도시는 담지 않는다 */
export interface UserLocation
{
    readonly timezone?: string;
    readonly country?: string;
}

const TIME_ZONE = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/;

/** locale 의 나라와 시간대에서 사람의 지역을 짓는다. 둘 다 없으면 `undefined` */
export const userLocationOf = (locale: string | undefined, timeZone: string | undefined): UserLocation | undefined =>
{
    const region = locale?.split(/[-_]/).slice(1).find((part) => /^[A-Za-z]{2}$/.test(part));
    const timezone = timeZone !== undefined && TIME_ZONE.test(timeZone) ? timeZone : undefined;

    if (region === undefined && timezone === undefined)
    {
        return undefined;
    }

    return { ...(timezone === undefined ? {} : { timezone }), ...(region === undefined ? {} : { country: region.toUpperCase() }) };
};

export interface HintInput
{
    readonly subject?: string;
    readonly organization?: string;
    readonly session?: string;
    readonly userLocation?: UserLocation;
}

/** 도구 호출의 `_meta` 에 담을 힌트. 없는 값은 담지 않는다 */
export const callHints = (input: HintInput): Readonly<Record<string, unknown>> => ({
    ...(input.subject === undefined ? {} : { "openai/subject": input.subject }),
    ...(input.organization === undefined ? {} : { "openai/organization": input.organization }),
    ...(input.session === undefined ? {} : { "openai/session": input.session }),
    ...(input.userLocation === undefined ? {} : { "openai/userLocation": input.userLocation }),
});
