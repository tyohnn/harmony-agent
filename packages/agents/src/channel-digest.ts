import type { ChannelScope } from "./channel";
import { DIGEST_TOKEN_LIMIT, localTime, roughTokens } from "./channel-memory";

/** 그 차례에 드라이브에 쓴 판 하나 */
export interface WrittenFile
{
    readonly space: string;
    readonly path: string;
    readonly version: number;
}

/**
 * 그날 일지의 한 줄(10c-4). 스레드가 끝나면(10c-5: 에이전트의 `thread.done` 이나 사람의 「완료」) 커널이 모델을 부르지 않고 이 한 줄만 덧붙인다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것 2」).
 *
 * ⚠ **스레드의 상세는 장부의 메시지가 원본이다.** 일지는 무엇이 언제 끝났는지와 그 스레드로 가는 길만 든 색인이다. 코디네이터는 채널 세션의
 *    첫 차례와 압축 뒤 첫 차례에 최근 일지를 받고, 더 필요하면 링크의 `thread=<뿌리 메시지>` 로 `channel.read` 를 부른다.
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
    /** 스레드를 끝내며 남긴 결과 한두 줄. 없거나 비었으면 적지 않는다 */
    readonly result?: string;
    /** 그 차례에 드라이브에 쓴 판 */
    readonly files: ReadonlyArray<WrittenFile>;
    readonly failed: boolean;
}

/** 스레드로 가는 링크. 채널 화면의 주소에 스레드의 뿌리 메시지를 붙인다. 창의 `paths.channel` 과 같은 모양이다 */
export const threadHref = (channel: ChannelScope, messageId: string): string =>
    `${channel.kind === "team" ? `/teams/${encodeURIComponent(channel.teamId)}` : `/projects/${encodeURIComponent(channel.projectId)}`}?thread=${encodeURIComponent(messageId)}`;

const linkText = (title: string): string => title.replace(/\[/g, "(").replace(/\]/g, ")").replace(/\s+/g, " ").trim();

const fileText = (file: WrittenFile, channel: string): string => (file.space === channel ? `${file.path}(판 ${file.version})` : `${file.path}(${file.space}, 판 ${file.version})`);

/** 일지의 한 줄: 때 · 링크를 단 스레드 제목 · 끝낸 이 · 결과(있으면) · 쓴 파일(있으면) · 실패(실패한 차례면) */
export const digestLine = (line: DigestLine, timezone: string): string =>
    [
        `- ${localTime(line.at, timezone)} [${linkText(line.title)}](${line.href})`,
        line.agent,
        ...((line.result ?? "").trim() === "" ? [] : [`결과: ${(line.result ?? "").replace(/\s+/g, " ").trim()}`]),
        ...(line.files.length === 0 ? [] : [`파일: ${line.files.map((file) => fileText(file, line.channel)).join(", ")}`]),
        ...(line.failed ? ["실패"] : []),
    ].join(" · ");

export type DigestLineAppend =
    | { readonly kind: "appended"; readonly content: string; readonly added: string }
    | { readonly kind: "full" };

const lineHead = (day: string): string => `# ${day} 채널 일지\n\n스레드가 끝날 때마다 한 줄씩 더해요.\n\n`;

/** 그날 일지에 한 줄을 더한 글. 파일이 없으면 머리를 세우고, 하루 상한(`DIGEST_TOKEN_LIMIT`)을 넘으면 더하지 않는다 */
export const appendDigestLine = (existing: string | undefined, line: string, day: string): DigestLineAppend =>
{
    const base = existing === undefined || existing.trim() === "" ? lineHead(day) : existing.replace(/\s*$/, "\n");
    const content = `${base}${line}\n`;

    return roughTokens(content) <= DIGEST_TOKEN_LIMIT ? { kind: "appended", content, added: line } : { kind: "full" };
};
