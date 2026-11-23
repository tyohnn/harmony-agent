import { describe, expect, it } from "vitest";

import { BRIEFING_TOKEN_LIMIT, MEMORY_SHARE } from "./channel-briefing";
import { roughTokens } from "./channel-memory";
import { composeChannelBriefing, type ChannelBriefingInput } from "./channel-session-briefing";
import type { PlacedMemory } from "./memory-folder";

/**
 * 코디네이터의 채널 세션이 턴마다 받는 브리핑(10c-5). 채널마다 하나인 세션이라 첫 턴과 압축 뒤 첫 턴만 채널의 상태(채널(목적 포함) · 메모리)를
 * 싣고, 턴마다 받은 말(누가 · 어느 스레드에서 · 답이 설 곳)과 끝난 스레드의 알림을 싣는다.
 *
 * 마케팅팀 채널: 팀장(코디네이터) · 카피 · 리서처.
 */
/** 프로젝트 → 코디네이터 자신 자리의 메모리 */
const memoryOf = (index: string, own: string = "- 보고는 짧게"): ReadonlyArray<PlacedMemory> => [
    { place: { kind: "project", root: "/memories/project", space: { kind: "project", projectId: "p1" } }, index, files: [{ path: "memory/decisions.md", name: "결정", description: "정한 것과 이유" }] },
    { place: { kind: "agent", root: "/memories/agent", space: { kind: "agent", instanceId: "팀장" } }, index: own, files: [] },
];
const notes = [
    { line: "- 15:10 [시장 조사](/teams/t1?thread=m3) · 리서처 · 파일: drafts/근거.md(버전 1)", result: "근거 셋을 정리했어요", reply: "근거 셋을 drafts/근거.md 에 정리했어요." },
    { line: "- 15:11 [가을 카피 초안](/teams/t1?thread=m1) · 카피", by: "민지", reply: "카피 세 줄이에요." },
    { line: "- 15:12 [로고](/teams/t1?thread=m4) · 디자이너", result: "시안을 올렸어요", error: "이 말의 녹화가 없어요." },
];

const input = (extra: Partial<ChannelBriefingInput> = {}): ChannelBriefingInput => ({
    channel: { key: "project:p1", name: "마케팅", kind: "project", purpose: "가을 캠페인", members: ["팀장", "카피", "리서처"], coordinator: "팀장" },
    agent: "팀장",
    memory: memoryOf("## 진행 중\n- 카피 초안"),
    notes: [],
    tools: ["mcp__os__project_read", "mcp__os__drive_read", "mcp__os__thread_open", "mcp__os__thread_send", "mcp__os__memory_view", "mcp__os__memory_str_replace"],
    ...extra,
});

describe("채널 세션의 첫 턴과 압축 뒤 첫 턴", () =>
{
    it("첫 턴은 이 세션이 무엇인지와 채널(목적 포함) · 메모리(채널 → 코디네이터 자신) · 받은 말 · 더 꺼내 볼 도구를 차례대로 싣는다", () =>
    {
        const briefing = composeChannelBriefing(input({ refresh: "first", from: { kind: "person", name: "민지" }, replyThread: { messageId: "m9", title: "이번 주 정리" } }));
        const text = briefing.text;
        const order = ["<channel-briefing>", "채널마다 하나이고", "## 채널", "- 목적: 가을 캠페인", "## 메모리", "- 카피 초안", "/memories/project/decisions.md · 결정: 정한 것과 이유", "- 보고는 짧게", "## 받은 말", "## 더 꺼내 보기", "</channel-briefing>"].map((mark) => text.indexOf(mark));

        expect(briefing.mode).toBe("channel");
        expect(order.every((at, index) => at >= 0 && (index === 0 || at > (order[index - 1] ?? 0)))).toBe(true);
        expect(text).not.toContain("하루 끝");
        expect(text).not.toContain("일지");
    });

    it("압축 뒤 첫 턴은 압축했다는 것과 메모리를 다시 실어 채널의 상태를 되찾게 한다", () =>
    {
        const text = composeChannelBriefing(input({ refresh: "compacted", notes })).text;

        expect(text).toContain("이 세션의 앞부분이 압축됐다");
        expect(text).toContain("MEMORY.md(/memories/project/MEMORY.md):\n## 진행 중");
    });

    it("메모리는 자리를 합쳐 몫 안에서 싣고, 넘으면 자른 것을 적는다", () =>
    {
        const crowded = composeChannelBriefing(input({ refresh: "first", memory: memoryOf("요".repeat(2_000), "나".repeat(2_000)) }));
        const section = crowded.text.slice(crowded.text.indexOf("## 메모리"), crowded.text.indexOf("## 더 꺼내 보기"));

        expect(roughTokens(section)).toBeLessThanOrEqual(MEMORY_SHARE);
        expect(crowded.cut).toEqual(expect.arrayContaining(["/memories/project/MEMORY.md 의 뒷부분", "/memories/agent/MEMORY.md 의 뒷부분"]));
        expect(roughTokens(crowded.text)).toBeLessThanOrEqual(BRIEFING_TOKEN_LIMIT);
    });

    it("다음 턴은 채널의 상태를 다시 싣지 않는다", () =>
    {
        const text = composeChannelBriefing(input({ from: { kind: "person", name: "민지" }, replyThread: { messageId: "m9", title: "이번 주 정리" } })).text;

        expect(text).not.toContain("## 메모리");
        expect(text).not.toContain("## 더 꺼내 보기");
        expect(text).toContain("## 받은 말");
    });
});

describe("받은 말과 답이 설 곳", () =>
{
    it("사람이 채널에 남긴 말이면 남긴 사람과 그 스레드, 이 턴의 마지막 답이 그 스레드에 너의 메시지로 선다는 것을 적는다", () =>
    {
        const text = composeChannelBriefing(input({ from: { kind: "person", name: "민지" }, replyThread: { messageId: "m9", title: "이번 주 정리" } })).text;

        expect(text).toContain("- 보낸 이: 민지(사람, 스레드 「이번 주 정리」, thread=m9)");
        expect(text).toContain("- 답: 이 턴의 마지막 답이 스레드 「이번 주 정리」(thread=m9)에 너의 메시지로 선다.");
    });

    it("스레드의 에이전트가 보낸 메시지이면 보낸 이와 스레드, 이어 맡길 때 줄 값과 답이 설 스레드를 적는다", () =>
    {
        const text = composeChannelBriefing(input({
            from: { kind: "relay", relay: { from: "카피", via: "coordinator.send", thread: { messageId: "m1", title: "가을 카피 초안" } } },
            replyThread: { messageId: "m1", title: "가을 카피 초안" },
        })).text;

        expect(text).toContain("- 보낸 이: 카피(스레드 「가을 카피 초안」, thread=m1, mcp__os__coordinator_send)");
        expect(text).toContain("- 이어 맡기기: mcp__os__thread_send 에 channel=project:p1, thread=m1, member=카피 를 준다");
        expect(text).toContain("- 답: 이 턴의 마지막 답이 스레드 「가을 카피 초안」(thread=m1)에 너의 메시지로 선다.");
    });
});

describe("끝난 스레드의 알림", () =>
{
    it("알림마다 그 스레드로 가는 한 줄 · 결과 · 마지막 답(실패면 이유)을 싣고, 사람이 완료로 끝냈으면 그 사람을 적으며, 알림으로 실행한 턴의 답은 어느 스레드에도 서지 않는다고 적는다", () =>
    {
        const text = composeChannelBriefing(input({ notes })).text;

        expect(text).toContain("## 끝난 스레드");
        expect(text).toContain("이 턴의 답은 어느 스레드에도 서지 않는다");
        expect(text).toContain("- 15:10 [시장 조사](/teams/t1?thread=m3) · 리서처 · 파일: drafts/근거.md(버전 1)\n  - 결과: 근거 셋을 정리했어요\n  - 마지막 답: 근거 셋을 drafts/근거.md 에 정리했어요.");
        expect(text).toContain("- 15:11 [가을 카피 초안](/teams/t1?thread=m1) · 카피\n  - 끝낸 이: 민지(사람이 완료로 표시)\n  - 마지막 답: 카피 세 줄이에요.");
        expect(text).toContain("- 15:12 [로고](/teams/t1?thread=m4) · 디자이너\n  - 결과: 시안을 올렸어요\n  - 실패: 이 말의 녹화가 없어요.");
    });

    it("받은 말과 알림이 함께 오면 둘 다 싣고, 답은 받은 말의 스레드에 선다", () =>
    {
        const text = composeChannelBriefing(input({ notes, from: { kind: "person", name: "민지" }, replyThread: { messageId: "m9", title: "이번 주 정리" } })).text;

        expect(text).toContain("## 받은 말");
        expect(text).toContain("## 끝난 스레드");
        expect(text).not.toContain("이 턴의 답은 어느 스레드에도 서지 않는다");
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

    it("채널의 상태를 다시 싣는 턴에는 메모리 뒤에 공유받은 파일을 주인 공간과 권한과 함께 싣고, 다음 턴에는 싣지 않는다", () =>
    {
        const text = composeChannelBriefing(input({ refresh: "first", sharedFiles: shared })).text;
        const order = ["## 메모리", "## 이 채널 공간에 공유받은 파일", "- 시안/D.md · 주인 디자인(space=team:design) · 고치기", "## 더 꺼내 보기"].map((mark) => text.indexOf(mark));

        expect(order.every((at, index) => at >= 0 && (index === 0 || at > (order[index - 1] ?? 0)))).toBe(true);
        expect(composeChannelBriefing(input({ refresh: "compacted", sharedFiles: shared })).text).toContain("- 시안/D.md");
        expect(composeChannelBriefing(input({ sharedFiles: shared, from: { kind: "person", name: "민지" } })).text).not.toContain("공유받은 파일");
    });

    it("알림이 많고 목적 · 메모리가 몫을 다 쓰면 공유받은 파일 목록을 먼저 줄여 줄인 것에 적고, 브리핑은 4천 토큰을 넘지 않는다", () =>
    {
        const many = Array.from({ length: 80 }, (_, index) => ({ line: `- 10:${String(index % 60).padStart(2, "0")} [${index}번째 스레드](/teams/t1?thread=m${index}) · 카피`, reply: "가".repeat(150) }));
        const briefing = composeChannelBriefing(input({ refresh: "first", notes: many, channel: { ...input().channel, purpose: "목".repeat(200) }, memory: memoryOf("요".repeat(1_200), "나".repeat(1_200)), sharedFiles: shared }));

        expect(roughTokens(briefing.text)).toBeLessThanOrEqual(BRIEFING_TOKEN_LIMIT);
        expect(briefing.text).not.toContain("- 시안/D.md");
        expect(briefing.cut).toContain("공유받은 파일 1개");
    });
});

describe("채널의 메모리를 고치는 때", () =>
{
    it("브리핑은 MEMORY.md 를 고치라는 줄을 턴마다 되풀이하지 않는다. 그 한 줄은 코디네이터의 시스템 프롬프트에 있다(memoryGuide)", () =>
    {
        const texts = [input({ refresh: "first" }), input({ notes }), input({ from: { kind: "person", name: "민지" } })].map((each) => composeChannelBriefing(each).text);

        expect(texts.some((text) => text.includes("MEMORY.md)를 mcp__os__memory_str_replace"))).toBe(false);
        expect(texts.some((text) => text.includes("## 할 일"))).toBe(false);
    });
});

describe("하모니의 보드(2026-11-23)", () =>
{
    it("채널의 상태를 싣는 턴에는 보드를 이끄는 길과 깨우는 규칙을 적는다 — 보고에 답해도 담당자는 실행되지 않는다", () =>
    {
        const text = composeChannelBriefing(input({ refresh: "first" })).text;

        expect(text).toContain("목표는 mcp__os__task_create 로 작업 트리로 만들고");
        expect(text).toContain("보고에 답한 말은 그 스레드에 서기만 하고 담당자를 실행하지 않는다");
        expect(text).toContain("에이전트를 멘션해도 그 에이전트는 실행되지 않는다");
    });
});
