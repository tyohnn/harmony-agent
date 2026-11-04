/**
 * 도구 호출을 사람이 읽는 한 줄로 옮긴다. 클로드 코드가 `Read(README.md)` 처럼 도구 이름과 대상을 함께 보이는 것을 따른다.
 *
 * ⚠ 대상은 도구 입력의 알려진 칸에서만 꺼낸다. 모르는 도구는 이름만 보인다.
 */
const TARGET_KEYS = ["file_path", "path", "command", "pattern", "url", "query", "description"] as const;

const basename = (path: string): string => path.split("/").filter((part) => part !== "").at(-1) ?? path;

const short = (text: string, max = 60): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export const callTarget = (input: Readonly<Record<string, unknown>>): string | undefined =>
{
    for (const key of TARGET_KEYS)
    {
        const value = input[key];

        if (typeof value === "string" && value !== "")
        {
            return key === "file_path" || key === "path" ? basename(value) : short(value.split("\n")[0] ?? value);
        }
    }

    return undefined;
};

export const describeCall = (name: string, input: Readonly<Record<string, unknown>>): string =>
{
    const target = callTarget(input);

    return target === undefined ? name : `${name}(${target})`;
};

/** 도구 입력을 사람에게 보일 글로 바꾼다. 줄바꿈과 들여쓰기를 살린 JSON 이다 */
export const formatInput = (input: Readonly<Record<string, unknown>>): string => JSON.stringify(input, null, 2);

const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);

/** 승인을 물을 때의 제목. 화면의 글이라 해요체다 */
export const approvalTitle = (toolName: string, input: Readonly<Record<string, unknown>>): string =>
{
    const target = callTarget(input);

    if (EDIT_TOOLS.has(toolName))
    {
        return target === undefined ? "파일을 고쳐도 될까요?" : `${target} 파일을 고쳐도 될까요?`;
    }

    if (toolName === "Bash")
    {
        return "이 명령을 실행해도 될까요?";
    }

    return `${toolName} 도구를 써도 될까요?`;
};

/**
 * 승인을 물을 때 함께 보일 칸. 무엇을 바꾸려는지 사람이 판단할 만큼만 보인다.
 *
 * ⚠ 긴 글은 앞의 200자만 보인다. 다 보려면 도구 호출 줄을 펼친다.
 */
const APPROVAL_FIELDS: ReadonlyArray<readonly [string, string]> = [
    ["file_path", "파일"],
    ["command", "명령"],
    ["old_string", "지울 글"],
    ["new_string", "넣을 글"],
    ["content", "내용"],
    ["url", "주소"],
];

export interface ApprovalItem
{
    readonly label: string;
    readonly value: string;
}

export const approvalItems = (input: Readonly<Record<string, unknown>>): ReadonlyArray<ApprovalItem> =>
    APPROVAL_FIELDS.flatMap(([key, label]) =>
    {
        const value = input[key];

        if (typeof value !== "string" || value === "")
        {
            return [];
        }

        return [{ label, value: key === "file_path" ? basename(value) : short(value, 200) }];
    });
