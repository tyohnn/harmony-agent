import { Option, Schema } from "effect";

import { parseDuration } from "./duration";
import { isJson, type Json } from "./json";
import { LIMITS } from "./limits";

/**
 * 워크플로 코드가 밖으로 낼 수 있는 일의 모두(노드). 코드는 이 밖으로 나가지 못하고, 하나하나가 실행 기록의 단계 하나다.
 * n8n 의 노드를 SDK 함수로 옮긴 것이고(2026-11-26), 흐름(`if` · `for`)은 일반 JavaScript 로 쓴다.
 *
 * - `tool`: 앱의 도구 하나(`ctx.tools.<앱>.<도구>(입력)`). 이어 둔 MCP 커넥터를 부른다.
 * - `agent`: 에이전트에게 일 하나를 맡긴다(`ctx.agent(이름, 입력)`). 셸과 파일 일은 이 길로 에이전트가 한다.
 * - `http`: HTTP 요청 하나(`ctx.http({ url, method, headers, body })`).
 * - `approve`: 사람의 승인을 기다린다(`ctx.approve({ title, detail })`). 워크플로에서 승인은 이 노드뿐이다.
 * - `sleep`: 정한 시간만큼(`ctx.sleep("3d")`), 또는 정한 시각까지(`ctx.sleepUntil("2026-12-01T09:00:00+09:00")`) 멈춘다.
 * - `wait`: 이름 붙인 신호가 올 때까지 멈춘다(`ctx.waitFor(이름, { timeout, external })`). 밖에서 서명해 넣는 신호는 `external: true` 인 자리에만 들어간다.
 *
 * 루프(`ctx.each`)와 갈래(`ctx.parallel`)는 노드가 아니라 노드를 묶는 SDK 함수라 여기 없다.
 */
export type WorkflowNode =
    | { readonly kind: "tool"; readonly app: string; readonly tool: string; readonly input: Json }
    | { readonly kind: "agent"; readonly agent: string; readonly input: Json }
    | { readonly kind: "http"; readonly method: HttpMethod; readonly url: string; readonly headers: Readonly<Record<string, string>>; readonly body: Json }
    | { readonly kind: "approve"; readonly title: string; readonly detail: Json }
    | { readonly kind: "sleep"; readonly ms: number }
    | { readonly kind: "sleep_until"; readonly at: string }
    | { readonly kind: "wait"; readonly signal: string; readonly timeoutMs: number; readonly external?: true };

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

/** 단계 하나의 결과. 실패도 기록되어, 다시 돌릴 때 같은 자리에서 같은 오류가 다시 던져진다 */
export type Outcome =
    | { readonly ok: true; readonly value: Json }
    | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

export type NodeIssue = { readonly code: "bad_call" | "bad_duration" | "too_long"; readonly message: string };

export type NodeRead = { readonly node: WorkflowNode } | { readonly issue: NodeIssue };

const NAME = /^[A-Za-z_$][A-Za-z0-9_$-]{0,99}$/;
const TEXT_LIMIT = 200;
const HEADER_LIMIT = 50;
const HEADER_NAME = /^[A-Za-z0-9-]{1,100}$/;
/** 실행 주체의 연결과 커널의 비밀이 실리는 머리말. 코드가 이 이름을 직접 싣지 못한다 */
const HEADERS_REFUSED = new Set(["cookie", "host", "proxy-authorization"]);
/** 시각은 시간대를 적은 ISO 8601 만 받는다. 시간대가 없으면 서버의 시간대에 따라 달라진다 */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

const Raw = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("tool"), app: Schema.String, tool: Schema.String, input: Schema.optionalKey(Schema.Unknown) }),
    Schema.Struct({ kind: Schema.Literal("agent"), agent: Schema.String, input: Schema.optionalKey(Schema.Unknown) }),
    Schema.Struct({
        kind: Schema.Literal("http"),
        url: Schema.String,
        method: Schema.optionalKey(Schema.String),
        headers: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
        body: Schema.optionalKey(Schema.Unknown),
    }),
    Schema.Struct({ kind: Schema.Literal("approve"), title: Schema.String, detail: Schema.optionalKey(Schema.Unknown) }),
    Schema.Struct({ kind: Schema.Literal("sleep"), duration: Schema.Unknown }),
    Schema.Struct({ kind: Schema.Literal("sleep_until"), at: Schema.Unknown }),
    Schema.Struct({ kind: Schema.Literal("wait"), signal: Schema.String, timeout: Schema.optionalKey(Schema.Unknown), external: Schema.optionalKey(Schema.Unknown) }),
]);

type RawNode = typeof Raw.Type;

const decodeRaw = Schema.decodeUnknownOption(Raw);

const bad = (message: string): NodeRead => ({ issue: { code: "bad_call", message } });

const jsonOrEmpty = (value: unknown): Json | undefined => value === undefined ? {} : isJson(value) ? value : undefined;

const DURATION_HINT = "\"30s\" · \"10m\" · \"2h\" · \"3d\" 처럼 정수 하나에 단위 하나로 써 주세요";

const readDuration = (value: unknown, what: string): { readonly ms: number } | { readonly issue: NodeIssue } =>
{
    if (typeof value !== "string")
    {
        return { issue: { code: "bad_duration", message: `${what} 은 ${DURATION_HINT}` } };
    }

    const parsed = parseDuration(value);
    if ("ms" in parsed)
    {
        return parsed;
    }

    return parsed.issue === "too_long"
        ? { issue: { code: "too_long", message: `${what} 은 최대 7일이에요. 더 길게는 기다릴 수 없어요` } }
        : { issue: { code: "bad_duration", message: `"${value}" 은 읽을 수 없어요. ${DURATION_HINT}` } };
};

const readHttp = (raw: Extract<RawNode, { kind: "http" }>): NodeRead =>
{
    const url = URL.canParse(raw.url) ? new URL(raw.url) : undefined;
    if (url === undefined || url.protocol !== "https:" || url.username !== "" || url.password !== "")
    {
        return bad("ctx.http 의 url 은 아이디 · 비밀번호가 없는 https 주소여야 해요");
    }

    const method = (raw.method ?? "GET").toUpperCase();
    if (!HTTP_METHODS.some((known) => known === method))
    {
        return bad(`ctx.http 의 method 는 ${HTTP_METHODS.join(" · ")} 가운데 하나여야 해요`);
    }

    const headers = Object.entries(raw.headers ?? {});
    if (headers.length > HEADER_LIMIT || headers.some(([name]) => !HEADER_NAME.test(name) || HEADERS_REFUSED.has(name.toLowerCase())))
    {
        return bad(`ctx.http 의 headers 는 ${HEADER_LIMIT}개까지이고 Cookie · Host · Proxy-Authorization 은 실을 수 없어요`);
    }

    const body = raw.body === undefined ? null : raw.body;
    if (!isJson(body))
    {
        return bad("ctx.http 의 body 는 JSON 이어야 해요");
    }

    return { node: { kind: "http", method: method as HttpMethod, url: url.href, headers: Object.fromEntries(headers), body } };
};

const readNode = (raw: RawNode): NodeRead =>
{
    switch (raw.kind)
    {
        case "tool":
        {
            const input = jsonOrEmpty(raw.input);
            if (!NAME.test(raw.app) || !NAME.test(raw.tool))
            {
                return bad("앱과 도구의 이름은 글자 · 숫자 · _ · - 로 된 100자 이내여야 해요");
            }

            return input === undefined ? bad(`${raw.app}.${raw.tool} 의 입력은 JSON 이어야 해요`) : { node: { kind: "tool", app: raw.app, tool: raw.tool, input } };
        }
        case "agent":
        {
            const input = jsonOrEmpty(raw.input);
            if (raw.agent.trim() === "" || raw.agent.length > TEXT_LIMIT)
            {
                return bad("ctx.agent 의 첫 인자는 에이전트 이름(200자 이내)이어야 해요");
            }

            return input === undefined ? bad("ctx.agent 의 입력은 JSON 이어야 해요") : { node: { kind: "agent", agent: raw.agent, input } };
        }
        case "http":
            return readHttp(raw);
        case "approve":
        {
            const detail = raw.detail === undefined ? null : raw.detail;
            if (raw.title.trim() === "" || raw.title.length > TEXT_LIMIT)
            {
                return bad("ctx.approve 의 title 은 200자 이내의 글이어야 해요");
            }

            return isJson(detail) ? { node: { kind: "approve", title: raw.title, detail } } : bad("ctx.approve 의 detail 은 JSON 이어야 해요");
        }
        case "sleep":
        {
            const duration = readDuration(raw.duration, "ctx.sleep");

            return "issue" in duration ? duration : { node: { kind: "sleep", ms: duration.ms } };
        }
        case "sleep_until":
            return typeof raw.at === "string" && INSTANT.test(raw.at) && !Number.isNaN(Date.parse(raw.at))
                ? { node: { kind: "sleep_until", at: raw.at } }
                : { issue: { code: "bad_duration", message: "ctx.sleepUntil 은 \"2026-12-01T09:00:00+09:00\" 처럼 시간대를 적은 ISO 시각을 받아요" } };
        case "wait":
        {
            if (!NAME.test(raw.signal))
            {
                return bad("ctx.waitFor 의 신호 이름은 글자 · 숫자 · _ · - 로 된 100자 이내여야 해요");
            }

            if (raw.external !== undefined && typeof raw.external !== "boolean")
            {
                return bad("ctx.waitFor 의 external 은 true 나 false 여야 해요. 밖에서 서명해 넣는 신호를 받으려면 { external: true } 로 써 주세요");
            }

            const timeout = raw.timeout === undefined ? { ms: LIMITS.waitMs } : readDuration(raw.timeout, "ctx.waitFor 의 timeout");

            return "issue" in timeout ? timeout : { node: { kind: "wait", signal: raw.signal, timeoutMs: timeout.ms, ...(raw.external === true ? { external: true as const } : {}) } };
        }
    }
};

/**
 * 격리된 해석기에서 넘어온 날것을 노드로 읽는다. 해석기 안의 코드는 무엇이든 넘길 수 있으므로 모양을 모두 다시 본다.
 * ⚠ 입력은 JSON 이어야 한다. 함수 · 순환 · NaN 은 기록에 남길 수 없어 받지 않는다. 빠진 입력은 `{}` 로 둔다.
 */
export const parseNode = (raw: unknown): NodeRead =>
{
    const decoded = decodeRaw(raw);

    return Option.isNone(decoded) ? bad("지원하지 않는 ctx 호출이에요. ctx.tools · agent · http · approve · sleep · sleepUntil · waitFor 가운데서 써 주세요") : readNode(decoded.value);
};

/** 기록에 남기고 견줄 때 쓰는 노드의 이름. 오류 문구와 실행 기록 화면에 싣는다 */
export const describeNode = (node: WorkflowNode): string =>
{
    switch (node.kind)
    {
        case "tool":
            return `ctx.tools.${node.app}.${node.tool}`;
        case "agent":
            return `ctx.agent("${node.agent}")`;
        case "http":
            return `ctx.http(${node.method} ${node.url})`;
        case "approve":
            return `ctx.approve("${node.title}")`;
        case "sleep":
            return `ctx.sleep(${node.ms}ms)`;
        case "sleep_until":
            return `ctx.sleepUntil(${node.at})`;
        case "wait":
            return `ctx.waitFor("${node.signal}")`;
    }
};
