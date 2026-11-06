import { describe, expect, it } from "vitest";

import { BRIEFING_TOKEN_LIMIT, DIGEST_SHARE } from "./channel-briefing";
import { roughTokens } from "./channel-memory";
import { composeChannelBriefing, type ChannelBriefingInput } from "./channel-session-briefing";

/**
 * 코디네이터의 채널 세션이 차례마다 받는 브리핑(10c-5). 채널마다 하나인 세션이라 첫 차례와 압축 뒤 첫 차례만 채널의 상태(채널(목적 포함) · 요약 ·
 * 최근 일지)를 싣고, 차례마다 받은 말(누가 · 어느 스레드에서 · 답이 설 곳)과 끝난 스레드의 알림을 싣는다.
 *
 * 마케팅팀 채널: 팀장(코디네이터) · 카피 · 리서처.
 */
const digest = "# 2026-11-05 채널 일지\n\n스레드의 차례가 끝날 때마다 한 줄씩 더해요.\n\n- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피\n";
const notes = [
    { line: "- 15:10 [시장 조사](/teams/t1?thread=m3) · 리서처 · 파일: drafts/근거.md(판 1)", result: "근거 셋을 정리했어요", reply: "근거 셋을 drafts/근거.md 에 정리했어요." },
    { line: "- 15:11 [가을 카피 초안](/teams/t1?thread=m1) · 카피", by: "민지", reply: "카피 세 줄이에요." },
    { line: "- 15:12 [로고](/teams/t1?thread=m4) · 디자이너", result: "시안을 올렸어요", error: "이 말의 녹취가 없어요." },
];

const input = (extra: Partial<ChannelBriefingInput> = {}): ChannelBriefingInput => ({
    channel: { key: "team:t1", name: "마케팅", kind: "team", purpose: "가을 캠페인", members: ["팀장", "카피", "리서처"], coordinator: "팀장" },
    agent: "팀장",
    summary: "## 진행 중\n- 카피 초안",
    digest: { day: "2026-11-05", content: digest },
    notes: [],
    tools: ["mcp__os__channel_read", "mcp__os__drive_read", "mcp__os__thread_open", "mcp__os__thread_send", "mcp__os__summary_update", "mcp__os__inbox_report"],
    ...extra,
});

describe("채널 세션의 첫 차례와 압축 뒤 첫 차례", () =>
{
    it("첫 차례는 이 세션이 무엇인지와 채널(목적 포함) · 요약 · 최근 일지 · 받은 말 · 할 일 · 더 꺼내 볼 도구를 차례대로 싣는다", () =>
    {
        const briefing = composeChannelBriefing(input({ refresh: "first", from: { kind: "person", name: "민지" }, replyThread: { messageId: "m9", title: "이번 주 정리" } }));
        const text = briefing.text;
        const order = ["<channel-briefing>", "채널마다 하나이고", "## 채널", "- 목적: 가을 캠페인", "## 채널 요약(.channel/요약.md)", "## 그날 일지(.channel/요약/2026-11-05.md)", "## 받은 말", "## 할 일", "## 더 꺼내 보기", "</channel-briefing>"].map((mark) => text.indexOf(mark));

        expect(briefing.mode).toBe("channel");
        expect(order.every((at, index) => at >= 0 && (index === 0 || at > (order[index - 1] ?? 0)))).toBe(true);
        expect(text).toContain("- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피");
        expect(text).not.toContain("하루 끝");
    });

    it("압축 뒤 첫 차례는 압축했다는 것과 요약 · 최근 일지를 다시 실어 채널의 상태를 되찾게 한다", () =>
    {
        const text = composeChannelBriefing(input({ refresh: "compacted", notes })).text;

        expect(text).toContain("이 세션의 앞부분이 압축됐다");
        expect(text).toContain("## 채널 요약(.channel/요약.md)\n## 진행 중");
        expect(text).toContain("## 그날 일지(.channel/요약/2026-11-05.md)\n- 14:32");
    });

    it("최근 일지가 없으면 없다고 적고, 몫을 넘으면 최근 줄을 남기고 앞선 줄을 잘라 그 수를 적는다", () =>
    {
        const many = Array.from({ length: 200 }, (_, index) => `- 10:${String(index % 60).padStart(2, "0")} [${index}번째 스레드](/teams/t1?thread=m${index}) · 카피`).join("\n");
        const empty = composeChannelBriefing(input({ refresh: "first", digest: { day: "2026-11-05", content: "# 2026-11-05 채널 일지\n" } })).text;
        const crowded = composeChannelBriefing(input({ refresh: "first", digest: { day: "2026-11-05", content: many } }));

        expect(empty).toContain("## 그날 일지(.channel/요약/2026-11-05.md)\n(아직 없다)");
        expect(crowded.text).toContain("199번째 스레드");
        expect(crowded.text).not.toContain("[0번째 스레드]");
        expect(crowded.cut.find((each) => each.startsWith("그날 일지의 앞선 줄"))).toMatch(/^그날 일지의 앞선 줄 \d+개$/);
        expect(roughTokens(crowded.text)).toBeLessThanOrEqual(BRIEFING_TOKEN_LIMIT);
        expect(DIGEST_SHARE).toBeLessThan(BRIEFING_TOKEN_LIMIT);
    });

    it("다음 차례는 채널의 상태를 다시 싣지 않는다", () =>
    {
        const text = composeChannelBriefing(input({ from: { kind: "person", name: "민지" }, replyThread: { messageId: "m9", title: "이번 주 정리" } })).text;

        expect(text).not.toContain("## 채널 요약");
        expect(text).not.toContain("## 그날 일지");
        expect(text).not.toContain("## 더 꺼내 보기");
        expect(text).toContain("## 받은 말");
    });
});

describe("받은 말과 답이 설 곳", () =>
{
    it("사람이 채널에 남긴 말이면 남긴 사람과 그 스레드, 이 차례의 마지막 답이 그 스레드에 너의 메시지로 선다는 것을 적는다", () =>
    {
        const text = composeChannelBriefing(input({ from: { kind: "person", name: "민지" }, replyThread: { messageId: "m9", title: "이번 주 정리" } })).text;

        expect(text).toContain("- 보낸 이: 민지(사람, 스레드 「이번 주 정리」, thread=m9)");
        expect(text).toContain("- 답: 이 차례의 마지막 답이 스레드 「이번 주 정리」(thread=m9)에 너의 메시지로 선다.");
    });

    it("스레드의 에이전트가 보낸 말이면 보낸 이와 스레드, 이어 맡길 때 줄 값, 사슬의 남은 횟수와 답이 설 스레드를 적는다", () =>
    {
        const text = composeChannelBriefing(input({
            from: { kind: "relay", relay: { from: "카피", via: "coordinator.send", thread: { messageId: "m1", title: "가을 카피 초안" }, hops: 1 } },
            replyThread: { messageId: "m1", title: "가을 카피 초안" },
        })).text;

        expect(text).toContain("- 보낸 이: 카피(스레드 「가을 카피 초안」, thread=m1, mcp__os__coordinator_send)");
        expect(text).toContain("- 이어 맡기기: mcp__os__thread_send 에 channel=team:t1, thread=m1, member=카피 를 준다");
        expect(text).toContain("사람의 말 뒤 에이전트끼리 1번째로 전한 말이다");
        expect(text).toContain("- 답: 이 차례의 마지막 답이 스레드 「가을 카피 초안」(thread=m1)에 너의 메시지로 선다.");
    });
});

describe("끝난 스레드의 알림", () =>
{
    it("알림마다 그 스레드로 가는 한 줄 · 결과 · 마지막 답(실패면 까닭)을 싣고, 사람이 완료로 끝냈으면 그 사람을 적으며, 알림으로 깨운 차례의 답은 어느 스레드에도 서지 않는다고 적는다", () =>
    {
        const text = composeChannelBriefing(input({ notes })).text;

        expect(text).toContain("## 끝난 스레드");
        expect(text).toContain("이 차례의 답은 어느 스레드에도 서지 않는다");
        expect(text).toContain("- 15:10 [시장 조사](/teams/t1?thread=m3) · 리서처 · 파일: drafts/근거.md(판 1)\n  - 결과: 근거 셋을 정리했어요\n  - 마지막 답: 근거 셋을 drafts/근거.md 에 정리했어요.");
        expect(text).toContain("- 15:11 [가을 카피 초안](/teams/t1?thread=m1) · 카피\n  - 끝낸 이: 민지(사람이 완료로 표시)\n  - 마지막 답: 카피 세 줄이에요.");
        expect(text).toContain("- 15:12 [로고](/teams/t1?thread=m4) · 디자이너\n  - 결과: 시안을 올렸어요\n  - 실패: 이 말의 녹취가 없어요.");
    });

    it("받은 말과 알림이 함께 오면 둘 다 싣고, 답은 받은 말의 스레드에 선다", () =>
    {
        const text = composeChannelBriefing(input({ notes, from: { kind: "person", name: "민지" }, replyThread: { messageId: "m9", title: "이번 주 정리" } })).text;

        expect(text).toContain("## 받은 말");
        expect(text).toContain("## 끝난 스레드");
        expect(text).not.toContain("이 차례의 답은 어느 스레드에도 서지 않는다");
    });

    it("알림이 많으면 최근 것부터 몫을 채우고 앞선 알림의 수를 적는다. 브리핑은 4천 토큰을 넘지 않는다", () =>
    {
        const many = Array.from({ length: 80 }, (_, index) => ({ line: `- 10:${String(index % 60).padStart(2, "0")} [${index}번째 스레드](/teams/t1?thread=m${index}) · 카피`, reply: "가".repeat(150) }));
        const briefing = composeChannelBriefing(input({ refresh: "first", notes: many }));

        expect(roughTokens(briefing.text)).toBeLessThanOrEqual(BRIEFING_TOKEN_LIMIT);
        expect(briefing.text).toContain("79번째 스레드");
        expect(briefing.text).not.toContain("[0번째 스레드]");
        expect(briefing.cut.find((each) => each.startsWith("앞선 알림"))).toMatch(/^앞선 알림 \d+개$/);
    });
});

describe("이 채널 공간에 공유받은 파일", () =>
{
    const shared = [{ path: "시안/D.md", space: "team:design", owner: "디자인", access: "edit" as const, updatedAt: "2026-11-05T04:00:00.000Z" }];

    it("채널의 상태를 다시 싣는 차례에는 최근 일지 뒤에 공유받은 파일을 주인 공간과 권한과 함께 싣고, 다음 차례에는 싣지 않는다", () =>
    {
        const text = composeChannelBriefing(input({ refresh: "first", sharedFiles: shared })).text;
        const order = ["## 그날 일지(.channel/요약/2026-11-05.md)", "## 이 채널 공간에 공유받은 파일", "- 시안/D.md · 주인 디자인(space=team:design) · 고치기", "## 할 일"].map((mark) => text.indexOf(mark));

        expect(order.every((at, index) => at >= 0 && (index === 0 || at > (order[index - 1] ?? 0)))).toBe(true);
        expect(composeChannelBriefing(input({ refresh: "compacted", sharedFiles: shared })).text).toContain("- 시안/D.md");
        expect(composeChannelBriefing(input({ sharedFiles: shared, from: { kind: "person", name: "민지" } })).text).not.toContain("공유받은 파일");
    });

    it("알림이 많고 목적 · 요약이 몫을 다 쓰면 공유받은 파일 목록을 먼저 줄여 줄인 것에 적고, 브리핑은 4천 토큰을 넘지 않는다", () =>
    {
        const many = Array.from({ length: 80 }, (_, index) => ({ line: `- 10:${String(index % 60).padStart(2, "0")} [${index}번째 스레드](/teams/t1?thread=m${index}) · 카피`, reply: "가".repeat(150) }));
        const long = Array.from({ length: 12 }, (_, index) => `- 1${index}:00 ${"일".repeat(40)}`).join("\n");
        const briefing = composeChannelBriefing(input({ refresh: "first", notes: many, channel: { ...input().channel, purpose: "목".repeat(200) }, summary: "요".repeat(1_200), digest: { day: "2026-11-05", content: long }, sharedFiles: shared }));

        expect(roughTokens(briefing.text)).toBeLessThanOrEqual(BRIEFING_TOKEN_LIMIT);
        expect(briefing.text).not.toContain("- 시안/D.md");
        expect(briefing.cut).toContain("공유받은 파일 1개");
    });
});

describe("요약을 고치는 때", () =>
{
    it("차례마다 채널의 상태(목표 · 진행 중인 일 · 결정 · 열린 질문)가 바뀌었을 때 summary_update 로 요약을 고치라고 한 줄 싣는다", () =>
    {
        const texts = [input({ refresh: "first" }), input({ notes }), input({ from: { kind: "person", name: "민지" } })].map((each) => composeChannelBriefing(each).text);

        expect(texts.every((text) => text.includes("- 채널의 상태(목표 · 진행 중인 일 · 결정 · 열린 질문)가 바뀌었으면 mcp__os__summary_update 로 요약을 고친다."))).toBe(true);
    });
});
