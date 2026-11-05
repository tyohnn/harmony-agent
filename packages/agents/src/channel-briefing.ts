import { clipTokens, digestPath, localDay, localTime, roughTokens, SUMMARY_PATH, SUMMARY_TOKEN_LIMIT } from "./channel-memory";
import { RELAY_LIMIT } from "./channel-relay";

/**
 * 멘션되거나 불린 에이전트가 스레드에서 받는 브리핑(10c). 채널 전체가 아니라 그 스레드로 좁힌 짧은 글이고, 더 필요한 것은 에이전트가
 * 도구로 꺼내 본다(`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`).
 *
 * - **첫 차례**: 채널(이름 · 구성원 · 코디네이터) · 캔버스 · 채널 요약 · 코디네이터가 넘긴 일이면 그 표시 · 스레드의 지금까지 · 더 꺼내
 *   보는 도구.
 * - **다음 차례**: 지난 차례를 시작한 뒤 그 스레드의 다른 세션에 새로 온 말만 싣는다. 새 말이 없으면 브리핑을 붙이지 않는다.
 * - **코디네이터가 전한 말로 시작한 차례(10c-4)**: 누가 전했는지와 코디네이터에게 돌려줄 길, 사슬의 남은 횟수를 더한다.
 * - **코디네이터의 채널 세션(10c-4)**: `composeDayBriefing`. 첫 차례는 채널 · 캔버스 · 요약 · 그날 일지 · 받은 말, 다음 차례는
 *   받은 말만, 하루 끝 차례는 그날 일지를 싣는다.
 *
 * ⚠ **크기는 늘 상한 안이다(어림 4천 토큰).** 캔버스와 요약은 정한 몫만큼 자르고, 스레드는 뿌리 메시지를 늘 두고 최근 말부터 남은 몫을
 *    채운다. 자른 것은 브리핑 끝과 `cut` 에 적어 에이전트가 무엇을 더 꺼내야 하는지 안다.
 * ⚠ 자기 세션의 말은 싣지 않는다. 에이전트는 SDK 의 이어 가기로 제 대화를 이미 안다.
 * ⚠ 모델이 읽는 글이라 평서체로 쓰고 도구 이름은 모델이 보는 이름 그대로 적는다.
 */

/** 스레드에 선 말 하나. 뿌리 메시지 · 사람의 답 · 에이전트의 답 · 코디네이터가 넘긴 위임장이다 */
export interface ThreadLine
{
    readonly at: string;
    readonly who: string;
    readonly role: "root" | "human" | "agent" | "coordinator" | "relay";
    readonly text: string;
    /** 그 말이 선 세션. 뿌리 메시지에는 없다 */
    readonly sessionId?: string;
}

export interface BriefingChannel
{
    /** 모델과 주고받는 채널의 글(`team:<번호>` · `project:<번호>`) */
    readonly key: string;
    readonly name: string;
    readonly kind: "team" | "project";
    readonly members: ReadonlyArray<string>;
    readonly coordinator?: string;
}

/** 에이전트가 전한 말(10c-4). 그 말로 시작한 차례의 브리핑이 누가 어디서 보냈는지와 사슬을 적는다 */
export interface ReceivedRelay
{
    /** 보낸 에이전트의 이름 */
    readonly from: string;
    readonly via: "thread.open" | "thread.send" | "coordinator.send";
    /** 스레드에서 보냈으면 그 스레드(코디네이터에게 보낸 말) */
    readonly thread?: { readonly messageId: string; readonly title: string };
    /** 사람의 말 뒤 몇 번째로 전한 말인지 */
    readonly hops: number;
}

export interface BriefingInput
{
    readonly channel: BriefingChannel;
    /** 브리핑을 받는 에이전트의 이름 */
    readonly agent: string;
    readonly root: ThreadLine;
    /** 다른 세션에 선 스레드의 말. 차례대로다 */
    readonly lines: ReadonlyArray<ThreadLine>;
    readonly canvas?: string;
    readonly summary?: string;
    /** 코디네이터가 `thread.open` 으로 연 스레드면 그 코디네이터의 이름 */
    readonly delegatedBy?: string;
    /** 이 세션에 붙은 os 도구(모델이 보는 이름) */
    readonly tools: ReadonlyArray<string>;
    readonly timezone: string;
    /** 지난 차례를 시작한 때. 주면 그 뒤에 새로 온 말만 싣는다 */
    readonly since?: string;
    /** 이번 차례가 코디네이터가 전한 말로 시작했으면 그 꼬리표 */
    readonly relayed?: ReceivedRelay;
}

export interface Briefing
{
    readonly mode: "first" | "delta" | "day" | "channel";
    readonly text: string;
    readonly tokens: number;
    /** 상한 때문에 뺀 것. 사람이 읽는 말이다 */
    readonly cut: ReadonlyArray<string>;
}

/** 브리핑 전체의 상한(어림 토큰) */
export const BRIEFING_TOKEN_LIMIT = 4_000;

/** 캔버스의 몫(어림 토큰) */
export const CANVAS_SHARE = 600;

/** 스레드의 말 하나의 상한(어림 토큰) */
export const LINE_LIMIT = 300;

const MEMBER_LIMIT = 20;

const TOOL_NOTES: Readonly<Record<string, string>> = {
    mcp__os__channel_read: "채널 본문과 스레드를 차례대로 읽는다",
    mcp__os__channel_search: "채널의 말과 스레드 제목을 찾는다",
    mcp__os__drive_read: "캔버스 · 요약 · 일지 · 채널 공간의 파일을 연다",
    mcp__os__thread_open: "팀원에게 위임장을 쓰고 스레드를 연다",
    mcp__os__thread_send: "이미 있는 스레드의 에이전트에게 말을 전한다",
    mcp__os__coordinator_send: "코디네이터에게 말을 전한다. 코디네이터의 채널 세션에 닿는다",
    mcp__os__thread_done: "맡은 일을 마쳤으면 결과 한두 줄로 이 스레드를 끝낸다. 코디네이터에게 결과가 간다. 되묻거나 아직 하는 중이면 부르지 않는다",
    mcp__os__summary_update: "채널 요약을 고쳐 쓴다",
    mcp__os__inbox_report: "사람의 받은편지함에 보고한다",
};

const roleLabel = (line: ThreadLine): string =>
{
    switch (line.role)
    {
        case "root":
            return `${line.who}(처음 말)`;
        case "human":
            return `${line.who}(사람)`;
        case "agent":
            return line.who;
        case "coordinator":
            return `${line.who}(코디네이터의 위임장)`;
        case "relay":
            return `${line.who}(코디네이터가 전한 말)`;
    }
};

const stamp = (at: string, timezone: string): string =>
{
    const date = new Date(at);

    return `${localDay(date, timezone).slice(5)} ${localTime(date, timezone)}`;
};

interface Clipped
{
    readonly text: string;
    readonly clipped: boolean;
}

const clip = (text: string, limit: number): Clipped =>
{
    const kept = clipTokens(text.trim(), limit);

    return { text: kept, clipped: kept.length < text.trim().length };
};

const lineText = (line: ThreadLine, timezone: string): Clipped =>
{
    const body = clip(line.text.replace(/\s*\n\s*/g, " "), LINE_LIMIT);

    return { text: `- ${stamp(line.at, timezone)} ${roleLabel(line)}: ${body.text}${body.clipped ? " …(뒷부분 줄임)" : ""}`, clipped: body.clipped };
};

export const toolsNote = (tools: ReadonlyArray<string>): string =>
{
    const listed = tools.filter((name) => name !== "mcp__os__drive_write");

    return listed.length === 0
        ? ""
        : [
            "## 더 꺼내 보기",
            ...listed.map((name) => `- ${name}${TOOL_NOTES[name] === undefined ? "" : `: ${TOOL_NOTES[name]}`}`),
            "- 일지는 `.channel/요약/<날짜>.md` 에 있다. 스레드의 상세는 mcp__os__channel_read 에 thread 를 주어 읽는다.",
        ].join("\n");
};

/** 스레드의 말을 남은 몫 안에서 고른다. 뿌리 메시지를 늘 두고 최근 말부터 채운다 */
const threadSection = (root: ThreadLine | undefined, lines: ReadonlyArray<ThreadLine>, budget: number, timezone: string): { readonly text: string; readonly cut: ReadonlyArray<string> } =>
{
    const head = root === undefined ? undefined : lineText(root, timezone);
    const rendered = lines.map((line) => lineText(line, timezone));
    const kept: Array<Clipped> = [];
    let used = head === undefined ? 0 : roughTokens(head.text);

    for (const line of [...rendered].reverse())
    {
        const cost = roughTokens(line.text) + 1;

        if (used + cost > budget)
        {
            break;
        }

        kept.unshift(line);
        used += cost;
    }

    const dropped = rendered.length - kept.length;
    const longs = [head, ...kept].filter((line) => line?.clipped === true).length;
    const cut = [
        ...(dropped > 0 ? [`스레드의 앞선 말 ${dropped}개`] : []),
        ...(longs > 0 ? [`긴 말 ${longs}개의 뒷부분`] : []),
    ];
    const body = [
        ...(head === undefined ? [] : [head.text]),
        ...(dropped > 0 ? [`- …(앞선 말 ${dropped}개는 줄였다. mcp__os__channel_read 로 읽는다)`] : []),
        ...kept.map((line) => line.text),
    ];

    return { text: body.join("\n"), cut };
};

export const channelSection = (channel: BriefingChannel): string =>
{
    const members = channel.members.slice(0, MEMBER_LIMIT).join(" · ");
    const more = channel.members.length > MEMBER_LIMIT ? ` 외 ${channel.members.length - MEMBER_LIMIT}` : "";

    return [
        "## 채널",
        `- ${channel.kind === "team" ? "팀" : "프로젝트"} 「${channel.name}」의 채널이다(${channel.key}). 이 채널의 드라이브 공간도 같은 번호다.`,
        `- 에이전트 구성원: ${members === "" ? "없음" : `${members}${more}`}`,
        `- 코디네이터: ${channel.coordinator ?? "없음"}`,
    ].join("\n");
};

export const docSection = (title: string, content: string | undefined, share: number, cutName: string): { readonly text: string; readonly cut: ReadonlyArray<string> } =>
{
    if (content === undefined || content.trim() === "")
    {
        return { text: `## ${title}\n(아직 없다)`, cut: [] };
    }

    const kept = clip(content, share);
    const left = roughTokens(content.trim()) - roughTokens(kept.text);

    return kept.clipped
        ? { text: `## ${title}\n${kept.text}\n…(뒷부분 약 ${left}토큰 줄임)`, cut: [`${cutName}의 뒷부분(약 ${left}토큰)`] }
        : { text: `## ${title}\n${kept.text}`, cut: [] };
};

export const wrap = (parts: ReadonlyArray<string>, cut: ReadonlyArray<string>): string =>
    [
        "<channel-briefing>",
        ...parts.filter((part) => part !== ""),
        ...(cut.length === 0 ? [] : [`(상한 때문에 줄인 것: ${cut.join(", ")})`]),
        "</channel-briefing>",
    ].join("\n\n");

/** 사슬의 한 줄. 몇 번째로 전한 말이고 이 말에서 몇 번 더 전할 수 있는지다 */
export const chainLine = (hops: number): string =>
{
    const left = RELAY_LIMIT - hops;

    return `- 사슬: 사람의 말 뒤 에이전트끼리 ${hops}번째로 전한 말이다. ${left > 0 ? `${RELAY_LIMIT}번까지 전할 수 있어 이 말에서 ${left}번 더 전할 수 있다.` : `${RELAY_LIMIT}번까지라 이 말에서는 더 전하지 못한다. 필요하면 사람에게 보고한다.`}`;
};

/** 스레드의 차례가 코디네이터가 전한 말로 시작했을 때 붙이는 단락 */
const relayedSection = (relayed: ReceivedRelay | undefined): string =>
    relayed === undefined
        ? ""
        : [
            "## 전한 말",
            `- 보낸 이: ${relayed.from}(코디네이터, ${relayed.via === "thread.open" ? "mcp__os__thread_open 의 위임장" : "채널 세션에서 mcp__os__thread_send"})`,
            "- 돌려주기: 답은 이 스레드에 남긴다. 코디네이터에게 따로 전할 말은 mcp__os__coordinator_send 로 보낸다.",
            chainLine(relayed.hops),
        ].join("\n");

const firstBriefing = (input: BriefingInput): Briefing =>
{
    const intro = `이 말은 채널 「${input.channel.name}」의 스레드에서 왔다. 너는 「${input.agent}」이고, 답은 이 스레드에 남는다. 아래는 커널이 붙인 브리핑이다.`;
    const delegation = input.delegatedBy === undefined
        ? ""
        : `## 위임\n코디네이터(${input.delegatedBy})가 이 스레드를 열어 일을 넘겼다. 첫 말이 위임장이다. 끝나면 결과를 이 스레드의 답으로 남긴다.`;
    const canvas = docSection("캔버스(캔버스.md)", input.canvas, CANVAS_SHARE, "캔버스");
    const summary = docSection(`채널 요약(${SUMMARY_PATH})`, input.summary, SUMMARY_TOKEN_LIMIT, "채널 요약");
    const relay = relayedSection(input.relayed);
    const fixed = [intro, channelSection(input.channel), delegation, relay, canvas.text, summary.text, toolsNote(input.tools)];
    const budget = BRIEFING_TOKEN_LIMIT - roughTokens(fixed.join("\n\n")) - 80;
    const thread = threadSection(input.root, input.lines, Math.max(budget, 200), input.timezone);
    const cut = [...canvas.cut, ...summary.cut, ...thread.cut];
    const text = wrap([intro, channelSection(input.channel), delegation, relay, canvas.text, summary.text, `## 스레드의 지금까지\n${thread.text}`, toolsNote(input.tools)], cut);

    return { mode: "first", text, tokens: roughTokens(text), cut };
};

const deltaBriefing = (input: BriefingInput, since: string): Briefing | undefined =>
{
    const fresh = input.lines.filter((line) => line.at > since);
    const relay = relayedSection(input.relayed);

    if (fresh.length === 0 && relay === "")
    {
        return undefined;
    }

    const thread = fresh.length === 0 ? { text: "", cut: [] } : threadSection(undefined, fresh, BRIEFING_TOKEN_LIMIT - 200 - roughTokens(relay), input.timezone);
    const intro = fresh.length === 0 ? "" : "지난 차례 뒤 이 스레드의 다른 세션에 새로 온 말이다.";
    const text = wrap([relay, intro, thread.text], thread.cut);

    return { mode: "delta", text, tokens: roughTokens(text), cut: thread.cut };
};

/** 그 차례에 붙일 브리핑. 다음 차례인데 새로 온 말이 없으면 `undefined` 다 */
export const composeBriefing = (input: BriefingInput): Briefing | undefined =>
    input.since === undefined ? firstBriefing(input) : deltaBriefing(input, input.since);

/** 그날 일지의 몫(어림 토큰). 넘으면 최근 줄을 남기고 앞선 줄을 자른다 */
export const DIGEST_SHARE = 1_500;

/** 코디네이터의 채널 세션이 받는 브리핑의 재료 */
export interface DayBriefingInput
{
    readonly channel: BriefingChannel;
    /** 코디네이터의 이름 */
    readonly agent: string;
    readonly day: string;
    /** 그 세션의 첫 차례인가 */
    readonly first: boolean;
    /** 하루 끝 정리의 차례인가 */
    readonly closing: boolean;
    readonly canvas?: string;
    readonly summary?: string;
    /** 그날 일지의 글 */
    readonly digest?: string;
    /** 이번 차례가 스레드의 에이전트가 보낸 말로 시작했으면 그 꼬리표 */
    readonly received?: ReceivedRelay;
    readonly tools: ReadonlyArray<string>;
}

/** 그날 일지의 줄(`- ` 로 시작하는 줄)을 몫 안에서 최근 것부터 고른다 */
export const digestSection = (day: string, digest: string | undefined): { readonly text: string; readonly cut: ReadonlyArray<string> } =>
{
    const title = `## 그날 일지(${digestPath(day)})`;
    const lines = (digest ?? "").split("\n").filter((line) => line.startsWith("- "));
    const kept: Array<string> = [];
    let used = 0;

    for (const line of [...lines].reverse())
    {
        const cost = roughTokens(line) + 1;

        if (used + cost > DIGEST_SHARE)
        {
            break;
        }

        kept.unshift(line);
        used += cost;
    }

    const dropped = lines.length - kept.length;

    if (lines.length === 0)
    {
        return { text: `${title}\n(아직 없다)`, cut: [] };
    }

    return {
        text: [title, ...(dropped > 0 ? [`- …(앞선 줄 ${dropped}개는 줄였다. mcp__os__drive_read 로 읽는다)`] : []), ...kept].join("\n"),
        cut: dropped > 0 ? [`그날 일지의 앞선 줄 ${dropped}개`] : [],
    };
};

/** 채널 세션이 받은 말: 보낸 이와 스레드, 되돌려 보낼 값, 사슬 */
const receivedSection = (received: ReceivedRelay | undefined, channel: BriefingChannel): string =>
{
    if (received === undefined)
    {
        return "";
    }

    const thread = received.thread;

    return [
        "## 받은 말",
        `- 보낸 이: ${received.from}(${thread === undefined ? "" : `스레드 「${thread.title}」, thread=${thread.messageId}, `}mcp__os__coordinator_send)`,
        ...(thread === undefined ? [] : [`- 되돌려 보내기: mcp__os__thread_send 에 channel=${channel.key}, thread=${thread.messageId}, member=${received.from} 를 준다`]),
        chainLine(received.hops),
    ].join("\n");
};

/**
 * 코디네이터의 채널 세션에 붙일 브리핑(10c-4). 채널 세션은 채널마다 하루에 하나이고 그날 안에서는 같은 세션을 이어 간다.
 *
 * ⚠ 첫 차례만 채널 · 캔버스 · 요약 · 그날 일지를 싣는다. 다음 차례는 SDK 의 이어 가기로 앞선 차례를 이미 알므로 받은 말만 싣고,
 *    하루 끝 차례는 정리할 재료인 그날 일지를 다시 싣는다.
 */
export const composeDayBriefing = (input: DayBriefingInput): Briefing =>
{
    const role = `너는 이 채널의 코디네이터 「${input.agent}」다. 스레드의 에이전트가 보낸 말을 받아 답을 돌려보내거나 다른 스레드에 전하고(mcp__os__thread_send), 새 일이면 스레드를 열고(mcp__os__thread_open), 사람이 알아야 할 것만 보고한다(mcp__os__inbox_report). 하루 끝에는 그날 일지를 읽고 채널 요약을 고친다.`;
    const intro = input.closing
        ? `채널 「${input.channel.name}」의 하루가 끝났다. 이 세션은 그 채널의 ${input.day} 채널 세션이다.`
        : `이 세션은 채널 「${input.channel.name}」의 ${input.day} 채널 세션이다. 그날 안에서는 이 세션을 이어 간다.`;
    const received = receivedSection(input.received, input.channel);
    const digest = input.first || input.closing ? digestSection(input.day, input.digest) : { text: "", cut: [] };

    if (!input.first)
    {
        const text = wrap([intro, digest.text, received], digest.cut);

        return { mode: "day", text, tokens: roughTokens(text), cut: digest.cut };
    }

    const canvas = docSection("캔버스(캔버스.md)", input.canvas, CANVAS_SHARE, "캔버스");
    const summary = docSection(`채널 요약(${SUMMARY_PATH})`, input.summary, SUMMARY_TOKEN_LIMIT, "채널 요약");
    const cut = [...canvas.cut, ...summary.cut, ...digest.cut];
    const text = wrap([intro, role, channelSection(input.channel), canvas.text, summary.text, digest.text, received, toolsNote(input.tools)], cut);

    return { mode: "day", text, tokens: roughTokens(text), cut };
};
