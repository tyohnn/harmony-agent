import { describe, expect, it } from "vitest";

import { BRIEFING_TOKEN_LIMIT, composeBriefing, composeDayBriefing, DIGEST_SHARE, type BriefingInput, type DayBriefingInput, type ThreadLine } from "./channel-briefing";
import { roughTokens } from "./channel-memory";

/**
 * 스레드에서 멘션되거나 불린 에이전트가 받는 브리핑. 첫 차례에는 채널 · 캔버스 · 요약 · 위임 · 스레드의 지금까지 · 더 꺼내 보는
 * 도구를, 다음 차례에는 지난 차례 뒤 다른 세션에 새로 온 말만 싣는다. 크기는 늘 상한 안이다.
 *
 * 마케팅팀 채널: 팀장(코디네이터) · 카피 · 조사. 민지가 본문에서 @조사 를 부른 스레드에 카피가 뒤에 불린다.
 */
const root: ThreadLine = { at: "2026-11-05T05:00:00.000Z", who: "민지", role: "root", text: "@조사 가을 캠핑 시장을 조사해 줘" };
const research: ReadonlyArray<ThreadLine> = [
    { at: "2026-11-05T05:01:00.000Z", who: "조사", role: "agent", text: "캠핑 인구는 늘고 있고 20대가 많아요.", sessionId: "s-research" },
    { at: "2026-11-05T05:02:00.000Z", who: "민지", role: "human", text: "좋아, 카피 쪽에도 넘길게", sessionId: "s-research" },
];

const input = (extra: Partial<BriefingInput> = {}): BriefingInput => ({
    channel: { key: "team:t1", name: "마케팅", kind: "team", members: ["팀장", "카피", "조사"], coordinator: "팀장" },
    agent: "카피",
    root,
    lines: research,
    canvas: "# 가을 캠페인\n목표: 20대 캠퍼",
    summary: "## 진행 중\n- 시장 조사(조사)",
    tools: ["mcp__os__drive_list", "mcp__os__drive_read", "mcp__os__drive_write", "mcp__os__channel_read", "mcp__os__channel_search"],
    timezone: "Asia/Seoul",
    ...extra,
});

describe("첫 차례의 브리핑", () =>
{
    it("채널 · 캔버스 · 채널 요약 · 스레드의 지금까지 · 더 꺼내 보는 도구를 차례대로 싣고 틀(<channel-briefing>)로 감싼다", () =>
    {
        const briefing = composeBriefing(input());
        const text = briefing?.text ?? "";
        const order = ["<channel-briefing>", "## 채널", "## 캔버스(캔버스.md)", "## 채널 요약(.channel/요약.md)", "## 스레드의 지금까지", "## 더 꺼내 보기", "</channel-briefing>"].map((mark) => text.indexOf(mark));

        expect(briefing?.mode).toBe("first");
        expect(order.every((at, index) => at >= 0 && (index === 0 || at > (order[index - 1] ?? 0)))).toBe(true);
        expect(text).toContain("팀 「마케팅」의 채널이다(team:t1)");
        expect(text).toContain("코디네이터: 팀장");
        expect(text).toContain("목표: 20대 캠퍼");
        expect(text).toContain("- 시장 조사(조사)");
        expect(briefing?.cut).toEqual([]);
    });

    it("스레드의 지금까지는 멘션한 처음 말과 다른 세션의 답 · 사람의 말을 그 채널의 시간대로 적는다", () =>
    {
        const text = composeBriefing(input())?.text ?? "";

        expect(text).toContain("- 11-05 14:00 민지(처음 말): @조사 가을 캠핑 시장을 조사해 줘");
        expect(text).toContain("- 11-05 14:01 조사: 캠핑 인구는 늘고 있고 20대가 많아요.");
        expect(text).toContain("- 11-05 14:02 민지(사람): 좋아, 카피 쪽에도 넘길게");
    });

    it("더 꺼내 보는 도구는 그 세션에 붙은 것만 모델이 보는 이름으로 적고, 쓰는 도구(drive_write)는 적지 않는다", () =>
    {
        const text = composeBriefing(input())?.text ?? "";

        expect(text).toContain("- mcp__os__channel_read: 채널 본문과 스레드를 차례대로 읽는다");
        expect(text).toContain("- mcp__os__channel_search");
        expect(text).not.toContain("mcp__os__drive_write");
        expect(text).not.toContain("mcp__os__summary_update");
    });

    it("스레드를 끝내는 도구(thread_done)가 붙었으면 일을 마쳤을 때만 결과 한두 줄로 끝낸다고 적는다(10c-5)", () =>
    {
        const text = composeBriefing(input({ tools: [...input().tools, "mcp__os__thread_done"] }))?.text ?? "";

        expect(text).toContain("- mcp__os__thread_done: 맡은 일을 마쳤으면 결과 한두 줄로 이 스레드를 끝낸다. 코디네이터에게 결과가 간다. 되묻거나 아직 하는 중이면 부르지 않는다");
    });

    it("코디네이터가 연 스레드면 위임을 알리고, 캔버스와 요약이 없으면 없다고 적는다", () =>
    {
        const text = composeBriefing(input({ delegatedBy: "팀장", canvas: undefined, summary: "  " }))?.text ?? "";

        expect(text).toContain("코디네이터(팀장)가 이 스레드를 열어 일을 넘겼다. 첫 말이 위임장이다");
        expect(text).toContain("## 캔버스(캔버스.md)\n(아직 없다)");
        expect(text).toContain("## 채널 요약(.channel/요약.md)\n(아직 없다)");
    });

    it("캔버스는 600, 요약은 2천 토큰의 몫만큼 자르고, 자른 것을 브리핑 끝과 cut 에 적는다", () =>
    {
        const briefing = composeBriefing(input({ canvas: "캔".repeat(600), summary: "요".repeat(1_500) }));

        expect(briefing?.cut).toEqual(["캔버스의 뒷부분(약 300토큰)", "채널 요약의 뒷부분(약 250토큰)"]);
        expect(briefing?.text).toContain("(상한 때문에 줄인 것: 캔버스의 뒷부분(약 300토큰), 채널 요약의 뒷부분(약 250토큰))");
    });

    it("스레드가 길면 처음 말을 늘 두고 최근 말부터 남은 몫을 채우며, 줄인 앞선 말의 수와 읽는 도구를 알린다. 브리핑은 4천 토큰을 넘지 않는다", () =>
    {
        const many: ReadonlyArray<ThreadLine> = Array.from({ length: 60 }, (_, index) => ({
            at: new Date(Date.parse("2026-11-05T06:00:00.000Z") + index * 60_000).toISOString(),
            who: "조사",
            role: "agent",
            text: `${index}번째 답 ${"가".repeat(200)}`,
            sessionId: "s-research",
        }));
        const briefing = composeBriefing(input({ lines: many, canvas: "캔".repeat(1_000), summary: "요".repeat(2_500) }));
        const text = briefing?.text ?? "";

        expect(roughTokens(text)).toBeLessThanOrEqual(BRIEFING_TOKEN_LIMIT);
        expect(briefing?.tokens).toBe(roughTokens(text));
        expect(text).toContain("민지(처음 말)");
        expect(text).toContain("59번째 답");
        expect(text).not.toContain("- 11-05 15:00 조사: 0번째 답");
        expect(briefing?.cut.find((each) => each.startsWith("스레드의 앞선 말"))).toMatch(/^스레드의 앞선 말 \d+개$/);
        expect(text).toContain("mcp__os__channel_read 로 읽는다");
    });

    it("말 하나가 길면 300 토큰에서 자르고 그 뒤를 줄였다고 적는다", () =>
    {
        const briefing = composeBriefing(input({ lines: [{ at: "2026-11-05T05:01:00.000Z", who: "조사", role: "agent", text: "가".repeat(500), sessionId: "s" }] }));

        expect(briefing?.text).toContain("…(뒷부분 줄임)");
        expect(briefing?.cut).toEqual(["긴 말 1개의 뒷부분"]);
    });
});

describe("다음 차례의 브리핑(차이)", () =>
{
    it("지난 차례를 시작한 뒤 다른 세션에 새로 온 말만 싣는다. 스레드에 둘째로 불린 에이전트도 그 뒤의 말을 받는다", () =>
    {
        const briefing = composeBriefing(input({ since: "2026-11-05T05:01:30.000Z" }));

        expect(briefing?.mode).toBe("delta");
        expect(briefing?.text).toContain("지난 차례 뒤 이 스레드의 다른 세션에 새로 온 말이다.");
        expect(briefing?.text).toContain("좋아, 카피 쪽에도 넘길게");
        expect(briefing?.text).not.toContain("캠핑 인구는");
        expect(briefing?.text).not.toContain("## 채널");
    });

    it("새로 온 말이 없으면 브리핑을 붙이지 않는다", () =>
    {
        expect(composeBriefing(input({ since: "2026-11-05T06:00:00.000Z" }))).toBeUndefined();
    });
});

describe("코디네이터가 전한 말로 시작한 스레드의 차례(10c-4)", () =>
{
    const relayed = { from: "팀장", via: "thread.send", hops: 2 } as const;

    it("누가 전했는지 · 답은 스레드에 남기고 코디네이터에게 돌려줄 말은 coordinator_send 로 보낸다는 것 · 사슬의 남은 횟수를 적는다", () =>
    {
        const text = composeBriefing(input({ relayed, tools: [...input().tools, "mcp__os__coordinator_send"] }))?.text ?? "";

        expect(text).toContain("## 전한 말\n- 보낸 이: 팀장(코디네이터, 채널 세션에서 mcp__os__thread_send)");
        expect(text).toContain("코디네이터에게 따로 전할 말은 mcp__os__coordinator_send 로 보낸다");
        expect(text).toContain("사람의 말 뒤 에이전트끼리 2번째로 전한 말이다. 3번까지 전할 수 있어 이 말에서 1번 더 전할 수 있다.");
        expect(text).toContain("- mcp__os__coordinator_send: 코디네이터에게 말을 전한다");
    });

    it("다음 차례에 새로 온 말이 없어도 전한 말이면 그것만 실은 브리핑을 붙이고, 상한에 닿았으면 더 전하지 못한다고 적는다", () =>
    {
        const briefing = composeBriefing(input({ since: "2026-11-05T06:00:00.000Z", relayed: { ...relayed, hops: 3 } }));

        expect(briefing?.mode).toBe("delta");
        expect(briefing?.text).toContain("## 전한 말");
        expect(briefing?.text).toContain("이 말에서는 더 전하지 못한다");
        expect(briefing?.text).not.toContain("지난 차례 뒤 이 스레드의 다른 세션에 새로 온 말이다.");
    });

    it("스레드에 선 전한 말은 코디네이터가 전한 말로 적는다", () =>
    {
        const text = composeBriefing(input({ lines: [{ at: "2026-11-05T05:03:00.000Z", who: "팀장", role: "relay", text: "근거 자료를 붙여 줘", sessionId: "s-research" }] }))?.text ?? "";

        expect(text).toContain("- 11-05 14:03 팀장(코디네이터가 전한 말): 근거 자료를 붙여 줘");
    });
});

describe("코디네이터의 채널 세션 브리핑(10c-4)", () =>
{
    const digest = "# 2026-11-05 채널 일지\n\n스레드의 차례가 끝날 때마다 한 줄씩 더해요.\n\n- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피\n- 15:10 [시장 조사](/teams/t1?thread=m2) · 조사\n";
    const day = (extra: Partial<DayBriefingInput> = {}): DayBriefingInput => ({
        channel: { key: "team:t1", name: "마케팅", kind: "team", members: ["팀장", "카피", "조사"], coordinator: "팀장" },
        agent: "팀장",
        day: "2026-11-05",
        first: true,
        closing: false,
        canvas: "# 가을 캠페인",
        summary: "## 진행 중\n- 카피 초안",
        digest,
        received: { from: "카피", via: "coordinator.send", thread: { messageId: "m1", title: "가을 카피 초안" }, hops: 1 },
        tools: ["mcp__os__channel_read", "mcp__os__drive_read", "mcp__os__thread_open", "mcp__os__thread_send", "mcp__os__summary_update", "mcp__os__inbox_report"],
        ...extra,
    });

    it("첫 차례는 채널 세션이 무엇인지와 채널 · 캔버스 · 요약 · 그날 일지 · 받은 말 · 더 꺼내 볼 도구를 차례대로 싣는다", () =>
    {
        const briefing = composeDayBriefing(day());
        const text = briefing.text;
        const order = ["<channel-briefing>", "2026-11-05 채널 세션이다", "## 채널", "## 캔버스(캔버스.md)", "## 채널 요약(.channel/요약.md)", "## 그날 일지(.channel/요약/2026-11-05.md)", "## 받은 말", "## 더 꺼내 보기", "</channel-briefing>"].map((mark) => text.indexOf(mark));

        expect(briefing.mode).toBe("day");
        expect(order.every((at, index) => at >= 0 && (index === 0 || at > (order[index - 1] ?? 0)))).toBe(true);
        expect(text).toContain("- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피");
        expect(text).not.toContain("스레드의 차례가 끝날 때마다");
        expect(text).toContain("- mcp__os__thread_send: 이미 있는 스레드의 에이전트에게 말을 전한다");
    });

    it("받은 말은 보낸 이와 스레드, 되돌려 보낼 도구에 줄 값, 사슬의 남은 횟수를 적는다", () =>
    {
        const text = composeDayBriefing(day()).text;

        expect(text).toContain("- 보낸 이: 카피(스레드 「가을 카피 초안」, thread=m1, mcp__os__coordinator_send)");
        expect(text).toContain("- 되돌려 보내기: mcp__os__thread_send 에 channel=team:t1, thread=m1, member=카피 를 준다");
        expect(text).toContain("사람의 말 뒤 에이전트끼리 1번째로 전한 말이다. 3번까지 전할 수 있어 이 말에서 2번 더 전할 수 있다.");
    });

    it("다음 차례는 받은 말만 싣고, 하루 끝 차례는 받은 말 대신 그날 일지를 다시 싣는다", () =>
    {
        const later = composeDayBriefing(day({ first: false })).text;
        const closing = composeDayBriefing(day({ first: false, closing: true, received: undefined })).text;

        expect(later).toContain("## 받은 말");
        expect(later).not.toContain("## 채널 요약");
        expect(later).not.toContain("## 그날 일지");
        expect(closing).toContain("채널 「마케팅」의 하루가 끝났다");
        expect(closing).toContain("## 그날 일지(.channel/요약/2026-11-05.md)\n- 14:32");
        expect(closing).not.toContain("## 받은 말");
    });

    it("그날 일지가 없으면 없다고 적고, 몫을 넘으면 최근 줄을 남기고 앞선 줄을 잘라 그 수를 적는다", () =>
    {
        const many = Array.from({ length: 200 }, (_, index) => `- 10:${String(index % 60).padStart(2, "0")} [${index}번째 스레드](/teams/t1?thread=m${index}) · 카피`).join("\n");
        const empty = composeDayBriefing(day({ digest: undefined })).text;
        const crowded = composeDayBriefing(day({ digest: many }));

        expect(empty).toContain("## 그날 일지(.channel/요약/2026-11-05.md)\n(아직 없다)");
        expect(crowded.text).toContain("199번째 스레드");
        expect(crowded.text).not.toContain("[0번째 스레드]");
        expect(crowded.cut.find((each) => each.startsWith("그날 일지의 앞선 줄"))).toMatch(/^그날 일지의 앞선 줄 \d+개$/);
        expect(roughTokens(crowded.text)).toBeLessThanOrEqual(BRIEFING_TOKEN_LIMIT);
        expect(DIGEST_SHARE).toBeLessThan(BRIEFING_TOKEN_LIMIT);
    });
});
