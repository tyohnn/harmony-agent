import type { ChannelScope } from "./channel";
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

/**
 * 그날 일지의 한 줄(10c-4). 스레드의 차례가 끝나면 커널이 모델을 부르지 않고 이 한 줄만 덧붙인다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것」).
 *
 * ⚠ **스레드의 상세는 장부의 메시지가 원본이다.** 일지는 무엇이 언제 끝났는지와 그 스레드로 가는 길만 든다. 하루 끝에 코디네이터가
 *    이 일지를 읽고 요약을 고치며, 더 필요하면 링크의 `thread=<뿌리 메시지>` 로 `channel.read` 를 부른다.
 */
export interface DigestLine
{
    readonly at: Date;
    /** 그 일지가 선 채널(`team:<번호>` · `project:<번호>`). 다른 공간에 쓴 파일만 공간을 적는다 */
    readonly channel: string;
    readonly title: string;
    readonly agent: string;
    /** 스레드로 가는 링크(`threadHref`) */
    readonly href: string;
    /** 그 차례에 드라이브에 쓴 판 */
    readonly files: ReadonlyArray<WrittenFile>;
    readonly failed: boolean;
}

/** 스레드로 가는 링크. 채널 화면의 주소에 스레드의 뿌리 메시지를 붙인다. 창의 `paths.channel` 과 같은 모양이다 */
export const threadHref = (channel: ChannelScope, messageId: string): string =>
    `${channel.kind === "team" ? `/teams/${encodeURIComponent(channel.teamId)}` : `/projects/${encodeURIComponent(channel.projectId)}`}?thread=${encodeURIComponent(messageId)}`;

const linkText = (title: string): string => title.replace(/\[/g, "(").replace(/\]/g, ")").replace(/\s+/g, " ").trim();

const fileText = (file: WrittenFile, channel: string): string => (file.space === channel ? `${file.path}(판 ${file.version})` : `${file.path}(${file.space}, 판 ${file.version})`);

/** 일지의 한 줄: 때 · 링크를 단 스레드 제목 · 에이전트 · 쓴 파일(있으면) · 실패(실패한 차례면) */
export const digestLine = (line: DigestLine, timezone: string): string =>
    [
        `- ${localTime(line.at, timezone)} [${linkText(line.title)}](${line.href})`,
        line.agent,
        ...(line.files.length === 0 ? [] : [`파일: ${line.files.map((file) => fileText(file, line.channel)).join(", ")}`]),
        ...(line.failed ? ["실패"] : []),
    ].join(" · ");

export type DigestLineAppend =
    | { readonly kind: "appended"; readonly content: string; readonly added: string }
    | { readonly kind: "full" };

const lineHead = (day: string): string => `# ${day} 채널 일지\n\n스레드의 차례가 끝날 때마다 한 줄씩 더해요. 하루 끝에 코디네이터가 읽고 요약을 고쳐요.\n\n`;

/** 그날 일지에 한 줄을 더한 글. 파일이 없으면 머리를 세우고, 하루 상한(`DIGEST_TOKEN_LIMIT`)을 넘으면 더하지 않는다 */
export const appendDigestLine = (existing: string | undefined, line: string, day: string): DigestLineAppend =>
{
    const base = existing === undefined || existing.trim() === "" ? lineHead(day) : existing.replace(/\s*$/, "\n");
    const content = `${base}${line}\n`;

    return roughTokens(content) <= DIGEST_TOKEN_LIMIT ? { kind: "appended", content, added: line } : { kind: "full" };
};
