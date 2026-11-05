import type { SessionEvent } from "./events";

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
 * ⚠ 긴 글은 앞의 200자만 보인다. `full` 이면 자르지 않는다. 승인 카드는 자르지 않고 줄을 바꿔 다 보인다(사람의 요청, 2026-11-04).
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

export const approvalItems = (input: Readonly<Record<string, unknown>>, options: { readonly full?: boolean } = {}): ReadonlyArray<ApprovalItem> =>
    APPROVAL_FIELDS.flatMap(([key, label]) =>
    {
        const value = input[key];

        if (typeof value !== "string" || value === "")
        {
            return [];
        }

        if (key === "file_path")
        {
            return [{ label, value: options.full === true ? value : basename(value) }];
        }

        return [{ label, value: options.full === true ? value : short(value, 200) }];
    });

const flat = (text: string): string => text.replace(/\s+/g, " ");

/**
 * 사건 곁칸의 한 줄. 개발 도구라 사건의 이름(`kind`)을 그대로 보이고, 옆에 무엇에 대한 사건인지 짧게 붙인다.
 */
export const eventDetail = (event: SessionEvent): string =>
{
    switch (event.kind)
    {
        case "session.started":
            return `${event.model} · 도구 ${event.tools.length}개`;
        case "user.said":
        case "user.queued":
        case "assistant.text":
        case "assistant.delta":
            return short(flat(event.text), 48);
        case "user.unqueued":
            return event.queueId;
        case "context.measured":
            return `${event.tokens.toLocaleString("en-US")} 토큰`;
        case "context.usage":
            return `${event.percentage}% · ${event.totalTokens} / ${event.maxTokens} 토큰`;
        case "memory.written":
            return event.paths.join(", ");
        case "tasks.background":
            return event.tasks.map((task) => task.description).join(", ") || "없음";
        case "files.changed":
            return `파일 ${event.files.length}개`;
        case "turn.interrupted":
            return "멈춤";
        case "tool.called":
            return describeCall(event.name, event.input);
        case "tool.returned":
            return event.isError ? "오류" : short(flat(event.output), 48);
        case "permission.asked":
            return describeCall(event.toolName, event.input);
        case "permission.answered":
            return event.decision === "deny" ? "거부" : event.decision === "always" ? "항상 허용" : "승인";
        case "hook":
            return event.name;
        case "sdk.other":
            return event.subtype === undefined ? event.type : `${event.type} · ${event.subtype}`;
        case "session.finished":
            return `${event.turns}턴 · ${event.costUsd.toFixed(3)} USD`;
        case "session.failed":
            return short(event.message, 48);
    }
};

/** 접힌 도구 호출 묶음의 한 줄. 실물은 종류별로 센다(「생성됨 파일 8개, 실행됨 명령 11개, 3개 실패 · +1230 −0」) */
export interface CallsSummary
{
    readonly text: string;
    readonly added: number;
    readonly removed: number;
}

export const callsSummary = (calls: ReadonlyArray<{ readonly name: string; readonly input: Readonly<Record<string, unknown>>; readonly status: string; readonly output?: string }>): CallsSummary =>
    ({ text: `도구 ${calls.length}번`, added: 0, removed: 0 });
