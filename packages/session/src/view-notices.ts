import type { SessionEvent } from "./events";
import { callOf } from "./view-calls";
import type { SessionView } from "./view-state";

/**
 * 화면 상태를 접는 일 가운데 대화에 한 줄로 서는 알림: 말을 전했다 · 스레드를 끝냈다 · 드라이브에 올렸다, 그리고 메모리 줄의 이름. `reduce`(`./view`)만 쓴다.
 */

const RELAY_TOOLS: ReadonlySet<string> = new Set(["mcp__os__coordinator_send", "mcp__os__thread_send"]);

/**
 * 담당한 세션이 멈춰 커널이 그 작업을 할 일로 돌리거나 막았다는 한 줄(2026-11-23, 보드 3단계). 세션의 대화(`reduce`)와 커널의 스레드 말(`threadLines`)이 함께 쓴다.
 * 이유는 커널이 정한 문장이라 날것의 오류가 실리지 않는다
 */
export const taskStopNotice = (event: Pick<Extract<SessionEvent, { kind: "task.stopped" }>, "title" | "outcome" | "reason">): string =>
    (event.outcome === "released" ? `「${event.title}」 작업을 할 일로 돌렸어요. ${event.reason}` : `「${event.title}」 작업이 막혔어요. ${event.reason}`);

/** 말을 전하는 도구의 답에서 받는 이의 이름을 읽는다. 읽지 못하면 `undefined` 다 */
const relayedTo = (output: string): string | undefined =>
{
    try
    {
        const parsed: unknown = JSON.parse(output);

        return typeof parsed === "object" && parsed !== null && "to" in parsed && typeof parsed.to === "string" && parsed.to !== "" ? parsed.to : undefined;
    }
    catch
    {
        return undefined;
    }
};

/** 스레드를 끝내는 시스템 도구(10c-5). 성공하면 「완료했어요: 결과」 한 줄이 선다 */
const DONE_TOOL = "mcp__os__thread_done";

/** 말을 전하는 도구 · 스레드를 끝내는 도구가 성공했으면 그 호출 뒤에 한 줄을 세운다 */
export const relayNotice = (view: SessionView, event: Extract<SessionEvent, { kind: "tool.returned" }>): SessionView =>
{
    const call = callOf(view, event.toolUseId);

    if (!event.isError && call?.status === "succeeded" && call.name === DONE_TOOL)
    {
        const result = typeof call.input.result === "string" ? call.input.result.replace(/\s+/g, " ").trim() : "";

        return { ...view, turns: [...view.turns, { kind: "notice", id: `done:${event.toolUseId}`, text: result === "" ? "완료했어요" : `완료했어요: ${result}` }] };
    }

    // ⚠ 메모리 도구가 메모리에 쓰면 그 자리에서 알린다(2026-11-09). 메모리를 드라이브의 `memory/` 와 메모리 도구로 옮긴 뒤로는 턴 끝의 `memory.written` 을
    //    내는 곳이 없어, 이 알림이 실물 세션에서 서지 않았다. 삭제 · 읽기는 「적었다」가 아니라 알리지 않는다
    const written = !event.isError && call?.status === "succeeded" ? memoryWritten(call.name, call.input) : undefined;

    if (written !== undefined)
    {
        return { ...view, turns: [...view.turns, { kind: "notice", id: `memory:${event.toolUseId}`, text: `메모리에 적었어요 · ${memoryLabel(written)}` }] };
    }

    if (event.isError || call === undefined || call.status !== "succeeded" || !RELAY_TOOLS.has(call.name))
    {
        return view;
    }

    const to = relayedTo(event.output);

    return { ...view, turns: [...view.turns, { kind: "notice", id: `relayed:${event.toolUseId}`, text: to === undefined ? "말을 전했어요" : `${to}에게 전했어요` }] };
};

/** 메모리 도구 가운데 메모리에 쓰는 것과 그 경로가 든 입력 칸 */
const MEMORY_WRITES: Readonly<Record<string, string>> = {
    mcp__os__memory_create: "path",
    mcp__os__memory_str_replace: "path",
    mcp__os__memory_insert: "path",
    mcp__os__memory_rename: "new_path",
};

/** 메모리 도구가 쓴 파일의 자리 안 경로(`/memories/<자리>/` 를 뗀 것). 쓰는 도구가 아니면 `undefined` 다 */
const memoryWritten = (name: string, input: Readonly<Record<string, unknown>>): string | undefined =>
{
    const field = MEMORY_WRITES[name];
    const path = field === undefined ? undefined : input[field];

    return typeof path === "string" ? path.replace(/^\/memories\/(?:team\/[^/]+|[^/]+)\//u, "") : undefined;
};

/** 대화의 메모리 줄에 서는 이름. `MEMORY.md` 는 「핵심 메모리」, 나머지는 `memory/` 와 확장자 `.md` 를 뗀다 */
export const memoryLabel = (path: string): string =>
{
    const bare = path.replace(/^memory\//u, "");

    return bare === "MEMORY.md" ? "핵심 메모리" : bare.replace(/\.md$/u, "");
};

/** 드라이브에 올리지 않은 이유의 글. 알림은 이유마다 하나다 */
const HELD_TEXT = {
    wider: "더 많은 사람이 보는 공간이라 올리지 않았어요",
    readonly: "읽기만 하는 공간이라 올리지 않았어요",
    conflict: "다른 사람이 먼저 고쳤는데 사본도 업로드하지 못했어요",
    invalid: "크기나 이름 · 형식이 맞지 않아 업로드하지 못했어요",
    outside: "새 파일을 둘 수 없는 폴더라 업로드하지 못했어요",
    // ⚠ 서버가 이 파일들에 답하지 않아 실행기가 맞춘 목록을 그대로 두고 다음 턴에 다시 보낸다(`seat-drive.ts`)
    unreachable: "드라이브에 연결하지 못해 다음 턴에 다시 업로드해요",
} as const;

/** 알림 한 줄에 적는 파일의 수. 넘으면 「외 N개」로 줄인다 */
const NOTICE_FILES = 3;

/** 턴 끝에 드라이브에 업로드한 것의 알림들(실행 구조 C-3). 업로드한 것 → 사본 → 올리지 않은 것을 이유마다 차례로 세우고, 빈 묶음은 세우지 않는다 */
export const driveNotices = (view: SessionView, event: Extract<SessionEvent, { kind: "drive.synced" }>): SessionView =>
{
    const at = view.turns.length;
    // ⚠ 경로의 첫 마디(`project/` · `team/<slug>/` …)는 가장 길게 맞는 공간의 이름으로 바꾼다
    const spaces = [...(event.spaces ?? [])].sort((left, right) => right.folder.length - left.folder.length);
    const label = (file: string): string =>
    {
        const space = spaces.find((each) => file.startsWith(`${each.folder}/`));

        return space === undefined ? file : `${space.name}/${file.slice(space.folder.length + 1)}`;
    };
    const listed = (files: ReadonlyArray<string>): string =>
    {
        const shown = files.slice(0, NOTICE_FILES).map(label).join(", ");

        return files.length > NOTICE_FILES ? `${shown} 외 ${files.length - NOTICE_FILES}개` : shown;
    };
    const groups: ReadonlyArray<readonly [string, string, ReadonlyArray<string>]> = [
        ["uploaded", "드라이브에 업로드했어요", event.uploaded],
        ["copied", "다른 사람이 먼저 고쳐서 사본으로 업로드했어요", event.copied.map((each) => each.copy)],
        ...(["wider", "readonly", "conflict", "invalid", "outside", "unreachable"] as const).map((reason) => [reason, HELD_TEXT[reason], event.held.filter((each) => each.reason === reason).map((each) => each.file)] as const),
    ];
    const notices = groups.filter(([, , files]) => files.length > 0).map(([key, text, files]) => ({ kind: "notice" as const, id: `drive:${at}:${key}`, text: `${text} · ${listed(files)}` }));

    return notices.length === 0 ? view : { ...view, turns: [...view.turns, ...notices] };
};
