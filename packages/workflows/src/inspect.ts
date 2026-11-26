import { LIMITS } from "./limits";
import { tokenize, type Token } from "./tokens";

/** 코드가 import 할 수 있는 유일한 모듈. 워크플로 SDK 다 */
export const SDK_MODULE = "@harmony/workflow";

export type CodeIssue = {
    readonly code: "too_large" | "syntax" | "forbidden" | "import" | "dynamic_app";
    readonly message: string;
    readonly line?: number;
};

export type Inspection =
    | { readonly ok: true; readonly apps: ReadonlyArray<string> }
    | { readonly ok: false; readonly issues: ReadonlyArray<CodeIssue> };

/**
 * 쓰면 배포를 막는 이름. 밖으로 나가는 길(네트워크 · 프로세스 · 모듈)과, 다시 돌릴 때 값이 달라지는 것(시계 · 타이머)이다.
 * 값은 배포하는 에이전트가 문구만 보고 고칠 수 있게 무엇을 대신 쓰는지까지 적는다.
 */
const FORBIDDEN: Readonly<Record<string, string>> = {
    "fetch": "fetch 는 쓸 수 없어요. HTTP 요청은 ctx.http() 로 보내 주세요",
    "XMLHttpRequest": "XMLHttpRequest 는 쓸 수 없어요. HTTP 요청은 ctx.http() 로 보내 주세요",
    "WebSocket": "WebSocket 은 쓸 수 없어요. 바깥과 주고받으려면 ctx.http() 나 ctx.tools 를 써 주세요",
    "require": "require 는 쓸 수 없어요. import 는 \"@harmony/workflow\" 하나만 받아요",
    "process": "process 는 쓸 수 없어요. 셸이나 파일 일은 ctx.agent() 로 에이전트에게 맡겨 주세요",
    "globalThis": "globalThis 는 쓸 수 없어요. 쓸 수 있는 것은 ctx 와 JavaScript 의 계산뿐이에요",
    "eval": "eval 은 쓸 수 없어요. 코드는 올릴 때 검사한 그대로만 돌아요",
    "Function": "Function 은 쓸 수 없어요. 코드는 올릴 때 검사한 그대로만 돌아요",
    "Date": "Date 는 쓸 수 없어요. 다시 돌릴 때 시각이 달라져 실행이 이어지지 않아요. 기다리려면 ctx.sleep(\"1h\") 이나 ctx.sleepUntil() 을 써 주세요",
    "performance": "performance 는 쓸 수 없어요. 다시 돌릴 때 값이 달라져 실행이 이어지지 않아요",
    "setTimeout": "setTimeout 은 쓸 수 없어요. 기다리려면 ctx.sleep(\"10m\") 을 써 주세요",
    "setInterval": "setInterval 은 쓸 수 없어요. 되풀이는 트리거의 일정(schedule)으로 걸어 주세요",
    "crypto": "crypto 는 쓸 수 없어요. 다시 돌릴 때 값이 달라져 실행이 이어지지 않아요",
};

/** 쓰면 배포를 막는 전역 이름 모두. 기본 스킬의 글이 이 목록과 맞는지 시험이 잰다 */
export const FORBIDDEN_GLOBALS: ReadonlyArray<string> = Object.keys(FORBIDDEN);

/** UTF-8 바이트 수. 전역(TextEncoder)에 기대지 않고 센다 */
const utf8Bytes = (text: string): number =>
{
    let bytes = 0;
    for (const ch of text)
    {
        const code = ch.codePointAt(0) ?? 0;
        bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    }

    return bytes;
};

const at = (tokens: ReadonlyArray<Token>, index: number): Token | undefined => tokens[index];

const isPunct = (token: Token | undefined, text: string): boolean => token?.kind === "punct" && token.text === text;

/** `{ Date: 1 }` 처럼 객체의 키로 쓴 이름은 그 전역을 부르는 것이 아니다 */
const isObjectKey = (tokens: ReadonlyArray<Token>, index: number): boolean =>
    isPunct(at(tokens, index + 1), ":") && (isPunct(at(tokens, index - 1), "{") || isPunct(at(tokens, index - 1), ","));

/**
 * 배포 전에 코드를 검사한다. 크기 · 금지된 이름 · import · 앱 이름을 보고, 통과하면 코드가 부르는 앱의 목록을 돌려준다.
 *
 * ⚠ **앱은 `tools.<앱>` 으로 글자 그대로 불러야 한다.** `tools[이름]` · `const { erp } = ctx.tools` 처럼 앱을 숨기면 배포 전에 어느 앱을 쓰는지
 *    알 수 없어 막는다. 그래서 `tools` 는 워크플로 코드에서 예약된 이름이다. 도구 이름은 글자 그대로가 아니어도 된다(실행할 때 도구마다 판정한다).
 * ⚠ 이름 앞에 `.` 이 있으면(`x.fetch`) 전역이 아니라 속성이라 막지 않는다. `ctx.tools.http.fetch()` 는 http 앱의 fetch 도구다.
 */
export const inspectCode = (source: string): Inspection =>
{
    const bytes = utf8Bytes(source);
    if (bytes > LIMITS.codeBytes)
    {
        return { ok: false, issues: [{ code: "too_large", message: `코드가 ${LIMITS.codeBytes / 1024}KB 를 넘었어요(지금 ${Math.ceil(bytes / 1024)}KB). 워크플로를 나누거나 계산을 에이전트에게 맡겨 주세요` }] };
    }

    const result = tokenize(source);
    if ("unterminated" in result)
    {
        return { ok: false, issues: [{ code: "syntax", message: "닫히지 않은 문자열 · 주석 · 정규식이 있어요", line: result.unterminated }] };
    }

    const { tokens } = result;
    const issues: Array<CodeIssue> = [];
    const apps = new Set<string>();

    tokens.forEach((token, index) =>
    {
        const before = at(tokens, index - 1);
        const after = at(tokens, index + 1);
        const property = isPunct(before, ".") || isPunct(before, "?.");

        if (token.kind === "string" && before?.kind === "ident" && (before.text === "from" || before.text === "import") && token.text !== SDK_MODULE)
        {
            issues.push({ code: "import", message: `"${token.text}" 는 import 할 수 없어요. import 는 "${SDK_MODULE}" 하나만 받아요`, line: token.line });

            return;
        }

        if (token.kind !== "ident" || property || isObjectKey(tokens, index))
        {
            return;
        }

        if (token.text === "import" && (isPunct(after, "(") || isPunct(after, ".")))
        {
            issues.push({ code: "import", message: "동적 import 와 import.meta 는 쓸 수 없어요. import 는 맨 위에서 \"@harmony/workflow\" 하나만 받아요", line: token.line });

            return;
        }

        if (token.text === "Math" && isPunct(after, ".") && at(tokens, index + 2)?.text === "random")
        {
            issues.push({ code: "forbidden", message: "Math.random 은 쓸 수 없어요. 다시 돌릴 때 값이 달라져 실행이 이어지지 않아요", line: token.line });

            return;
        }

        const forbidden = FORBIDDEN[token.text];
        if (forbidden !== undefined && Object.hasOwn(FORBIDDEN, token.text))
        {
            issues.push({ code: "forbidden", message: forbidden, line: token.line });
        }
    });

    tokens.forEach((token, index) =>
    {
        if (token.kind !== "ident" || token.text !== "tools" || isObjectKey(tokens, index))
        {
            return;
        }

        const app = at(tokens, index + 2);
        if (isPunct(at(tokens, index + 1), ".") && app?.kind === "ident")
        {
            apps.add(app.text);

            return;
        }

        issues.push({ code: "dynamic_app", message: "ctx.tools.<앱> 처럼 앱 이름을 그대로 적어 주세요. 올릴 때 코드에서 쓰는 앱을 읽기 때문이에요", line: token.line });
    });

    return issues.length > 0 ? { ok: false, issues } : { ok: true, apps: [...apps].sort() };
};

/** 코드가 부르는 앱 가운데 실행 주체가 추가하지 않은 것. 하나라도 있으면 배포를 막고 이 목록을 알린다 */
export const missingApps = (apps: ReadonlyArray<string>, added: ReadonlyArray<string>): ReadonlyArray<string> =>
    apps.filter((app) => !added.includes(app));
