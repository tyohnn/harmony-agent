import type { ThreadLine } from "./channel-briefing";
import { clipTokens, DIGEST_TOKEN_LIMIT, localDay, localTime, roughTokens, THREAD_FILE_TOKEN_LIMIT } from "./channel-memory";

/**
 * 스레드의 차례가 끝날 때 커널이 쓰는 두 층(10c): 그날 일지에 덧붙이는 몇 줄과, 스레드 하나의 상세 파일
 * (`docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 3번).
 *
 * ⚠ **모델을 부르지 않고 사건에서 옮긴다.** 받은 일은 그 차례의 사람의 말, 결과는 그 차례의 마지막 답, 파일은 그 차례에 드라이브에 쓴
 *    판이다. 무엇을 정했는지 골라 요약에 올리는 일은 코디네이터가 `summary.update` 로 한다.
 * ⚠ 일지는 하루 상한을 넘으면 차례마다 한 줄의 색인만 더하고, 그마저 넘으면 더하지 않는다. 스레드 파일은 늘 남아 있어 잃는 것은 없다.
 */

/** 그 차례에 드라이브에 쓴 판 하나 */
export interface WrittenFile
{
    readonly space: string;
    readonly path: string;
    readonly version: number;
}

/** 끝난 차례 하나 */
export interface FinishedTurn
{
    readonly at: Date;
    readonly agent: string;
    readonly title: string;
    /** 그 차례에 받은 말 */
    readonly asked: string;
    /** 그 차례의 마지막 답. 실패한 차례면 실패의 까닭이다 */
    readonly result: string;
    readonly failed: boolean;
    readonly files: ReadonlyArray<WrittenFile>;
    readonly threadPath: string;
}

const oneLine = (text: string, limit: number): string =>
{
    const flat = text.replace(/\s+/g, " ").trim();
    const kept = clipTokens(flat, limit);

    return kept.length < flat.length ? `${kept}…` : kept;
};

const filesText = (files: ReadonlyArray<WrittenFile>): string => files.map((file) => `${file.path}(판 ${file.version})`).join(", ");

/** 일지에 덧붙이는 몇 줄 */
export const digestEntry = (turn: FinishedTurn, timezone: string): string =>
    [
        `## ${localTime(turn.at, timezone)} ${turn.agent} · ${turn.title}`,
        `- 받은 일: ${oneLine(turn.asked, 120) || "(말 없음)"}`,
        `- ${turn.failed ? "실패" : "결과"}: ${oneLine(turn.result, 200) || "(답 없음)"}`,
        ...(turn.files.length === 0 ? [] : [`- 파일: ${filesText(turn.files)}`]),
        `- 스레드: ${turn.threadPath}`,
    ].join("\n");

/** 일지의 한 줄 색인. 하루 상한을 넘은 뒤에 쓴다 */
export const digestIndexLine = (turn: FinishedTurn, timezone: string): string =>
    `- ${localTime(turn.at, timezone)} ${turn.agent} · ${turn.title} → ${turn.threadPath}`;

export type DigestAppend =
    | { readonly kind: "appended" | "indexed"; readonly content: string; readonly added: string }
    | { readonly kind: "full" };

const digestHead = (day: string): string => `# ${day} 채널 일지\n\n스레드의 차례가 끝날 때마다 몇 줄씩 더해요. 하루 끝에 코디네이터가 정리해요.\n`;

/**
 * 그날 일지에 차례 하나를 더한 글. 파일이 없으면 머리를 세운다.
 *
 * ⚠ 하루 상한(`DIGEST_TOKEN_LIMIT`)을 넘으면 몇 줄 대신 한 줄의 색인(`indexed`)을, 그마저 넘으면 더하지 않는다(`full`).
 */
export const appendDigest = (existing: string | undefined, turn: FinishedTurn, day: string, timezone: string): DigestAppend =>
{
    const base = existing === undefined || existing.trim() === "" ? digestHead(day) : existing.replace(/\s*$/, "\n");
    const entry = digestEntry(turn, timezone);
    const full = `${base}\n${entry}\n`;

    if (roughTokens(full) <= DIGEST_TOKEN_LIMIT)
    {
        return { kind: "appended", content: full, added: entry };
    }

    const line = digestIndexLine(turn, timezone);
    const indexed = `${base}${line}\n`;

    return roughTokens(indexed) <= DIGEST_TOKEN_LIMIT ? { kind: "indexed", content: indexed, added: line } : { kind: "full" };
};

/** 스레드 파일에 쓸 것 */
export interface ThreadDocument
{
    readonly title: string;
    readonly channel: { readonly key: string; readonly name: string };
    readonly messageId: string;
    readonly root: ThreadLine;
    /** 스레드의 모든 세션에 선 말. 차례대로다 */
    readonly lines: ReadonlyArray<ThreadLine>;
    readonly files: ReadonlyArray<WrittenFile>;
    readonly timezone: string;
}

const LINE_SHARE = 1_200;

const heading = (line: ThreadLine, timezone: string): string =>
{
    const date = new Date(line.at);
    const who = line.role === "human" ? `${line.who}(사람)` : line.role === "coordinator" ? `${line.who}(위임장)` : line.who;

    return `### ${localDay(date, timezone).slice(5)} ${localTime(date, timezone)} ${who}`;
};

const block = (line: ThreadLine, timezone: string): string =>
{
    const kept = clipTokens(line.text.trim(), LINE_SHARE);

    return `${heading(line, timezone)}\n\n${kept}${kept.length < line.text.trim().length ? "\n\n…(뒷부분 줄임)" : ""}`;
};

/**
 * 스레드 하나의 상세(마크다운). 차례가 끝날 때마다 통째로 다시 쓴다.
 *
 * ⚠ 상한(`THREAD_FILE_TOKEN_LIMIT`)을 넘으면 앞의 두 말과 최근 말을 두고 가운데를 빼 그 수를 적는다. 전체 대화는 장부에 남아
 *    `channel.read` 로 읽힌다.
 */
export const threadDocument = (doc: ThreadDocument): string =>
{
    const date = new Date(doc.root.at);
    const head = [
        `# ${doc.title}`,
        "",
        `- 채널: ${doc.channel.name}(${doc.channel.key})`,
        `- 시작: ${localDay(date, doc.timezone)} ${localTime(date, doc.timezone)} · ${doc.root.who}`,
        `- 스레드: ${doc.messageId}`,
        ...(doc.files.length === 0 ? [] : [`- 파일: ${filesText(doc.files)}`]),
        "",
        "## 처음 말",
        "",
        clipTokens(doc.root.text.trim(), LINE_SHARE),
        "",
        "## 차례",
    ].join("\n");
    const blocks = doc.lines.map((line) => block(line, doc.timezone));
    const budget = THREAD_FILE_TOKEN_LIMIT - roughTokens(head);
    const fits = (kept: ReadonlyArray<string>): boolean => roughTokens(kept.join("\n\n")) <= budget;
    let tail = blocks.length;

    while (tail > 0 && !fits([...blocks.slice(0, 2), ...blocks.slice(blocks.length - tail)]))
    {
        tail -= 1;
    }

    const shown = blocks.length <= 2 + tail
        ? blocks
        : [...blocks.slice(0, 2), `…(가운데 말 ${blocks.length - 2 - tail}개는 줄였어요. 전체는 channel_read 로 읽어요)`, ...blocks.slice(blocks.length - tail)];

    return `${head}\n\n${shown.length === 0 ? "(아직 답이 없어요)" : shown.join("\n\n")}\n`;
};
