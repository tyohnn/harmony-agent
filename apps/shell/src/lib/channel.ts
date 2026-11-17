import { mentionOf, type SpaceScope } from "@os-playground/agents";
import { personName } from "@os-playground/session";

import type { ChannelCandidate, ChannelKind } from "./channelApi";

/**
 * 채널 화면의 순수 규칙. Slack 의 채널을 따른다(화면 사진): 날마다 가운데에 날짜 알약(「10월 23일 금요일」 · 「오늘」)이 서고,
 * 입력칸 위의 서식 줄이 선택한 텍스트를 마크다운 표시로 감싼다.
 *
 * ⚠ 날짜는 이 셸의 시간대로 나눈다. 같은 이벤트도 보는 사람의 시간대에 따라 다른 날에 설 수 있다.
 * ⚠ 서식은 마크다운으로 적는다. 대화의 텍스트는 마크다운으로 그려지므로(`Markdown`) 따로 서식 모델을 두지 않는다. 밑줄은 마크다운에
 *    없어서 두지 않는다.
 */
const WEEKDAYS = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"] as const;

const sameDay = (left: Date, right: Date): boolean =>
    left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();

/** 날짜 알약의 텍스트. 오늘 · 어제 · 「10월 23일 금요일」, 해가 다르면 해를 앞에 붙인다 */
export const dayLabel = (iso: string, now: number): string =>
{
    const date = new Date(iso);
    const today = new Date(now);
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);

    if (sameDay(date, today))
    {
        return "오늘";
    }

    if (sameDay(date, yesterday))
    {
        return "어제";
    }

    const day = `${date.getMonth() + 1}월 ${date.getDate()}일 ${WEEKDAYS[date.getDay()]}`;

    return date.getFullYear() === today.getFullYear() ? day : `${date.getFullYear()}년 ${day}`;
};

/** 화면이 코디네이터를 멘션하는 이름. 팀 채널은 팀 코디네이터, 프로젝트 채널은 코디네이터다(2026-11-06 에 「진행 담당」 · 「팀장」에서 바꿨다) */
/** 채널의 드라이브 공간(팀 공간 · 프로젝트 공간). 채널 화면 · 서버의 첫 읽기 · 바뀌었다는 신호가 함께 쓴다 */
export const channelSpace = (kind: ChannelKind, id: string): SpaceScope => (kind === "team" ? { kind, teamId: id } : { kind, projectId: id });

export const coordinatorRole = (kind: ChannelKind): string => (kind === "team" ? "팀 코디네이터" : "코디네이터");

/** 끝난 스레드의 한 줄(10c-5). 「완료 · 카피 · 결과」이고, 사람이 「완료하기」를 눌러 결과가 없으면 「완료 · 주환 님」처럼 끝낸 이까지다 */
export const doneLabel = (done: { readonly type: "user" | "instance"; readonly by: string; readonly result: string }): string =>
    ["완료", done.type === "user" ? personName(done.by) : done.by, ...(done.result.trim() === "" ? [] : [done.result.replace(/\s+/g, " ").trim()])].join(" · ");

/** 「오후 3:04」. 메시지 이름 옆의 시각이다 */
export const clockLabel = (iso: string): string => new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit" }).format(new Date(iso));

export type Dated<T> = { readonly kind: "day"; readonly key: string; readonly label: string } | { readonly kind: "item"; readonly item: T };

/** 시각 차례의 항목 사이에, 날이 바뀌는 곳마다 날짜 알약을 넣는다 */
export const withDays = <T extends { readonly at: string }>(items: ReadonlyArray<T>, now: number): ReadonlyArray<Dated<T>> =>
{
    const out: Array<Dated<T>> = [];
    let previous: Date | undefined;

    for (const item of items)
    {
        const date = new Date(item.at);

        if (previous === undefined || !sameDay(previous, date))
        {
            out.push({ kind: "day", key: `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`, label: dayLabel(item.at, now) });
        }

        out.push({ kind: "item", item });
        previous = date;
    }

    return out;
};

export type Format = "bold" | "italic" | "strike" | "code" | "link" | "bullet" | "number" | "quote";

export interface Edited
{
    readonly value: string;
    readonly start: number;
    readonly end: number;
}

const WRAP: Readonly<Partial<Record<Format, readonly [string, string]>>> = { bold: ["**", "**"], italic: ["_", "_"], strike: ["~~", "~~"], code: ["`", "`"] };

const PREFIX: Readonly<Partial<Record<Format, (index: number) => string>>> = { bullet: () => "- ", number: (index) => `${index + 1}. `, quote: () => "> " };

/**
 * 서식 버튼 하나를 입력칸의 텍스트에 입힌다. 선택한 텍스트가 있으면 감싸고, 없으면 표시만 넣고 그 사이에 커서를 둔다.
 * 목록과 인용은 선택한 줄마다 앞에 붙인다. 링크는 선택한 텍스트를 `[글](주소)` 로 만들고 주소 부분을 선택한다.
 */
export const applyFormat = (value: string, start: number, end: number, format: Format): Edited =>
{
    const selected = value.slice(start, end);
    const wrap = WRAP[format];

    if (wrap !== undefined)
    {
        const [open, close] = wrap;

        return { value: `${value.slice(0, start)}${open}${selected}${close}${value.slice(end)}`, start: start + open.length, end: end + open.length };
    }

    if (format === "link")
    {
        const text = `[${selected}](https://)`;
        const url = start + selected.length + 3;

        return { value: `${value.slice(0, start)}${text}${value.slice(end)}`, start: url, end: url + "https://".length };
    }

    const prefix = PREFIX[format] ?? (() => "");
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const lines = value.slice(lineStart, end).split("\n").map((line, index) => `${prefix(index)}${line}`).join("\n");
    const next = `${value.slice(0, lineStart)}${lines}${value.slice(end)}`;

    return { value: next, start: lineStart + prefix(0).length + (start - lineStart), end: end + (next.length - value.length) };
};

export type Segment = { readonly kind: "text"; readonly text: string } | { readonly kind: "mention"; readonly name: string };

/** 메시지의 텍스트를 그릴 조각으로 나눈다. 구성원의 이름을 호출한 `@이름` 만 멘션으로 칠한다 */
export const segmentsOf = (text: string, names: ReadonlyArray<string>): ReadonlyArray<Segment> =>
{
    const out: Array<Segment> = [];
    let rest = text;

    while (rest !== "")
    {
        const found = mentionOf(rest, names.map((name) => ({ name })));

        if (found === undefined)
        {
            out.push({ kind: "text", text: rest });
            break;
        }

        const at = rest.indexOf(`@${found.name}`);

        if (at > 0)
        {
            out.push({ kind: "text", text: rest.slice(0, at) });
        }

        out.push({ kind: "mention", name: found.name });
        rest = rest.slice(at + found.name.length + 1);
    }

    return out;
};

export interface Reaction
{
    readonly emoji: string;
    readonly label: string;
}

/**
 * 스레드에서 답하는 에이전트가 그 메시지에 다는 반응. Slack 의 봇이 이모지로 처리 상태를 알리는 것을 따라, 스레드 세션의 상태를
 * 반응 하나로 옮긴다. 반응은 DB 에 따로 두지 않는다. 사람이 다는 반응은 아직 없다.
 */
export const reactionOf = (status: "starting" | "running" | "waiting" | "finished" | "failed"): Reaction =>
{
    switch (status)
    {
        case "starting":
        case "running":
            return { emoji: "👀", label: "보는 중" };
        case "waiting":
            return { emoji: "✋", label: "승인을 기다려요" };
        case "finished":
            return { emoji: "✅", label: "끝났어요" };
        case "failed":
            return { emoji: "⚠️", label: "멈췄어요" };
    }
};

export type Inline =
    | { readonly kind: "text" | "bold" | "italic" | "strike" | "code"; readonly text: string }
    | { readonly kind: "link"; readonly text: string; readonly href: string };

const INLINE = /\*\*([^*]+)\*\*|~~([^~]+)~~|`([^`]+)`|(?<![\p{L}\p{N}])_([^_\s][^_]*)_(?![\p{L}\p{N}])|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/u;

/**
 * 메시지 텍스트의 줄 안 서식. 서식 줄이 적은 마크다운 표시(굵게 · 기울임 · 취소선 · 코드 · 링크)만 읽는다. 목록과 인용은 줄의 텍스트 그대로 둔다.
 *
 * ⚠ 링크는 http · https 주소만 링크가 된다. 그 밖의 주소는 텍스트로 남는다.
 */
export const inlineOf = (text: string): ReadonlyArray<Inline> =>
{
    const out: Array<Inline> = [];
    let rest = text;

    while (rest !== "")
    {
        const match = INLINE.exec(rest);

        if (match === null)
        {
            out.push({ kind: "text", text: rest });
            break;
        }

        if (match.index > 0)
        {
            out.push({ kind: "text", text: rest.slice(0, match.index) });
        }

        const [, bold, strike, code, italic, label, href] = match;

        if (label !== undefined && href !== undefined)
        {
            out.push({ kind: "link", text: label, href });
        }
        else
        {
            const kind = bold !== undefined ? "bold" : strike !== undefined ? "strike" : code !== undefined ? "code" : "italic";

            out.push({ kind, text: bold ?? strike ?? code ?? italic ?? "" });
        }

        rest = rest.slice(match.index + match[0].length);
    }

    return out;
};

/** 메시지 아래 스레드에서 답하는 세션 하나의 모양. 채널 창구가 주는 것 가운데 셈에 쓰는 것만 받는다 */
export interface ThreadLine
{
    readonly name: string;
    readonly status: "starting" | "running" | "waiting" | "finished" | "failed";
    readonly said: number;
    readonly updatedAt: string;
}

const LIVE: ReadonlyArray<ThreadLine["status"]> = ["starting", "running", "waiting"];

export interface ThreadFooter
{
    /** 답글 수. 사람의 답과 에이전트의 답을 함께 세고, 본문의 메시지는 세지 않는다 */
    readonly replies: number;
    /** 스레드에서 답하는 에이전트의 이름. 처음 호출한 턴이다 */
    readonly names: ReadonlyArray<string>;
    /** 답하고 있는 세션이 있다 */
    readonly live: boolean;
    readonly lastAt: string;
}

/**
 * 메시지 아래 스레드 줄(얼굴들 · 「답글 2개」 · 마지막 답글의 때). 세션마다 사람이 한 말은 그대로 세고, 에이전트의 답은 끝난 턴만 센다.
 * 첫 세션의 첫 메시지는 본문의 메시지라 빼고 센다. 세션이 없으면 `undefined` 다.
 */
export const threadFooter = (threads: ReadonlyArray<ThreadLine>): ThreadFooter | undefined =>
{
    if (threads.length === 0)
    {
        return undefined;
    }

    const said = threads.reduce((sum, thread) => sum + thread.said, 0);
    const answered = threads.reduce((sum, thread) => sum + Math.max(0, thread.said - (LIVE.includes(thread.status) ? 1 : 0)), 0);

    return {
        replies: Math.max(0, said - 1) + answered,
        names: [...new Set(threads.map((thread) => thread.name))],
        live: threads.some((thread) => LIVE.includes(thread.status)),
        lastAt: threads.map((thread) => thread.updatedAt).sort().at(-1) ?? "",
    };
};

/** 메시지에 달린 반응. 세션마다 상태의 반응 하나이고, 같은 반응은 하나로 모아 센다 */
export const reactionsOf = (threads: ReadonlyArray<Pick<ThreadLine, "status">>): ReadonlyArray<Reaction & { readonly count: number }> =>
{
    const out: Array<Reaction & { readonly count: number }> = [];

    for (const thread of threads)
    {
        const reaction = reactionOf(thread.status);
        const found = out.findIndex((row) => row.emoji === reaction.emoji);

        if (found < 0)
        {
            out.push({ ...reaction, count: 1 });
        }
        else
        {
            out[found] = { ...reaction, count: (out[found]?.count ?? 0) + 1 };
        }
    }

    return out;
};

/**
 * 입력칸에서 지금 적는 멘션. 커서 바로 앞이 `@` 로 시작하는 텍스트면 그 `@` 의 위치와 적은 텍스트를 돌려준다. 이름에 띄어쓰기가 있을 수
 * 있어 빈칸에서 끊지 않고, 줄이 바뀌거나 20자를 넘으면 멘션이 아니다.
 */
export const mentionQuery = (text: string, cursor: number): { readonly start: number; readonly query: string } | undefined =>
{
    const before = text.slice(0, cursor);
    const start = before.lastIndexOf("@");
    const query = before.slice(start + 1);

    return start < 0 || query.includes("\n") || query.length > 20 || (start > 0 && !/\s/.test(before[start - 1] ?? "")) ? undefined : { start, query };
};

/** 선택한 이름으로 지금 적는 멘션을 채우고 뒤에 빈칸 하나를 둔다 */
export const applyMention = (text: string, start: number, cursor: number, name: string): Edited =>
{
    const inserted = `@${name} `;
    const at = start + inserted.length;

    return { value: `${text.slice(0, start)}${inserted}${text.slice(cursor)}`, start: at, end: at };
};

/** 후보가 서는 그룹. 구성원 에이전트 · 구성원 사람 · 채널에 없는 에이전트다 */
export type CandidateGroup = "agent" | "person" | "outside";

export const groupOf = (candidate: ChannelCandidate): CandidateGroup => (!candidate.inChannel ? "outside" : candidate.kind);

const GROUPS: ReadonlyArray<CandidateGroup> = ["agent", "person", "outside"];

/**
 * 적는 멘션에 맞는 후보. 이름에 적은 텍스트가 든 것만 남기고, 그룹(에이전트 → 사람 → 채널에 없는 에이전트)의 차례는 지키며, 그룹 안에서는 적은 텍스트로
 * 시작하는 이름을 앞에 둔다. `@` 만 적었으면 모두다.
 */
export const mentionSuggestions = (query: string, candidates: ReadonlyArray<ChannelCandidate>): ReadonlyArray<ChannelCandidate> =>
{
    const lower = query.toLowerCase();
    const found = candidates.filter((candidate) => candidate.name.toLowerCase().includes(lower));
    const starts = (candidate: ChannelCandidate): boolean => candidate.name.toLowerCase().startsWith(lower);

    return GROUPS.flatMap((group) =>
    {
        const inGroup = found.filter((candidate) => groupOf(candidate) === group);

        return [...inGroup.filter(starts), ...inGroup.filter((candidate) => !starts(candidate))];
    });
};
