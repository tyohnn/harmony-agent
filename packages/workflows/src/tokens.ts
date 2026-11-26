/**
 * 워크플로 코드를 검사하려고 자르는 낱말. 문법을 다 읽는 파서가 아니라, 글자열 · 주석 · 정규식 안의 글을 코드로 잘못 보지 않을 만큼만 자른다.
 * ⚠ 이 검사는 배포하는 에이전트에게 실행 전에 알려 주는 첫 겹이다. 경계는 인터프리터가 지킨다(그 안에는 fetch · 시계 · 난수 · import 가 없다).
 */
export interface Token
{
    readonly kind: "ident" | "punct" | "string" | "number" | "template";
    readonly text: string;
    readonly line: number;
}

export type TokenizeResult = { readonly tokens: ReadonlyArray<Token> } | { readonly unterminated: number };

/** 이 낱말 뒤의 `/` 는 나눗셈이 아니라 정규식의 시작이다 */
const REGEX_AFTER_WORD = new Set(["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "instanceof", "yield", "await"]);

const isIdentStart = (ch: string): boolean => /[A-Za-z_$À-￿]/.test(ch);
const isIdentPart = (ch: string): boolean => /[A-Za-z0-9_$À-￿]/.test(ch);

export const tokenize = (source: string): TokenizeResult =>
{
    const tokens: Array<Token> = [];
    /** 템플릿 글자열의 `${` 안에서 연 중괄호의 깊이. 맨 위가 0 이 된 `}` 는 템플릿으로 돌아간다 */
    const templateDepth: Array<number> = [];
    let line = 1;
    let i = 0;

    const regexAllowed = (): boolean =>
    {
        const last = tokens[tokens.length - 1];
        if (last === undefined)
        {
            return true;
        }

        if (last.kind === "ident")
        {
            return REGEX_AFTER_WORD.has(last.text);
        }

        return last.kind === "punct" && ![")", "]", "}"].includes(last.text);
    };

    /** 템플릿 글자열의 글 부분을 `` ` `` 나 `${` 까지 읽는다. 끝나지 않으면 -1 */
    const readTemplateText = (): number =>
    {
        const start = line;
        while (i < source.length)
        {
            const ch = source[i] as string;
            if (ch === "\\")
            {
                i += 2;
                continue;
            }

            if (ch === "\n")
            {
                line += 1;
            }

            if (ch === "`")
            {
                i += 1;
                tokens.push({ kind: "template", text: "", line: start });

                return 0;
            }

            if (ch === "$" && source[i + 1] === "{")
            {
                i += 2;
                templateDepth.push(0);
                tokens.push({ kind: "punct", text: "(", line });

                return 0;
            }

            i += 1;
        }

        return -1;
    };

    while (i < source.length)
    {
        const ch = source[i] as string;
        const next = source[i + 1];

        if (ch === "\n")
        {
            line += 1;
            i += 1;
        }
        else if (/\s/.test(ch))
        {
            i += 1;
        }
        else if (ch === "/" && next === "/")
        {
            while (i < source.length && source[i] !== "\n")
            {
                i += 1;
            }
        }
        else if (ch === "/" && next === "*")
        {
            const start = line;
            const end = source.indexOf("*/", i + 2);
            if (end === -1)
            {
                return { unterminated: start };
            }

            line += source.slice(i, end).split("\n").length - 1;
            i = end + 2;
        }
        else if (ch === "\"" || ch === "'")
        {
            const start = line;
            let text = "";
            i += 1;
            while (i < source.length && source[i] !== ch)
            {
                if (source[i] === "\n")
                {
                    return { unterminated: start };
                }

                if (source[i] === "\\")
                {
                    text += source[i + 1] ?? "";
                    i += 2;
                    continue;
                }

                text += source[i];
                i += 1;
            }

            if (i >= source.length)
            {
                return { unterminated: start };
            }

            i += 1;
            tokens.push({ kind: "string", text, line: start });
        }
        else if (ch === "`")
        {
            const start = line;
            i += 1;
            if (readTemplateText() === -1)
            {
                return { unterminated: start };
            }
        }
        else if (ch === "}" && templateDepth.length > 0 && templateDepth[templateDepth.length - 1] === 0)
        {
            const start = line;
            templateDepth.pop();
            tokens.push({ kind: "punct", text: ")", line });
            i += 1;
            if (readTemplateText() === -1)
            {
                return { unterminated: start };
            }
        }
        else if (ch === "/" && regexAllowed())
        {
            const start = line;
            let inClass = false;
            i += 1;
            while (i < source.length && (source[i] !== "/" || inClass))
            {
                if (source[i] === "\n")
                {
                    return { unterminated: start };
                }

                if (source[i] === "\\")
                {
                    i += 2;
                    continue;
                }

                inClass = source[i] === "[" ? true : source[i] === "]" ? false : inClass;
                i += 1;
            }

            if (i >= source.length)
            {
                return { unterminated: start };
            }

            i += 1;
            while (i < source.length && /[a-z]/.test(source[i] as string))
            {
                i += 1;
            }

            tokens.push({ kind: "string", text: "", line: start });
        }
        else if (isIdentStart(ch))
        {
            let text = "";
            while (i < source.length && isIdentPart(source[i] as string))
            {
                text += source[i];
                i += 1;
            }

            tokens.push({ kind: "ident", text, line });
        }
        else if (/[0-9]/.test(ch) || (ch === "." && next !== undefined && /[0-9]/.test(next)))
        {
            let text = "";
            while (i < source.length && /[0-9A-Za-z_.]/.test(source[i] as string))
            {
                text += source[i];
                i += 1;
            }

            tokens.push({ kind: "number", text, line });
        }
        else
        {
            if (templateDepth.length > 0)
            {
                const top = templateDepth.length - 1;
                templateDepth[top] = (templateDepth[top] as number) + (ch === "{" ? 1 : ch === "}" ? -1 : 0);
            }

            const three = source.slice(i, i + 3);
            const text = three === "..." ? three : ch === "?" && next === "." ? "?." : ch;
            tokens.push({ kind: "punct", text, line });
            i += text.length;
        }
    }

    return templateDepth.length > 0 ? { unterminated: line } : { tokens };
};
