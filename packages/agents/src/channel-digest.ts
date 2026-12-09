import type { ChannelScope } from "./channel";
import { localTime } from "./channel-memory";

/** 그 턴에 드라이브에 쓴 버전 하나 */
export interface WrittenFile
{
    readonly space: string;
    readonly path: string;
    readonly version: number;
}

/**
 * 끝난 스레드의 한 줄(10c-4 의 일지의 줄). 스레드가 끝나면(10c-5: 에이전트의 `thread.done` 이나 사람의 「완료」) 코디네이터의 채널 세션에 가는 알림이
 * 이 한 줄을 싣는다(`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것 2」).
 *
 * ⚠ **날짜별 일지 파일은 걷었다**(2026-11-06). 채널의 기억은 그 채널 공간의 `memory/` 이고 코디네이터가 MEMORY.md 를 고친다. 줄의 모양과 이름은
 *    지난 녹화의 브리핑과 맞추려고 그대로 둔다.
 * ⚠ **스레드의 상세는 DB 의 메시지가 원본이다.** 코디네이터는 더 필요하면 링크의 `thread=<뿌리 메시지>` 로 `project.read` 를 호출한다.
 */
export interface DigestLine
{
    readonly at: Date;
    /** 그 일지가 선 채널(`project:<번호>`). 다른 공간에 쓴 파일만 공간을 적는다 */
    readonly channel: string;
    readonly title: string;
    readonly agent: string;
    /** 스레드로 가는 링크(`threadHref`) */
    readonly href: string;
    /** 스레드를 끝내며 남긴 결과 한두 줄. 없거나 비었으면 적지 않는다 */
    readonly result?: string;
    /** 그 턴에 드라이브에 쓴 버전 */
    readonly files: ReadonlyArray<WrittenFile>;
    readonly failed: boolean;
}

/** 스레드로 가는 링크. 채널 화면의 주소에 스레드의 뿌리 메시지를 붙인다. 창의 `paths.channel` 과 같은 모양이다 */
export const threadHref = (channel: ChannelScope, messageId: string): string =>
    `/projects/${encodeURIComponent(channel.projectId)}?thread=${encodeURIComponent(messageId)}`;

/** 프로젝트의 일하는 세션으로 가는 링크(2026-12-09, 뿌리 메시지 없이). 화면의 「세션」 탭이 그 세션을 연다 */
export const sessionHref = (channel: ChannelScope, sessionId: string): string =>
    `/projects/${encodeURIComponent(channel.projectId)}?session=${encodeURIComponent(sessionId)}`;

const linkText = (title: string): string => title.replace(/\[/g, "(").replace(/\]/g, ")").replace(/\s+/g, " ").trim();

const fileText = (file: WrittenFile, channel: string): string => (file.space === channel ? `${file.path}(버전 ${file.version})` : `${file.path}(${file.space}, 버전 ${file.version})`);

/** 끝난 스레드의 한 줄: 때 · 링크를 단 스레드 제목 · 끝낸 이 · 결과(있으면) · 쓴 파일(있으면) · 실패(실패한 턴이면) */
export const digestLine = (line: DigestLine, timezone: string): string =>
    [
        `- ${localTime(line.at, timezone)} [${linkText(line.title)}](${line.href})`,
        line.agent,
        ...((line.result ?? "").trim() === "" ? [] : [`결과: ${(line.result ?? "").replace(/\s+/g, " ").trim()}`]),
        ...(line.files.length === 0 ? [] : [`파일: ${line.files.map((file) => fileText(file, line.channel)).join(", ")}`]),
        ...(line.failed ? ["실패"] : []),
    ].join(" · ");
