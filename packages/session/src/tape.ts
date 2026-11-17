import { Option, Schema } from "effect";

import { canonical, isRecord, parse } from "./json";
import { CWD } from "./recording";
import { ID_MARK, LEDGER_ID } from "./tape-labels";

/**
 * 테이프(2026-11-09, `docs/decisions/2026-11-09-녹화는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-실행한다.md`).
 * 실물 세션이 모델 대리 창구로 보낸 호출과 그 답을 차례대로 적은 JSONL 이다. 첫 줄은 머리이고 나머지는 호출 한 줄씩이다.
 * 재생할 때는 창구가 모델 대신 테이프의 답을 돌려주고, 도구 · 훅 · 승인은 진짜로 실행된다.
 *
 * ⚠ **답에 박힌 자리의 경로를 `{{cwd}}` 로 바꿔 적는다**(`neutralize`). 모델의 도구 입력에는 녹화를 뜬 자리의 절대 경로가 들어 있어서, 그대로 재생하면
 *    도구가 옛 자리를 고친다. 자리는 작업 폴더의 부모라 자리의 `drive/` 경로도 함께 옮긴다.
 * ⚠ **스트림의 조각은 블록마다 하나로 합쳐 적는다**(`mergeDeltas`). 도구 입력이 잘게 나뉘어 와서 경로가 조각 사이에 갈라지기 때문이다.
 * ⚠ **답에 박힌 DB 번호를 이름표로 적는다**(`idLabels` · `labelIds` · `unlabelIds`, 2026-11-10). 모델이 도구 결과에서 읽은 팀 · 공간의 번호를 도구 입력에
 *    실어서다. 이름표는 같은 객체의 이름(`{{id:마케팅}}`)이고, 이름이 없거나 겹치면 요청에 처음 나온 턴(`{{id:#1}}`)다.
 * ⚠ **짝은 마지막 메시지로 짓는다**(`pickCall`). 클로드 코드는 제목 짓기와 본 턴을 나란히 호출해서 차례만으로 짝지으면 바뀐다.
 * ⚠ 요청을 글자 그대로 견주지 않는다. 남은 토큰 수 · 시각 · 세션 번호가 매번 달라서다. 어긋남은 그것을 걷은 모양(`requestShape`)으로 잰다.
 */
export const TAPE_PLACE = CWD;

export const TapeHeader = Schema.Struct({
    kind: Schema.Literal("tape"),
    version: Schema.Literal(1),
    scenario: Schema.String,
    /** 뜬 시나리오의 지문(`scenarioHash`). 지금 시나리오와 다르면 낡은 테이프다 */
    scenarioHash: Schema.String,
    model: Schema.String,
    recordedAt: Schema.String,
    costUsd: Schema.Number,
});

export type TapeHeader = typeof TapeHeader.Type;

export const TapeCall = Schema.Struct({
    kind: Schema.Literal("call"),
    /** 창구의 `/model` 뒤 길(`v1/messages` · `v1/messages/count_tokens`) */
    route: Schema.String,
    model: Schema.String,
    /** 짝지을 마지막 메시지(`requestKeys`) */
    lastUser: Schema.String,
    /** 어긋남을 잴 요청의 모양(`requestShape`) */
    shape: Schema.String,
    status: Schema.Number,
    contentType: Schema.String,
    body: Schema.String,
    /** 몇 번째 세션의 호출인가(0 부터, `sessionOpeners` 의 턴). 새 DM 을 여는 시나리오는 세션마다 그 세션의 줄 안에서만 짝짓는다. 없으면 첫 세션이다 */
    session: Schema.optionalKey(Schema.Number),
});

export type TapeCall = typeof TapeCall.Type;

/**
 * 세션 하나의 첫 메시지(2026-11-10). 뜨는 동안 턴을 연 세션마다 처음 한 번 적는다. 에이전트가 연 세션(전한 메시지 · 위임)은 첫 메시지를 모델이 지어
 * 시나리오에 없으므로, 재생은 이 줄의 첫 메시지로 그 세션의 줄을 찾는다(`sessionOfPrompt`). 첫 메시지는 테이프에서 나온 모델의 글이라 재생에서도 같다
 */
export const TapeSession = Schema.Struct({ kind: Schema.Literal("session"), session: Schema.Number, prompt: Schema.String });

export type TapeSession = typeof TapeSession.Type;

/** 테이프 파일을 읽는다. 머리가 없거나 줄이 하나라도 맞지 않으면 `undefined` 다. 세션의 첫 메시지 줄이 없는 옛 테이프도 읽는다 */
export const decodeTape = (text: string): { readonly header: TapeHeader; readonly calls: ReadonlyArray<TapeCall>; readonly sessions: ReadonlyArray<TapeSession> } | undefined =>
{
    const lines = text.split("\n").filter((line) => line.trim() !== "").map(parse);
    const header = Option.getOrUndefined(Schema.decodeUnknownOption(TapeHeader)(lines[0]));
    const entries = lines.slice(1).map((line) => Option.getOrUndefined(Schema.decodeUnknownOption(Schema.Union([TapeCall, TapeSession]))(line)));

    if (header === undefined || entries.some((entry) => entry === undefined))
    {
        return undefined;
    }

    const known = entries.flatMap((entry) => (entry === undefined ? [] : [entry]));

    return {
        header,
        calls: known.flatMap((entry) => (entry.kind === "call" ? [entry] : [])),
        sessions: known.flatMap((entry) => (entry.kind === "session" ? [entry] : [])),
    };
};

/** 첫 메시지의 절대 경로. 자리의 폴더처럼 뜬 곳마다 다르고, 테이프에 남으면 뜬 사람의 디스크가 저장소에 실린다 */
const ABSOLUTE_PATH = /(?<![\w.])\/(?:[^\s/"'`]+\/)+[^\s"'`]*/g;

/** 세션의 첫 메시지를 견줄 키. 앞뒤 빈칸 · 절대 경로 · DB 번호는 걷는다. 테이프에 적을 때도 이 키로 적는다 */
export const promptKey = (prompt: string): string => prompt.trim().replace(ABSOLUTE_PATH, "{{path}}").replace(LEDGER_ID, ID_MARK);

/** 첫 메시지가 같은 테이프의 세션 번호 */
export const sessionOfPrompt = (sessions: ReadonlyArray<TapeSession>, prompt: string): number | undefined =>
    sessions.find((entry) => promptKey(entry.prompt) === promptKey(prompt))?.session;

/** 요청의 시스템 프롬프트(환경 절)에 적힌 작업 폴더의 부모. 작은 호출(토큰 세기 · 제목)은 환경 절이 없어 `undefined` 다 */
export const placeOf = (requestText: string): string | undefined =>
    /working directory: (\/[^\s\\"]+)/i.exec(requestText)?.[1]?.replace(/\/work$/, "");

/** 자리의 경로를 `{{cwd}}` 로 바꾼다 */
export const neutralize = (text: string, place: string | undefined): string => (place === undefined || place === "" ? text : text.split(place).join(TAPE_PLACE));

/** `{{cwd}}` 를 지금 자리로 되돌린다 */
export const restore = (text: string, place: string | undefined): string => (place === undefined ? text : text.split(TAPE_PLACE).join(place));

const DELTA_KEYS: Readonly<Record<string, string>> = { input_json_delta: "partial_json", text_delta: "text", thinking_delta: "thinking" };

/** 스트림 답의 조각을 블록마다 하나로 합친다. 합친 조각은 그 블록의 `content_block_stop` 바로 앞에 선다. 스트림이 아니면 그대로다 */
export const mergeDeltas = (body: string): string =>
{
    if (!body.includes("event: content_block_delta"))
    {
        return body;
    }

    const pending = new Map<number, { readonly type: string; readonly key: string; readonly text: string }>();
    const out: Array<string> = [];

    for (const chunk of body.split("\n\n").filter((part) => part.trim() !== ""))
    {
        const data = chunk.split("\n").find((line) => line.startsWith("data: "));
        const parsed = data === undefined ? undefined : parse(data.slice(6));

        if (isRecord(parsed) && parsed.type === "content_block_delta" && typeof parsed.index === "number" && isRecord(parsed.delta) && typeof parsed.delta.type === "string")
        {
            const key = DELTA_KEYS[parsed.delta.type];
            const piece = key === undefined ? undefined : parsed.delta[key];

            if (key !== undefined && typeof piece === "string")
            {
                const held = pending.get(parsed.index) ?? { type: parsed.delta.type, key, text: "" };

                pending.set(parsed.index, { ...held, text: held.text + piece });

                continue;
            }
        }

        if (isRecord(parsed) && parsed.type === "content_block_stop" && typeof parsed.index === "number")
        {
            const held = pending.get(parsed.index);

            if (held !== undefined)
            {
                out.push(`event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: parsed.index, delta: { type: held.type, [held.key]: held.text } })}`);
                pending.delete(parsed.index);
            }
        }

        out.push(chunk);
    }

    return `${out.join("\n\n")}\n\n`;
};

/** 짝지을 키: 길 · 모델 · 마지막 메시지. 마지막 메시지는 글 블록과 도구 결과의 표지를 잇고, 숫자는 걷는다(남은 토큰 수가 매번 달라서다) */
export interface RequestKeys
{
    readonly route: string;
    readonly model: string;
    readonly lastUser: string;
}

const LAST_USER_LIMIT = 200;

/** AI 게이트웨이의 모델 이름(`anthropic/claude-haiku-5.5`)을 Console 의 이름(`claude-haiku-5-5`)으로 접는다. 같은 모델을 어느 키로 떴든 짝지어진다 */
const modelKey = (model: string): string =>
{
    const gateway = /^anthropic\/(.+)$/.exec(model)?.[1];

    return gateway === undefined ? model : gateway.replace(/\./g, "-");
};



export const requestKeys = (route: string, requestText: string): RequestKeys =>
{
    const parsed = parse(requestText);
    const model = isRecord(parsed) && typeof parsed.model === "string" ? modelKey(parsed.model) : "";
    const messages = isRecord(parsed) && Array.isArray(parsed.messages) ? parsed.messages : [];
    const last: unknown = messages.at(-1);
    const content = isRecord(last) ? last.content : undefined;
    const pieces = typeof content === "string"
        ? [content]
        : Array.isArray(content)
            ? content.map((block: unknown) =>
            {
                if (isRecord(block) && block.type === "text" && typeof block.text === "string")
                {
                    return block.text;
                }

                return isRecord(block) && block.type === "tool_result" ? `[tool_result ${String(block.tool_use_id)}]` : "";
            })
            : [];
    const lastUser = pieces.join("\n").replace(LEDGER_ID, ID_MARK).replace(/\d+/g, "#").slice(0, LAST_USER_LIMIT);

    return { route, model, lastUser };
};

const sharedPrefix = (left: string, right: string): number =>
{
    let at = 0;

    while (at < left.length && at < right.length && left[at] === right[at])
    {
        at += 1;
    }

    return at;
};

/** 테이프에서 답할 줄. 같은 길 · 같은 모델의 쓰지 않은 줄 가운데 마지막 메시지가 가장 길게 같은 줄이고, 같으면 앞선 줄이다 */
export const pickCall = (calls: ReadonlyArray<TapeCall>, used: ReadonlySet<number>, keys: RequestKeys): number | undefined =>
{
    let best: number | undefined;
    let bestScore = -1;

    calls.forEach((entry, at) =>
    {
        if (used.has(at) || entry.route !== keys.route || modelKey(entry.model) !== keys.model)
        {
            return;
        }

        const score = sharedPrefix(entry.lastUser, keys.lastUser);

        if (score > bestScore)
        {
            best = at;
            bestScore = score;
        }
    });

    return best;
};

/** 어긋남을 잴 요청의 모양: 도구 이름 · 메시지의 턴(역할) · 도구 결과의 성공 여부. 바뀌는 값(토큰 수 · 시각 · 번호)은 싣지 않는다 */
export const requestShape = (requestText: string): string =>
{
    const parsed = parse(requestText);
    const tools = isRecord(parsed) && Array.isArray(parsed.tools) ? parsed.tools.flatMap((tool: unknown) => (isRecord(tool) && typeof tool.name === "string" ? [tool.name] : [])).sort() : [];
    const messages = isRecord(parsed) && Array.isArray(parsed.messages) ? parsed.messages : [];
    const roles = messages.map((message: unknown) => (isRecord(message) && typeof message.role === "string" ? message.role : "?"));
    const results = messages.flatMap((message: unknown) =>
        (isRecord(message) && Array.isArray(message.content) ? message.content : []).flatMap((block: unknown) => (isRecord(block) && block.type === "tool_result" ? [block.is_error === true ? "error" : "ok"] : [])));

    return canonical({ tools, roles, results });
};

/** 두 요청의 모양이 다른가 */
export const drifted = (recorded: string, now: string): boolean => recorded !== now;

