import { Option, Schema } from "effect";

import { CWD } from "./recording";

/**
 * 테이프(2026-11-09, `docs/decisions/2026-11-09-녹취는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-돌린다.md`).
 * 실물 세션이 모델 대리 창구로 보낸 호출과 그 답을 차례대로 적은 JSONL 이다. 첫 줄은 머리이고 나머지는 호출 한 줄씩이다.
 * 재생할 때는 창구가 모델 대신 테이프의 답을 돌려주고, 도구 · 훅 · 승인은 진짜로 돈다.
 *
 * ⚠ **답에 박힌 자리의 경로를 `{{cwd}}` 로 바꿔 적는다**(`neutralize`). 모델의 도구 입력에는 녹취를 뜬 자리의 절대 경로가 들어 있어서, 그대로 재생하면
 *    도구가 옛 자리를 고친다. 자리는 작업 폴더의 부모라 자리의 `drive/` 경로도 함께 옮긴다.
 * ⚠ **스트림의 조각은 블록마다 하나로 합쳐 적는다**(`mergeDeltas`). 도구 입력이 잘게 나뉘어 와서 경로가 조각 사이에 갈라지기 때문이다.
 * ⚠ **답에 박힌 장부 번호를 이름표로 적는다**(`idLabels` · `labelIds` · `unlabelIds`, 2026-11-10). 모델이 도구 결과에서 읽은 팀 · 공간의 번호를 도구 입력에
 *    실어서다. 이름표는 같은 객체의 이름(`{{id:마케팅}}`)이고, 이름이 없거나 겹치면 요청에 처음 나온 차례(`{{id:#1}}`)다.
 * ⚠ **짝은 마지막 말로 짓는다**(`pickCall`). 클로드 코드는 제목 짓기와 본 차례를 나란히 불러서 차례만으로 짝지으면 바뀐다.
 * ⚠ 요청을 글자 그대로 견주지 않는다. 남은 토큰 수 · 시각 · 세션 번호가 매번 달라서다. 어긋남은 그것을 걷은 모양(`requestShape`)으로 잰다.
 */
export const TAPE_PLACE = CWD;

/** 시나리오의 이름. 폴더 이름이 되므로 소문자 · 숫자 · 붙임표만 받는다 */
const ScenarioName = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/));

export const Scenario = Schema.Struct({
    name: ScenarioName,
    description: Schema.String,
    /** 입력칸의 모델 열쇠(`haiku-5.5`). 새 시나리오는 Haiku 5.5 로 뜬다 */
    model: Schema.String,
    effort: Schema.optionalKey(Schema.String),
    /** 권한 방식. 없으면 묻는 쪽(`default`)으로 뜨고 재생한다 */
    mode: Schema.optionalKey(Schema.Literals(["auto", "default"])),
    /**
     * 무엇을 세우는가. 새 배포와의 DM 과 하모니 DM 둘이다. 새 배포는 이름과 정의의 지침(`system`)을 정할 수 있다. 하모니의 정의는 조직이 고치지 못해 지침을 받지 않는다
     */
    setup: Schema.Union([
        Schema.Struct({ kind: Schema.Literal("dm"), name: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))), system: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))) }),
        Schema.Struct({ kind: Schema.Literal("harmony") }),
    ]),
    /** `fresh` 면 새 조직을 세워 그 조직에서 뜬다(2026-11-10). 재생하는 e2e 도 새 조직에서 같은 이름으로 세워 이름표가 맞게 한다 */
    org: Schema.optionalKey(Schema.Literal("fresh")),
    /** 뜨기 전에 세울 팀. 만든 사람(나)은 늘 팀원이고, `agent` 면 받는 배포도 팀원이다. 새 조직에서만 세운다 */
    teams: Schema.optionalKey(Schema.Array(Schema.Struct({ name: Schema.String.check(Schema.isMinLength(1)), members: Schema.Array(Schema.Literals(["me", "agent"])) }))),
    /** 뜨기 전에 설치할 본보기 앱(2026-11-09). 뜨는 명령이 본보기 앱 서버를 함께 띄운다 */
    apps: Schema.optionalKey(Schema.Array(Schema.Literal("sample-todo"))),
    /**
     * 차례마다 보낼 말. `upload` 는 시나리오 폴더에 둔 파일 하나의 이름이다(폴더 밖을 가리키지 못하게 이름만 받는다). `interruptAfterMs` 면
     * 그 말을 보낸 뒤 그만큼 지나 「멈추기」를 누른다(도는 명령을 멈추는 장면). `comment` 가 있으면 말로 보내지 않고 그 세션의 마지막 앱 화면에서
     * 그 요소(이름표 · 참조)에 댓글로 단다(2b). 댓글이 대화의 에이전트를 부르면 그 차례가 돈다.
     */
    messages: Schema.Array(Schema.Struct({
        text: Schema.String.check(Schema.isMinLength(1)),
        upload: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[\w-][\w.-]*$/))),
        interruptAfterMs: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThan(0))),
        /** 앞 DM 을 보관하고 같은 배포와의 새 DM 에서 이 말을 보낸다. 앞 대화의 맥락 없이 메모리로만 기억하는지 재는 장면이다 */
        newSession: Schema.optionalKey(Schema.Literal(true)),
        comment: Schema.optionalKey(Schema.Struct({ label: Schema.String.check(Schema.isMinLength(1)), ref: Schema.String })),
    })).check(Schema.isMinLength(1)),
    /** 승인 카드에 할 답. 없으면 허용이다. `always` 는 「항상 허용」이라 같은 명령을 다음 차례에 다시 묻지 않는다 */
    approvals: Schema.optionalKey(Schema.Literals(["allow", "always", "deny"])),
});

export type Scenario = typeof Scenario.Type;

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
    /** 짝지을 마지막 말(`requestKeys`) */
    lastUser: Schema.String,
    /** 어긋남을 잴 요청의 모양(`requestShape`) */
    shape: Schema.String,
    status: Schema.Number,
    contentType: Schema.String,
    body: Schema.String,
    /** 몇 번째 세션의 호출인가(0 부터, `sessionOpeners` 의 차례). 새 DM 을 여는 시나리오는 세션마다 그 세션의 줄 안에서만 짝짓는다. 없으면 첫 세션이다 */
    session: Schema.optionalKey(Schema.Number),
});

export type TapeCall = typeof TapeCall.Type;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const parse = (text: string): unknown =>
{
    try
    {
        return JSON.parse(text);
    }
    catch
    {
        return undefined;
    }
};

/** 시나리오 파일을 읽는다. 모르는 칸이 있거나 모양이 맞지 않으면 `undefined` 다 */
export const decodeScenario = (text: string): Scenario | undefined =>
{
    const scenario = Option.getOrUndefined(Schema.decodeUnknownOption(Scenario)(parse(text), { onExcessProperty: "error" }));
    const openers = scenario === undefined ? [] : sessionOpeners(scenario).map((opener) => opener.trim());

    // ⚠ 팀은 새 조직에서만 세운다. 시드 조직에는 같은 이름의 팀이 쌓여 이름표가 차례로 밀린다
    if (scenario?.teams !== undefined && scenario.org !== "fresh")
    {
        return undefined;
    }

    // ⚠ 세션을 여는 말이 겹치면 재생이 몇 번째 세션인지 가리지 못해 뒤 세션이 앞 세션의 줄을 가져간다
    return new Set(openers).size === openers.length ? scenario : undefined;
};

/** 칸의 차례와 상관없는 JSON 글 */
const canonical = (value: unknown): string =>
{
    if (Array.isArray(value))
    {
        return `[${value.map(canonical).join(",")}]`;
    }

    if (isRecord(value))
    {
        return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
    }

    return JSON.stringify(value);
};

/** FNV-1a 64비트. 도메인이라 런타임의 해시를 쓰지 않는다. 지문은 보안이 아니라 바뀌었는지만 가린다 */
const fnv64 = (text: string): string =>
{
    let hash = 0xcbf29ce484222325n;

    for (const byte of new TextEncoder().encode(text))
    {
        hash ^= BigInt(byte);
        hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
    }

    return hash.toString(16).padStart(16, "0");
};

/** 세션을 여는 말들. 첫 말과 새 DM 에서 보내는 말이다. 재생은 세션의 첫 말이 이 가운데 하나면 이 시나리오의 테이프로 돈다 */
export const sessionOpeners = (scenario: Scenario): ReadonlyArray<string> =>
    scenario.messages.flatMap((message, index) => (index === 0 || message.newSession === true ? [message.text] : []));

/** 시나리오의 지문. 띄어쓰기와 칸의 차례는 지문을 바꾸지 않는다 */
export const scenarioHash = (scenario: Scenario): string => fnv64(canonical(scenario));

/** 테이프 파일을 읽는다. 머리가 없거나 줄이 하나라도 맞지 않으면 `undefined` 다 */
export const decodeTape = (text: string): { readonly header: TapeHeader; readonly calls: ReadonlyArray<TapeCall> } | undefined =>
{
    const lines = text.split("\n").filter((line) => line.trim() !== "").map(parse);
    const header = Option.getOrUndefined(Schema.decodeUnknownOption(TapeHeader)(lines[0]));
    const calls = lines.slice(1).map((line) => Option.getOrUndefined(Schema.decodeUnknownOption(TapeCall)(line)));

    return header === undefined || calls.some((entry) => entry === undefined) ? undefined : { header, calls: calls.flatMap((entry) => (entry === undefined ? [] : [entry])) };
};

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

/** 짝지을 열쇠: 길 · 모델 · 마지막 말. 마지막 말은 글 블록과 도구 결과의 표지를 잇고, 숫자는 걷는다(남은 토큰 수가 매번 달라서다) */
export interface RequestKeys
{
    readonly route: string;
    readonly model: string;
    readonly lastUser: string;
}

const LAST_USER_LIMIT = 200;

/** 장부 번호(UUID). 팀 · 프로젝트 · 공간 · 세션의 번호가 이 모양이다 */
const LEDGER_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

const ID_MARK = "{{id}}";

export const requestKeys = (route: string, requestText: string): RequestKeys =>
{
    const parsed = parse(requestText);
    const model = isRecord(parsed) && typeof parsed.model === "string" ? parsed.model : "";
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

/** 테이프에서 답할 줄. 같은 길 · 같은 모델의 쓰지 않은 줄 가운데 마지막 말이 가장 길게 같은 줄이고, 같으면 앞선 줄이다 */
export const pickCall = (calls: ReadonlyArray<TapeCall>, used: ReadonlySet<number>, keys: RequestKeys): number | undefined =>
{
    let best: number | undefined;
    let bestScore = -1;

    calls.forEach((entry, at) =>
    {
        if (used.has(at) || entry.route !== keys.route || entry.model !== keys.model)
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

/** 어긋남을 잴 요청의 모양: 도구 이름 · 메시지의 차례(역할) · 도구 결과의 성공 여부. 바뀌는 값(토큰 수 · 시각 · 번호)은 싣지 않는다 */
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

/** 이름표로 쓸 수 있는 이름. 자리표시와 JSON 글을 깨는 글자가 없어야 한다 */
const labelable = (name: string): boolean => name.trim() !== "" && name.length <= 80 && !/["\\{}\n]/.test(name);

/** 요청 안의 글 모두. 도구 결과의 글은 JSON 글 안에 다시 JSON 이라 한 겹 더 연다 */
const stringsOf = (value: unknown): ReadonlyArray<string> =>
    typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(stringsOf) : isRecord(value) ? Object.values(value).flatMap(stringsOf) : [];

/** 객체 하나에서 이름(`name` · `title`)과 같은 객체의 장부 번호를 짝짓는다 */
const namedIds = (value: unknown): ReadonlyArray<readonly [string, string]> =>
{
    if (Array.isArray(value))
    {
        return value.flatMap(namedIds);
    }

    if (!isRecord(value))
    {
        return [];
    }

    const name = typeof value.name === "string" ? value.name : typeof value.title === "string" ? value.title : undefined;
    const own = name === undefined || !labelable(name)
        ? []
        : Object.values(value).flatMap((field) => (typeof field === "string" ? [...field.matchAll(LEDGER_ID)].map((match): readonly [string, string] => [match[0], name]) : []));

    return [...own, ...Object.values(value).flatMap(namedIds)];
};

/**
 * 요청에 나온 장부 번호마다의 이름표(2026-11-10). 도구 결과의 같은 객체에 이름이 있으면 그 이름이고, 이름이 없거나 같은 이름이 두 번호에 붙으면
 * 요청에 처음 나온 차례(`#1`)다. 뜰 때와 재생할 때 같은 함수로 셈해, 번호는 달라도 이름표가 같으면 같은 자리다
 */
export const idLabels = (requestText: string): ReadonlyMap<string, string> =>
{
    const order = [...new Set([...requestText.matchAll(LEDGER_ID)].map((match) => match[0]))];
    const pairs = stringsOf(parse(requestText)).flatMap((text) => namedIds(parse(text)));
    const names = new Map<string, Set<string>>();
    const owners = new Map<string, Set<string>>();

    for (const [id, name] of pairs)
    {
        names.set(id, (names.get(id) ?? new Set()).add(name));
        owners.set(name, (owners.get(name) ?? new Set()).add(id));
    }

    return new Map(order.map((id, at): readonly [string, string] =>
    {
        const named = [...(names.get(id) ?? [])];
        const name = named.length === 1 ? named[0] : undefined;

        return [id, name !== undefined && owners.get(name)?.size === 1 ? name : `#${at + 1}`];
    }));
};

/** 뜰 때: 답에 박힌 장부 번호를 요청의 이름표(`{{id:마케팅}}`)로 바꾼다. 요청에 없던 번호는 그대로 둔다 */
export const labelIds = (body: string, labels: ReadonlyMap<string, string>): string =>
    body.replace(LEDGER_ID, (id) =>
    {
        const label = labels.get(id);

        return label === undefined ? id : `{{id:${label}}}`;
    });

/** 재생할 때: 이름표를 지금 요청에서 같은 이름표가 붙은 번호로 되돌린다. 없으면 자리표시를 그대로 두어 도구가 없는 자리로 거절하게 한다 */
export const unlabelIds = (body: string, labels: ReadonlyMap<string, string>): string =>
{
    const ids = new Map([...labels].map(([id, label]) => [label, id]));

    return body.replace(/\{\{id:([^{}"\\\n]+)\}\}/g, (mark, label: string) => ids.get(label) ?? mark);
};
