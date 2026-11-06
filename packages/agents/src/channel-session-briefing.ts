import { BRIEFING_TOKEN_LIMIT, CANVAS_SHARE, chainLine, channelSection, digestSection, docSection, sharedFilesWithin, withinLimit, toolsNote, wrap, type Briefing, type BriefingChannel, type BriefingSharedFile, type ReceivedRelay } from "./channel-briefing";
import { roughTokens, SUMMARY_PATH, SUMMARY_TOKEN_LIMIT } from "./channel-memory";

/**
 * 코디네이터의 채널 세션(10c-5)의 차례마다 붙는 브리핑. 채널마다 하나인 세션이라 SDK 의 이어 가기로 앞선 차례를 이미 안다.
 *
 * - **첫 차례 · 압축 뒤 첫 차례(`refresh`)**: 이 세션이 무엇인지와 채널 · 캔버스 · 요약 · 최근 일지 · 이 채널 공간에 공유받은 파일 · 더 꺼내 볼
 *   도구를 싣는다. 압축하면
 *   앞선 차례의 상세가 줄어드므로 채널의 상태를 다시 받아 되찾는다.
 * - **받은 말**: 사람이 채널에 남긴 말이면 남긴 사람과 스레드, `coordinator.send` 로 온 말이면 보낸 이 · 스레드 · 이어 맡길 값 · 사슬이다.
 *   이 차례의 마지막 답이 설 스레드는 커널이 정하고 여기에 적는다. 모델이 고르지 않는다.
 * - **끝난 스레드**: 스레드가 끝났다는 알림(에이전트의 `thread.done` · 사람의 「완료」)마다 그 스레드로 가는 한 줄 · 결과 · 마지막 답(또는 실패의
 *   까닭)을 싣는다. 알림으로 깨운 차례의 답은 어느 스레드에도 서지 않는다.
 * - **할 일**: 차례마다 「채널의 상태가 바뀌었으면 요약을 고친다」 한 줄을 싣는다. 하루 끝 정리가 없어서, 정보가 문맥에 있을 때 고치게 한다.
 *
 * ⚠ 크기는 어림 4천 토큰 안이다. 알림이 많으면 최근 것부터 몫을 채우고 앞선 알림의 수를 적는다. 공유받은 파일 목록은 알림이 어림 800 토큰을
 *    먼저 지킨 뒤 남은 몫에서 많아야 400 토큰을 쓰고, 넘치면 가장 먼저 줄인다(`sharedFilesWithin`).
 * ⚠ 모델이 읽는 글이라 평서체로 쓰고 도구 이름은 모델이 보는 이름 그대로 적는다.
 */
export interface ChannelNoteLine
{
    /** 그 스레드로 가는 링크를 단 한 줄(일지의 줄과 같은 모양) */
    readonly line: string;
    /** 스레드를 끝내며 남긴 결과 한두 줄 */
    readonly result?: string;
    /** 사람이 「완료」를 눌러 끝냈으면 그 사람의 이름 */
    readonly by?: string;
    /** 그 스레드의 마지막 답(길면 줄인 것) */
    readonly reply?: string;
    readonly error?: string;
}

export interface ChannelBriefingInput
{
    readonly channel: BriefingChannel;
    /** 코디네이터의 이름 */
    readonly agent: string;
    /** 채널의 상태를 다시 싣는 차례. 세션의 첫 차례이거나 압축 뒤 첫 차례다 */
    readonly refresh?: "first" | "compacted";
    readonly canvas?: string;
    readonly summary?: string;
    /** 최근 일지(가장 늦은 날의 일지 파일) */
    readonly digest?: { readonly day: string; readonly content: string };
    /** 이 채널 공간에 공유받은 파일. 커널이 그 대화의 청중이 읽을 수 있는 것만 넘긴다. 채널의 상태를 다시 싣는 차례에만 싣는다 */
    readonly sharedFiles?: ReadonlyArray<BriefingSharedFile>;
    /** 이번 차례를 연 말: 사람이 채널에 남긴 말이거나 스레드의 에이전트가 보낸 말 */
    readonly from?: { readonly kind: "person"; readonly name: string } | { readonly kind: "relay"; readonly relay: ReceivedRelay };
    /** 이 차례의 답이 설 스레드 */
    readonly replyThread?: { readonly messageId: string; readonly title: string };
    /** 아직 실리지 않은 끝난 스레드의 알림. 차례대로다 */
    readonly notes: ReadonlyArray<ChannelNoteLine>;
    readonly tools: ReadonlyArray<string>;
}

const SUMMARY_LINE = "- 채널의 상태(목표 · 진행 중인 일 · 결정 · 열린 질문)가 바뀌었으면 mcp__os__summary_update 로 요약을 고친다. 바뀐 것이 없으면 고치지 않는다.";

const intro = (input: ChannelBriefingInput): string =>
{
    switch (input.refresh)
    {
        case "first":
            return `이 세션은 채널 「${input.channel.name}」의 코디네이터 「${input.agent}」의 세션이다. 채널마다 하나이고 끊지 않고 이어 간다. 사람이 채널에서 코디네이터에게 남긴 말, 스레드의 에이전트가 보낸 말, 스레드가 끝났다는 알림이 모두 이 세션에 온다.`;
        case "compacted":
            return `이 세션의 앞부분이 압축됐다. 채널 「${input.channel.name}」의 상태를 아래 요약과 최근 일지로 다시 읽고 이어 간다.`;
        case undefined:
            return "";
    }
};

const ROLE = "받은 말에 답하면 그 답이 그 말이 온 스레드에 너의 메시지로 선다. 팀원에게 이어 맡길 일은 이미 있는 스레드면 mcp__os__thread_send, 새 일이면 mcp__os__thread_open 으로 전하고, 사람이 알아야 할 것만 mcp__os__inbox_report 로 보고한다.";

const answerLine = (thread: ChannelBriefingInput["replyThread"]): string =>
    thread === undefined ? "- 답: 이 차례의 답은 어느 스레드에도 서지 않는다." : `- 답: 이 차례의 마지막 답이 스레드 「${thread.title}」(thread=${thread.messageId})에 너의 메시지로 선다.`;

/** 이번 차례를 연 말 */
const fromSection = (input: ChannelBriefingInput): string =>
{
    const from = input.from;

    if (from === undefined)
    {
        return "";
    }

    if (from.kind === "person")
    {
        const thread = input.replyThread;

        return ["## 받은 말", `- 보낸 이: ${from.name}(사람${thread === undefined ? "" : `, 스레드 「${thread.title}」, thread=${thread.messageId}`})`, answerLine(thread)].join("\n");
    }

    const relay = from.relay;
    const thread = relay.thread;

    return [
        "## 받은 말",
        `- 보낸 이: ${relay.from}(${thread === undefined ? "" : `스레드 「${thread.title}」, thread=${thread.messageId}, `}mcp__os__coordinator_send)`,
        ...(thread === undefined ? [] : [`- 이어 맡기기: mcp__os__thread_send 에 channel=${input.channel.key}, thread=${thread.messageId}, member=${relay.from} 를 준다`]),
        chainLine(relay.hops),
        answerLine(input.replyThread),
    ].join("\n");
};

const flat = (text: string): string => text.replace(/\s*\n\s*/g, " ").trim();

const noteText = (note: ChannelNoteLine): string =>
    [
        note.line,
        ...(note.by === undefined ? [] : [`  - 끝낸 이: ${note.by}(사람이 완료로 표시)`]),
        ...((note.result ?? "").trim() === "" ? [] : [`  - 결과: ${flat(note.result ?? "")}`]),
        ...(note.error === undefined ? [] : [`  - 실패: ${flat(note.error)}`]),
        ...(note.reply === undefined || note.error !== undefined ? [] : [`  - 마지막 답: ${flat(note.reply)}`]),
    ].join("\n");

/** 끝난 스레드의 알림을 남은 몫 안에서 최근 것부터 고른다 */
const notesSection = (input: ChannelBriefingInput, budget: number): { readonly text: string; readonly cut: ReadonlyArray<string> } =>
{
    if (input.notes.length === 0)
    {
        return { text: "", cut: [] };
    }

    const rendered = input.notes.map(noteText);
    const kept: Array<string> = [];
    let used = 0;

    for (const note of [...rendered].reverse())
    {
        const cost = roughTokens(note) + 1;

        if (used + cost > budget)
        {
            break;
        }

        kept.unshift(note);
        used += cost;
    }

    const dropped = rendered.length - kept.length;
    const head = input.from === undefined ? "스레드가 끝났다는 알림이다. 이 차례의 답은 어느 스레드에도 서지 않는다. 스레드에 더 할 말은 mcp__os__thread_send 로 전한다." : "스레드가 끝났다는 알림이다.";

    return {
        text: ["## 끝난 스레드", head, ...(dropped > 0 ? [`- …(앞선 알림 ${dropped}개는 줄였다. 일지에서 읽는다)`] : []), ...kept].join("\n"),
        cut: dropped > 0 ? [`앞선 알림 ${dropped}개`] : [],
    };
};

/** 코디네이터의 채널 세션의 차례에 붙일 브리핑 */
export const composeChannelBriefing = (input: ChannelBriefingInput): Briefing =>
{
    const refresh = input.refresh !== undefined;
    const canvas = refresh ? docSection("캔버스(캔버스.md)", input.canvas, CANVAS_SHARE, "캔버스") : { text: "", cut: [] };
    const summary = refresh ? docSection(`채널 요약(${SUMMARY_PATH})`, input.summary, SUMMARY_TOKEN_LIMIT, "채널 요약") : { text: "", cut: [] };
    const digest = refresh && input.digest !== undefined ? digestSection(input.digest.day, input.digest.content) : { text: "", cut: [] };
    const state = [intro(input), refresh ? ROLE : "", refresh ? channelSection(input.channel) : "", canvas.text, summary.text, digest.text];
    const from = fromSection(input);
    const head = [...state, from];
    const tail = ["## 할 일\n" + SUMMARY_LINE, refresh ? toolsNote(input.tools) : ""];
    const left = BRIEFING_TOKEN_LIMIT - roughTokens([...head, ...tail].join("\n\n")) - 120;
    const shared = refresh ? sharedFilesWithin(input.sharedFiles ?? [], left, 200) : { text: "", cut: [], tokens: 0 };
    const build = (budget: number): { readonly briefing: Briefing; readonly used: number } =>
    {
        const notes = notesSection(input, Math.max(budget, 200));
        const cut = [...canvas.cut, ...summary.cut, ...digest.cut, ...shared.cut, ...notes.cut];
        const text = wrap([...state, shared.text, from, notes.text, ...tail], cut);

        return { briefing: { mode: "channel", text, tokens: roughTokens(text), cut }, used: roughTokens(notes.text) };
    };

    return withinLimit(build, left - shared.tokens);
};
