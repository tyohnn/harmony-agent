/**
 * 화면과 도구가 주고받는 파일, 그리고 모델이 쓰는 중인 넣은 값(7b).
 *
 * ⚠ **download_url 은 서버만 짓는다.** ChatGPT 는 도구의 `_meta["openai/fileParams"]` 에 적은 칸에 `{ download_url, file_id,
 *    mime_type?, file_name? }` 를 넣어 준다. 모델이 그 칸을 채우면 지어낸 주소가 들어가므로(사람이 ChatGPT 에서 겪은 일), 넣은
 *    값의 `file_id` 만 믿고 나머지는 서버가 그 세션의 파일에서 다시 짓는다. 그 세션에 없는 파일이면 도구를 호출하지 않는다.
 * ⚠ 쓰는 중인 넣은 값(`ui/notifications/tool-input-partial`)은 닫히지 않은 JSON 을 닫아 읽은 것이라 칸이 빠지거나 바뀔 수 있다.
 *    화면은 그것을 미리 그리는 데만 쓴다(MCP Apps 명세의 MUST NOT rely).
 */
export interface FileRef
{
    readonly download_url: string;
    readonly file_id: string;
    readonly mime_type?: string;
    readonly file_name?: string;
}

export type FileParamsResult =
    | { readonly ok: true; readonly args: Readonly<Record<string, unknown>> }
    | { readonly ok: false; readonly missing: ReadonlyArray<string> };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 도구 설명이 파일로 받는다고 적은 맨 위 칸 */
export const fileParamsOf = (toolMeta: unknown): ReadonlyArray<string> =>
{
    const listed = isRecord(toolMeta) ? toolMeta["openai/fileParams"] : undefined;

    return Array.isArray(listed) ? listed.filter((item): item is string => typeof item === "string") : [];
};

const fileIdOf = (value: unknown): string | undefined =>
{
    const id = isRecord(value) ? value.file_id ?? value.fileId : undefined;

    return typeof id === "string" && id !== "" ? id : undefined;
};

/**
 * 파일 칸마다 `file_id` 로 서버의 파일을 찾아 바꿔 넣는다. 값이 배열이면 하나씩 바꾼다.
 *
 * ⚠ 모자란 것이 하나라도 있으면 호출하지 않는다. 모자란 것은 찾지 못한 `file_id`, 또는 `file_id` 가 없는 칸의 이름이다.
 */
export const resolveFileParams = (args: Readonly<Record<string, unknown>>, params: ReadonlyArray<string>, resolve: (fileId: string) => FileRef | undefined): FileParamsResult =>
{
    const missing: Array<string> = [];
    const one = (name: string, value: unknown): FileRef | undefined =>
    {
        const id = fileIdOf(value);
        const found = id === undefined ? undefined : resolve(id);

        if (found === undefined)
        {
            missing.push(id ?? name);
        }

        return found;
    };
    const next: Record<string, unknown> = { ...args };

    for (const name of params.filter((param) => param in args))
    {
        const value = args[name];

        next[name] = Array.isArray(value) ? value.map((item) => one(name, item)) : one(name, value);
    }

    return missing.length === 0 ? { ok: true, args: next } : { ok: false, missing };
};

/** 덜 쓴 JSON 에 닫는 글자를 붙인다. 텍스트 안이면 따옴표를, 열린 객체와 배열은 거꾸로 닫는다 */
const closersOf = (text: string): string =>
{
    const stack: Array<string> = [];
    let inString = false;
    let escaped = false;

    for (const char of text)
    {
        if (inString)
        {
            escaped = !escaped && char === "\\";
            inString = escaped || char !== "\"";
            continue;
        }

        if (char === "\"")
        {
            inString = true;
        }
        else if (char === "{" || char === "[")
        {
            stack.push(char === "{" ? "}" : "]");
        }
        else if (char === "}" || char === "]")
        {
            stack.pop();
        }
    }

    return `${inString ? (escaped ? "\\\"" : "\"") : ""}${stack.reverse().join("")}`;
};

const parseObject = (text: string): Readonly<Record<string, unknown>> | undefined =>
{
    try
    {
        const parsed: unknown = JSON.parse(text);

        return isRecord(parsed) ? parsed : undefined;
    }
    catch
    {
        return undefined;
    }
};

/** 끝에서 몇 글자까지 덜어 보며 닫아 읽는다. 끝에서 덜어 내는 길이에 상한을 두어 긴 넣은 값에서도 빨리 끝난다 */
const MAX_TRIM = 64;

/** 모델이 쓰는 중인 넣은 값을 닫아 객체로 읽는다. 객체가 아니면 `undefined` */
export const recoverJson = (text: string): Readonly<Record<string, unknown>> | undefined =>
{
    const trimmed = text.trimEnd();

    if (!trimmed.trimStart().startsWith("{"))
    {
        return undefined;
    }

    for (let cut = 0; cut <= Math.min(MAX_TRIM, trimmed.length - 1); cut += 1)
    {
        const prefix = trimmed.slice(0, trimmed.length - cut).replace(/[\s,:]+$/, "");
        const parsed = parseObject(`${prefix}${closersOf(prefix)}`);

        if (parsed !== undefined)
        {
            return parsed;
        }
    }

    return undefined;
};
