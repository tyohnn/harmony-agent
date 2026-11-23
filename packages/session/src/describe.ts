import type { SessionEvent, Widening } from "./events";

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

/** 더 넓은 자리에 쓰는 질문의 제목. 어디에 쓰려는지를 그 자리의 이름으로 묻는다 */
const wideningTitle = (widening: Widening): string =>
{
    switch (widening.place)
    {
        case "space":
            return `${widening.name} 공간에 써도 될까요?`;
        case "channel":
            return `${widening.name} 채널에 써도 될까요?`;
        case "org-memory":
            return "조직 공개 기억에 써도 될까요?";
        case "channel-memory":
            return `${widening.name} 채널의 기억에 써도 될까요?`;
        case "browser-site":
            return `내 브라우저로 ${widening.name} 사이트를 열어도 될까요?`;
    }
};

/**
 * 더 넓은 자리에 쓰는 질문에 함께 보이는 한 줄. DM 은 그 사람만 보는 대화라서, 허락하면 무엇이 달라지는지(다른 사람도 본다)를 알린다.
 * 화면의 글이라 해요체다.
 */
export const WIDENING_NOTE = "다른 사람도 볼 수 있는 자리예요.";

/** 사람의 브라우저로 처음 가는 사이트를 물을 때의 한 줄(2026-11-09). 허락하면 그 사이트는 다음부터 묻지 않는다 */
export const BROWSER_SITE_NOTE = "허락하면 모든 조직에서 이 사이트는 다음부터 묻지 않아요.";

/** 승인 카드에 함께 보일 한 줄 */
export const wideningNote = (widening: Widening): string => (widening.place === "browser-site" ? BROWSER_SITE_NOTE : WIDENING_NOTE);

/**
 * 승인을 물을 때의 제목. 화면의 글이라 해요체다.
 *
 * ⚠ DM 의 에이전트가 더 넓은 자리에 쓰려 해서 묻는 것(`widening`)이면 도구가 아니라 그 자리의 이름으로 묻는다(2026-11-06).
 */
export const approvalTitle = (toolName: string, input: Readonly<Record<string, unknown>>, widening?: Widening): string =>
{
    if (widening !== undefined)
    {
        return wideningTitle(widening);
    }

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
    ["old_string", "삭제할 글"],
    ["new_string", "넣을 글"],
    ["content", "내용"],
    ["url", "주소"],
];

export interface ApprovalItem
{
    readonly label: string;
    readonly value: string;
}

/** 더 넓은 자리에 쓰는 질문이 먼저 보이는 칸: 쓰려는 파일, 남기려는 말의 앞부분 */
const wideningItems = (widening: Widening | undefined): ReadonlyArray<ApprovalItem> =>
    widening === undefined
        ? []
        : [
            ...(widening.file === undefined ? [] : [{ label: "파일", value: widening.file }]),
            ...(widening.message === undefined ? [] : [{ label: "메시지", value: widening.message }]),
        ];

/**
 * ⚠ 더 넓은 자리에 쓰는 질문(`widening`)이면 쓰려는 파일이나 말을 먼저 보이고, 도구 입력의 파일 칸은 겹치므로 빼고 나머지(내용 등)를 보인다.
 */
export const approvalItems = (input: Readonly<Record<string, unknown>>, options: { readonly full?: boolean } = {}, widening?: Widening): ReadonlyArray<ApprovalItem> =>
    [...wideningItems(widening), ...APPROVAL_FIELDS.filter(([key]) => !(key === "file_path" && widening?.file !== undefined)).flatMap(([key, label]) =>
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
    })];

const flat = (text: string): string => text.replace(/\s+/g, " ");

/**
 * 이벤트 사이드 패널의 한 줄. 개발 도구라 이벤트의 이름(`kind`)을 그대로 보이고, 옆에 무엇에 대한 이벤트인지 짧게 붙인다.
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
        case "apps.missing":
            return event.apps.join(", ");
        case "drive.synced":
            return `올림 ${event.uploaded.length} · 사본 ${event.copied.length} · 올리지 않음 ${event.held.length}`;
        case "channel.briefed":
            return `${event.mode === "first" ? "첫 턴" : event.mode === "delta" ? "새 메시지" : event.mode === "dm" ? "DM" : "채널 세션"} · 약 ${event.tokens.toLocaleString("en-US")} 토큰${event.cut.length === 0 ? "" : ` · 줄임 ${event.cut.length}`}`;
        case "memory.loaded":
            return `${event.mode === "fixed" ? "고정" : "바뀜"} · 파일 ${event.files.length}개`;
        case "channel.noted":
            return `${short(flat(event.title), 32)} · ${event.agent}`;
        case "thread.completed":
            return event.by;
        case "task.released":
            return `${short(flat(event.title), 32)} · ${short(flat(event.reason), 48)}`;
        case "tasks.background":
            return event.tasks.map((task) => task.description).join(", ") || "없음";
        case "files.changed":
            return `파일 ${event.files.length}개`;
        case "turn.interrupted":
            return "멈춤";
        case "turn.sliced":
            return event.reason === "approval" ? "사람의 답을 기다리며 멈춤" : `조각 끝 · 다시 보낼 호출 ${event.retry.length}개`;
        case "app.widget":
            return `${event.appId} · ${event.tool}`;
        case "app.state":
            return event.toolUseId;
        case "app.context":
            return event.text === "" ? "비움" : short(flat(event.text), 48);
        case "app.call":
            return `${event.appId} · ${event.tool}`;
        case "app.input":
            return short(flat(JSON.stringify(event.arguments)), 48);
        case "app.file":
            return `${event.name} · ${event.fileId}`;
        case "tool.called":
            return describeCall(event.name, event.input);
        case "tool.returned":
            return event.isError ? "오류" : short(flat(event.output), 48);
        case "permission.asked":
            return describeCall(event.toolName, event.input);
        case "permission.answered":
            return event.decision === "deny" ? "거부" : event.decision === "always" ? "항상 허용" : "승인";
        case "question.asked":
            return short(flat(event.questions.map((question) => question.question).join(" · ")), 48);
        case "question.answered":
            return event.skipped === true ? "건너뜀" : short(flat(Object.values(event.answers).join(" · ")), 48);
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

/** 접힌 도구 호출 패키지의 한 줄. 실물은 종류별로 센다(「생성됨 파일 8개, 실행됨 명령 11개, 3개 실패 · +1230 −0」) */
export interface CallsSummary
{
    readonly text: string;
    readonly added: number;
    readonly removed: number;
}

type SummaryCall = { readonly name: string; readonly input: Readonly<Record<string, unknown>>; readonly status: string; readonly output?: string };

/** 끝의 줄바꿈 하나는 줄로 세지 않는다. 빈 글은 0 줄이다 */
const linesOf = (text: string): ReadonlyArray<string> => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));

/** 가운데 칸이 이보다 많으면 공통 부분열을 찾지 않는다. 편집 하나의 글은 대개 수십 줄이라 이 한도에 연결할 수 없는다 */
const LCS_LIMIT = 1_000_000;

/** 두 줄 목록의 가장 긴 공통 부분열의 길이. 한 줄씩만 들고 센다 */
const commonLines = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): number =>
{
    let previous: ReadonlyArray<number> = new Array<number>(b.length + 1).fill(0);

    for (const line of a)
    {
        const current = [0];

        b.forEach((other, index) =>
        {
            current.push(line === other ? (previous[index] ?? 0) + 1 : Math.max(previous[index + 1] ?? 0, current[index] ?? 0));
        });
        previous = current;
    }

    return previous[b.length] ?? 0;
};

/**
 * 고치기 전과 뒤의 글에서 넣은 줄과 삭제한 줄을 센다. git 의 numstat 처럼 같은 줄은 세지 않는다.
 *
 * ⚠ **삭제할 글을 통째로 삭제한 줄로 세지 않는다.** 모델은 고칠 자리를 하나로 집으려고 앞뒤의 줄을 삭제할 글에 함께 넣는다. 그 줄까지
 *    세면 한 줄을 더한 편집이 「+3 −2」가 된다. 앞뒤의 같은 줄을 떼고, 남은 가운데에서 공통 부분열을 뺀다.
 */
const lineDiff = (before: string, after: string): { readonly added: number; readonly removed: number } =>
{
    const a = linesOf(before);
    const b = linesOf(after);
    let start = 0;
    let end = 0;

    while (start < a.length && start < b.length && a[start] === b[start])
    {
        start += 1;
    }

    while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end])
    {
        end += 1;
    }

    const left = a.slice(start, a.length - end);
    const right = b.slice(start, b.length - end);
    const common = left.length * right.length > LCS_LIMIT ? 0 : commonLines(left, right);

    return { added: right.length - common, removed: left.length - common };
};

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

/** 호출 하나가 바꾼 줄 수. 만들기는 모두 넣은 줄이고, 편집은 삭제할 글과 넣을 글을 견준다 */
const changedLines = (call: SummaryCall): { readonly added: number; readonly removed: number } =>
{
    const { input } = call;

    switch (call.name)
    {
        case "Write":
            return { added: linesOf(textOf(input["content"])).length, removed: 0 };
        case "Edit":
            return lineDiff(textOf(input["old_string"]), textOf(input["new_string"]));
        case "MultiEdit":
        {
            const edits: ReadonlyArray<unknown> = Array.isArray(input["edits"]) ? input["edits"] : [];

            return edits.reduce<{ added: number; removed: number }>((sum, edit) =>
            {
                const one = typeof edit === "object" && edit !== null && "old_string" in edit && "new_string" in edit
                    ? lineDiff(textOf(edit.old_string), textOf(edit.new_string))
                    : { added: 0, removed: 0 };

                return { added: sum.added + one.added, removed: sum.removed + one.removed };
            }, { added: 0, removed: 0 });
        }
        default:
            return { added: 0, removed: 0 };
    }
};

/** 파일을 세는 종류다. 같은 파일을 두 번 다뤄도 하나로 센다 */
const FILE_KINDS: Readonly<Record<string, string>> = { Write: "created", Edit: "edited", MultiEdit: "edited", NotebookEdit: "edited", Read: "read" };

const kindOf = (name: string): string =>
    FILE_KINDS[name] ?? (name === "Bash" ? "command" : name === "Grep" || name === "Glob" ? "search" : name === "Task" || name === "Agent" ? "agent" : `tool:${name}`);

const FILE_VERBS: Readonly<Record<string, string>> = { created: "생성됨", edited: "편집함", read: "읽음", both: "생성됨 및 편집함" };

interface Tally
{
    kind: string;
    first: number;
    count: number;
    readonly files: Set<string>;
}

const sameFiles = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((path) => b.has(path));

/**
 * 접힌 도구 호출 패키지의 한 줄과 바꾼 줄 수. 실물 앱의 화면 사진에 보인 줄 다섯(2026-11-05)에서 규칙을 읽었다.
 *
 * - 종류는 처음 나온 차례대로 쉼표로 잇는다. 명령은 호출의 수(「실행됨 명령 11개」)를, 파일은 서로 다른 파일의 수(「생성됨 파일 8개」)를 센다.
 * - 같은 파일들을 만들고 고쳤으면 「생성됨 및 편집함 apps.test.ts」 하나로 묶는다. 만든 파일과 고친 파일이 다르면 따로 센다.
 * - 실패는 끝에 「, 3개 실패」로 붙인다. 줄 수는 화면이 따로 그린다(「+1230 −0」).
 *
 * ⚠ 아래는 화면 사진에 없어서 추측한 규칙이다. 실물에서 다른 모양을 보면 테스트 이름부터 고친다.
 *    - 파일 이름은 종류가 둘 이하일 때만 쓴다. 종류가 넷인 사진은 파일이 하나여도 「읽음 파일 1개」였고, 종류가 둘인 사진 둘은 이름을 썼다.
 *    - 종류가 하나면 실패를 괄호에 넣는다(「실행됨 명령 4개 (1개 실패)」). 그 사진만 종류가 하나였다.
 *    - 실패는 도구가 오류로 답한 것(`failed`)만 센다. 사람이 거절한 것(`rejected`)은 세지 않는다.
 *    - 실패하거나 거절된 호출은 파일을 바꾸지 않았으므로 줄 수에 넣지 않는다. 실행 중인 호출은 넣는다.
 *    - 검색(`Grep` · `Glob`)은 「검색함 패턴 N개」, 하위 에이전트(`Task` · `Agent`)는 「실행됨 하위 에이전트 N개」, 그 밖의 도구는
 *      「사용함 <도구> N번」이다.
 */
export const callsSummary = (calls: ReadonlyArray<SummaryCall>): CallsSummary =>
{
    const tallies = new Map<string, Tally>();
    let added = 0;
    let removed = 0;

    calls.forEach((call, index) =>
    {
        const kind = kindOf(call.name);
        const tally = tallies.get(kind) ?? { kind, first: index, count: 0, files: new Set<string>() };
        const path = textOf(call.input["file_path"]) || textOf(call.input["notebook_path"]) || `#${index}`;

        tally.count += 1;

        if (FILE_KINDS[call.name] !== undefined)
        {
            tally.files.add(path);
        }

        tallies.set(kind, tally);

        if (call.status !== "failed" && call.status !== "rejected")
        {
            const lines = changedLines(call);

            added += lines.added;
            removed += lines.removed;
        }
    });

    const created = tallies.get("created");
    const edited = tallies.get("edited");

    if (created !== undefined && edited !== undefined && sameFiles(created.files, edited.files))
    {
        tallies.delete("edited");
        created.kind = "both";
        created.first = Math.min(created.first, edited.first);
    }

    const ordered = [...tallies.values()].sort((a, b) => a.first - b.first);
    const named = ordered.length <= 2;
    const parts = ordered.map((tally): string =>
    {
        const verb = FILE_VERBS[tally.kind];

        if (verb !== undefined)
        {
            const [only] = [...tally.files];

            return tally.files.size === 1 && named && only !== undefined && !only.startsWith("#") ? `${verb} ${basename(only)}` : `${verb} 파일 ${tally.files.size}개`;
        }

        switch (tally.kind)
        {
            case "command":
                return `실행됨 명령 ${tally.count}개`;
            case "search":
                return `검색함 패턴 ${tally.count}개`;
            case "agent":
                return `실행됨 하위 에이전트 ${tally.count}개`;
            default:
                return `사용함 ${tally.kind.slice("tool:".length)} ${tally.count}번`;
        }
    });
    const failed = calls.filter((call) => call.status === "failed").length;
    const text = parts.join(", ");

    if (failed === 0)
    {
        return { text, added, removed };
    }

    return { text: parts.length === 1 ? `${text} (${failed}개 실패)` : `${text}, ${failed}개 실패`, added, removed };
};
