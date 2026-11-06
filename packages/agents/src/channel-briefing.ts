import { clipTokens, digestPath, localDay, localTime, roughTokens, SUMMARY_PATH, SUMMARY_TOKEN_LIMIT } from "./channel-memory";
import { RELAY_LIMIT } from "./channel-relay";
import type { ShareAccess } from "./drive-share";

/**
 * 멘션되거나 불린 에이전트가 스레드에서 받는 브리핑(10c). 채널 전체가 아니라 그 스레드로 좁힌 짧은 글이고, 더 필요한 것은 에이전트가
 * 도구로 꺼내 본다(`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`).
 *
 * - **첫 차례**: 채널(이름 · 목적 · 구성원 · 코디네이터) · 채널 요약 · 코디네이터가 넘긴 일이면 그 표시 · 스레드의 지금까지 · 더 꺼내
 *   보는 도구.
 * - **다음 차례**: 지난 차례를 시작한 뒤 그 스레드의 다른 세션에 새로 온 말만 싣는다. 새 말이 없으면 브리핑을 붙이지 않는다.
 * - **코디네이터가 전한 말로 시작한 차례(10c-4)**: 누가 전했는지와 코디네이터에게 돌려줄 길, 사슬의 남은 횟수를 더한다.
 * - **코디네이터의 채널 세션(10c-5)**: `channel-session-briefing.ts` 의 `composeChannelBriefing` 이 이 파일의 조각(채널 · 문서 · 일지 · 사슬)을 함께 쓴다.
 *
 * ⚠ **크기는 늘 상한 안이다(어림 4천 토큰).** 목적은 200자로 짧고(`channel-purpose.ts`), 요약은 정한 몫만큼 자르고, 스레드는 뿌리 메시지를 늘 두고 최근 말부터 남은 몫을
 *    채운다. 자른 것은 브리핑 끝과 `cut` 에 적어 에이전트가 무엇을 더 꺼내야 하는지 안다.
 * ⚠ **공유받은 파일은 몫 안에서 싣고, 넘치면 가장 먼저 줄인다.** 다른 공간이 이 채널 공간에 공유한 파일은 채널 공간의 목록에만 서서 에이전트가
 *    모르고 지나치기 쉽다. 그래서 첫 차례에 주인 공간과 함께 싣되, 스레드의 말(채널 세션이면 끝난 스레드의 알림)이 먼저 어림 800 토큰을 지키고
 *    남은 것에서 많아야 400 토큰만 쓴다. 최근에 고친 파일부터 싣고, 다 싣지 못한 파일은 수만 적어 `drive_list` 로 보게 한다.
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
    /** 채널의 목적(팀 · 프로젝트의 칸, 200자). 비었거나 없으면 「아직 없다」고 적는다 */
    readonly purpose?: string;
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
    /** 이 채널 공간에 공유받은 파일. 커널이 그 대화의 청중이 읽을 수 있는 것만 넘긴다 */
    readonly sharedFiles?: ReadonlyArray<BriefingSharedFile>;
}

/** 다른 공간이 이 채널 공간에 공유한 파일 하나. 그 파일의 주소는 (주인 공간, 경로)다 */
export interface BriefingSharedFile
{
    readonly path: string;
    /** 주인 공간의 번호(`org` · `team:<번호>` · `project:<번호>`). 드라이브 도구의 space 에 그대로 준다 */
    readonly space: string;
    /** 주인 공간의 이름 */
    readonly owner: string;
    readonly access: ShareAccess;
    readonly updatedAt: string;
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

/** 스레드의 말 하나의 상한(어림 토큰) */
export const LINE_LIMIT = 300;

const MEMBER_LIMIT = 20;

const TOOL_NOTES: Readonly<Record<string, string>> = {
    mcp__os__channel_read: "채널 본문과 스레드를 차례대로 읽는다",
    mcp__os__channel_search: "채널의 말과 스레드 제목, 채널 공간의 파일(공유받은 파일도) 경로를 찾는다",
    mcp__os__drive_read: "요약 · 일지 · 채널 공간의 파일을 연다",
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

/** 스레드의 말이 늘 받는 몫(어림 토큰). 고정한 단락이 상한을 거의 다 써도 이만큼은 싣는다 */
const THREAD_FLOOR = 200;

/** 공유받은 파일 목록의 몫(어림 토큰). 남은 몫이 넉넉해도 이보다 많이 쓰지 않는다 */
export const SHARED_FILES_SHARE = 400;

/** 공유받은 파일 목록보다 먼저 지키는 몫(어림 토큰). 스레드의 말이나 끝난 스레드의 알림이 이만큼을 먼저 쓴다 */
export const SHARED_FILES_FLOOR = 800;

/** 상한에서 고정한 단락을 뺀 남은 몫으로 공유받은 파일 목록이 쓸 몫을 정한다 */
export const sharedFilesBudget = (left: number): number => Math.min(SHARED_FILES_SHARE, Math.max(left - SHARED_FILES_FLOOR, 0));

const ACCESS_LABEL: Readonly<Record<ShareAccess, string>> = { view: "보기", edit: "고치기" };

/**
 * 이 채널 공간에 공유받은 파일의 단락. 최근에 고친 것부터 몫 안에서 싣고, 다 싣지 못한 파일은 수만 적는다. 몫이 0 이어도 몇 개가 있는지는 적는다.
 * 공유받은 파일이 없으면 단락을 두지 않는다.
 */
export const sharedFilesSection = (files: ReadonlyArray<BriefingSharedFile>, budget: number): { readonly text: string; readonly cut: ReadonlyArray<string> } =>
{
    if (files.length === 0)
    {
        return { text: "", cut: [] };
    }

    const title = "## 이 채널 공간에 공유받은 파일";
    const how = "다른 공간이 이 채널의 드라이브 공간에 공유한 파일이다. mcp__os__drive_read 의 space 에 주인 공간의 번호를 주어 읽고, 고치기로 공유받은 파일만 mcp__os__drive_write 로 고친다.";
    const recent = [...files].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    const kept: Array<string> = [];
    let used = roughTokens(how);

    for (const file of recent)
    {
        const line = `- ${file.path} · 주인 ${file.owner}(space=${file.space}) · ${ACCESS_LABEL[file.access]}`;
        const cost = roughTokens(line) + 1;

        if (used + cost > budget)
        {
            break;
        }

        kept.push(line);
        used += cost;
    }

    const dropped = recent.length - kept.length;

    if (kept.length === 0)
    {
        return { text: `${title}\n- 공유받은 파일이 ${dropped}개 있다. mcp__os__drive_list 에 이 채널의 번호를 주어 본다.`, cut: [`공유받은 파일 ${dropped}개`] };
    }

    return {
        text: [title, how, ...kept, ...(dropped > 0 ? [`- …(${dropped}개는 줄였다. mcp__os__drive_list 에 이 채널의 번호를 주어 본다)`] : [])].join("\n"),
        cut: dropped > 0 ? [`공유받은 파일 ${dropped}개`] : [],
    };
};

/**
 * 남은 몫으로 지은 브리핑이 단락 사이의 빈 줄과 「상한 때문에 줄인 것」 때문에 상한을 넘으면, 몫을 받는 쪽(스레드의 말 · 알림)이 실제로 쓴 몫에서
 * 넘은 만큼 줄여 다시 짓는다. 그쪽이 그만큼 앞선 것을 더 빼고, 그쪽의 바닥 몫에 닿으면 멈춘다. `used` 는 그 쪽이 쓴 몫이다.
 */
export const withinLimit = (build: (budget: number) => { readonly briefing: Briefing; readonly used: number }, budget: number): Briefing =>
{
    let built = build(budget);
    let next = budget;

    while (built.briefing.tokens > BRIEFING_TOKEN_LIMIT && next > 0)
    {
        next = Math.min(next, built.used) - (built.briefing.tokens - BRIEFING_TOKEN_LIMIT);
        built = build(next);
    }

    return built.briefing;
};

/** 줄인 것 하나가 브리핑 끝의 「상한 때문에 줄인 것」에서 쓰는 몫 */
const cutCost = (cut: ReadonlyArray<string>): number => (cut.length === 0 ? 0 : roughTokens(cut.join(", ")) + 2);

/**
 * 고정한 단락을 뺀 남은 몫(`left`)에서 공유받은 파일의 단락을 짓는다. 그 뒤에도 스레드의 말이나 알림이 적어도 `reserve` 만큼은 남아야 하고,
 * 수만 적은 한 줄도 그 몫을 깎으면 단락을 빼고 `cut` 에만 적는다. `tokens` 는 단락과 그 줄인 것의 표시가 브리핑에서 쓰는 몫이다.
 */
export const sharedFilesWithin = (files: ReadonlyArray<BriefingSharedFile>, left: number, reserve: number): { readonly text: string; readonly cut: ReadonlyArray<string>; readonly tokens: number } =>
{
    const section = sharedFilesSection(files, sharedFilesBudget(left));
    const tokens = (section.text === "" ? 0 : roughTokens(section.text) + 2) + cutCost(section.cut);

    if (section.text === "" || left - tokens >= reserve)
    {
        return { ...section, tokens };
    }

    const cut = [`공유받은 파일 ${files.length}개`];

    return { text: "", cut, tokens: cutCost(cut) };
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
        `- 목적: ${channel.purpose === undefined || channel.purpose.trim() === "" ? "(아직 없다)" : channel.purpose.trim().replace(/\s*\n\s*/g, " ")}`,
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
    const summary = docSection(`채널 요약(${SUMMARY_PATH})`, input.summary, SUMMARY_TOKEN_LIMIT, "채널 요약");
    const relay = relayedSection(input.relayed);
    const fixed = [intro, channelSection(input.channel), delegation, relay, summary.text, toolsNote(input.tools)];
    const left = BRIEFING_TOKEN_LIMIT - roughTokens(fixed.join("\n\n")) - 80;
    const shared = sharedFilesWithin(input.sharedFiles ?? [], left, THREAD_FLOOR);
    const build = (budget: number): { readonly briefing: Briefing; readonly used: number } =>
    {
        const thread = threadSection(input.root, input.lines, Math.max(budget, THREAD_FLOOR), input.timezone);
        const cut = [...summary.cut, ...shared.cut, ...thread.cut];
        const text = wrap([intro, channelSection(input.channel), delegation, relay, summary.text, shared.text, `## 스레드의 지금까지\n${thread.text}`, toolsNote(input.tools)], cut);

        return { briefing: { mode: "first", text, tokens: roughTokens(text), cut }, used: roughTokens(thread.text) };
    };

    return withinLimit(build, left - shared.tokens);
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
