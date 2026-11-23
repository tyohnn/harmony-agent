import { describe, expect, it } from "vitest";

import { BRIEFING_TOKEN_LIMIT, composeBriefing, SHARED_FILES_SHARE, type BriefingInput, type BriefingSharedFile, type ThreadLine } from "./channel-briefing";
import { roughTokens } from "./channel-memory";
import type { PlacedMemory } from "./memory-folder";

/**
 * 스레드에서 멘션된 에이전트가 받는 브리핑. 첫 턴에는 채널(목적 포함) · 메모리 · 위임 · 스레드의 지금까지 · 더 꺼내 보는
 * 도구를, 다음 턴에는 지난 턴 뒤 다른 세션에 새로 온 말만 싣는다. 크기는 늘 상한 안이다.
 *
 * 마케팅팀 채널: 팀장(코디네이터) · 카피 · 조사. 민지가 본문에서 @조사 를 멘션한 스레드에 카피가 뒤에 멘션된다.
 */
const root: ThreadLine = { at: "2026-11-05T05:00:00.000Z", who: "민지", role: "root", text: "@조사 가을 캠핑 시장을 조사해 줘" };
const research: ReadonlyArray<ThreadLine> = [
    { at: "2026-11-05T05:01:00.000Z", who: "조사", role: "agent", text: "캠핑 인구는 늘고 있고 20대가 많아요.", sessionId: "s-research" },
    { at: "2026-11-05T05:02:00.000Z", who: "민지", role: "human", text: "좋아, 카피 쪽에도 넘길게", sessionId: "s-research" },
];

/** 프로젝트 → 에이전트 자리의 메모리. 프로젝트의 MEMORY.md 만 준다 */
const memoryOf = (index: string): ReadonlyArray<PlacedMemory> => [
    { place: { kind: "project", root: "/memories/project", space: { kind: "project", projectId: "p1" } }, index, files: [] },
    { place: { kind: "agent", root: "/memories/agent", space: { kind: "agent", instanceId: "카피" } }, files: [{ path: "memory/tone.md", name: "말투", description: "해요체로 쓴다" }] },
];

const input = (extra: Partial<BriefingInput> = {}): BriefingInput => ({
    channel: { key: "project:p1", name: "마케팅", kind: "project", purpose: "20대 캠퍼에게\n가을 캠핑을 알린다", members: ["팀장", "카피", "조사"], coordinator: "팀장" },
    agent: "카피",
    root,
    lines: research,
    memory: memoryOf("## 진행 중\n- 시장 조사(조사)"),
    tools: ["mcp__os__drive_list", "mcp__os__drive_read", "mcp__os__drive_write", "mcp__os__project_read", "mcp__os__project_search"],
    timezone: "Asia/Seoul",
    ...extra,
});

describe("첫 턴의 브리핑", () =>
{
    it("채널(목적 포함) · 메모리(프로젝트 → 에이전트) · 스레드의 지금까지 · 더 꺼내 보는 도구를 차례대로 싣고 프레임(<channel-briefing>)으로 감싼다. 목적은 채널 단락에 한 줄로 선다", () =>
    {
        const briefing = composeBriefing(input());
        const text = briefing?.text ?? "";
        const order = ["<channel-briefing>", "## 채널", "- 목적: 20대 캠퍼에게 가을 캠핑을 알린다", "## 메모리", "/memories/project/MEMORY.md", "/memories/agent/tone.md · 말투: 해요체로 쓴다", "## 스레드의 지금까지", "## 더 꺼내 보기", "</channel-briefing>"].map((mark) => text.indexOf(mark));

        expect(briefing?.mode).toBe("first");
        expect(order.every((at, index) => at >= 0 && (index === 0 || at > (order[index - 1] ?? 0)))).toBe(true);
        expect(text).toContain("프로젝트 「마케팅」의 채널이다(project:p1)");
        expect(text).toContain("코디네이터: 팀장");
        expect(text).not.toContain("캔버스");
        expect(text).toContain("- 시장 조사(조사)");
        expect(briefing?.cut).toEqual([]);
    });

    it("스레드의 지금까지는 멘션한 처음 말과 다른 세션의 답 · 사람의 메시지를 그 채널의 시간대로 적는다", () =>
    {
        const text = composeBriefing(input())?.text ?? "";

        expect(text).toContain("- 11-05 14:00 민지(처음 말): @조사 가을 캠핑 시장을 조사해 줘");
        expect(text).toContain("- 11-05 14:01 조사: 캠핑 인구는 늘고 있고 20대가 많아요.");
        expect(text).toContain("- 11-05 14:02 민지(사람): 좋아, 카피 쪽에도 넘길게");
    });

    it("더 꺼내 보는 도구는 그 세션에 붙은 것만 모델이 보는 이름으로 적고, 쓰는 도구(drive_write)는 적지 않는다", () =>
    {
        const text = composeBriefing(input())?.text ?? "";

        expect(text).toContain("- mcp__os__project_read: 프로젝트의 대화(사람이 코디네이터에게 한 말)와 스레드(세션 하나의 전체 대화)를 차례대로 읽는다");
        expect(text).toContain("- mcp__os__project_search");
        expect(text).not.toContain("mcp__os__drive_write");
        expect(text).not.toContain("summary_update");
        expect(text).not.toContain("일지");
    });

    it("스레드를 끝내는 도구(thread_done)가 붙었으면 일을 마쳤을 때만 결과 한두 줄로 끝낸다고 적는다(10c-5)", () =>
    {
        const text = composeBriefing(input({ tools: [...input().tools, "mcp__os__thread_done"] }))?.text ?? "";

        expect(text).toContain("- mcp__os__thread_done: 맡은 일을 마쳤으면 결과 한두 줄로 이 스레드를 끝낸다. 코디네이터에게 결과가 간다. 되묻거나 아직 하는 중이면 호출하지 않는다");
    });

    it("코디네이터가 연 스레드면 위임을 알리고, 목적과 그 자리의 MEMORY.md 가 없으면 없다고 적는다", () =>
    {
        const text = composeBriefing(input({ delegatedBy: "팀장", channel: { ...input().channel, purpose: " " }, memory: memoryOf("  ") }))?.text ?? "";

        expect(text).toContain("코디네이터(팀장)가 이 스레드를 열어 일을 넘겼다. 첫 메시지가 위임장이다");
        expect(text).toContain("- 목적: (아직 없다)");
        expect(text).toContain("MEMORY.md(/memories/project/MEMORY.md):\n(아직 없다)");
    });

    it("메모리는 자리를 합쳐 2천 토큰의 몫 안에서 자르고, 자른 것을 브리핑 끝과 cut 에 적는다. 목적(200자)은 자르지 않는다", () =>
    {
        const briefing = composeBriefing(input({ channel: { ...input().channel, purpose: "목".repeat(200) }, memory: memoryOf("요".repeat(1_500)) }));

        expect(briefing?.cut).toEqual(["/memories/project/MEMORY.md 의 뒷부분"]);
        expect(briefing?.text).toContain(`- 목적: ${"목".repeat(200)}`);
        expect(briefing?.text).toContain("(상한 때문에 줄인 것: /memories/project/MEMORY.md 의 뒷부분)");
    });

    it("메모리의 자리가 없으면 메모리 단락을 두지 않는다", () =>
    {
        expect(composeBriefing(input({ memory: [] }))?.text).not.toContain("## 메모리");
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
        const briefing = composeBriefing(input({ lines: many, channel: { ...input().channel, purpose: "목".repeat(200) }, memory: memoryOf("요".repeat(2_500)) }));
        const text = briefing?.text ?? "";

        expect(roughTokens(text)).toBeLessThanOrEqual(BRIEFING_TOKEN_LIMIT);
        expect(briefing?.tokens).toBe(roughTokens(text));
        expect(text).toContain("민지(처음 말)");
        expect(text).toContain("59번째 답");
        expect(text).not.toContain("- 11-05 15:00 조사: 0번째 답");
        expect(briefing?.cut.find((each) => each.startsWith("스레드의 앞선 말"))).toMatch(/^스레드의 앞선 말 \d+개$/);
        expect(text).toContain("mcp__os__project_read 로 읽는다");
    });

    it("말 하나가 길면 300 토큰에서 자르고 그 뒤를 줄였다고 적는다", () =>
    {
        const briefing = composeBriefing(input({ lines: [{ at: "2026-11-05T05:01:00.000Z", who: "조사", role: "agent", text: "가".repeat(500), sessionId: "s" }] }));

        expect(briefing?.text).toContain("…(뒷부분 줄임)");
        expect(briefing?.cut).toEqual(["긴 말 1개의 뒷부분"]);
    });
});

describe("이 채널 공간에 공유받은 파일", () =>
{
    const shared: ReadonlyArray<BriefingSharedFile> = [
        { path: "시안/D.md", space: "team:design", owner: "디자인", access: "edit", updatedAt: "2026-11-05T04:00:00.000Z" },
        { path: "가격표.md", space: "project:p2", owner: "영업 계획", access: "view", updatedAt: "2026-11-05T03:00:00.000Z" },
    ];

    it("브리핑의 파일 목록에 공유받은 파일이 주인 공간의 이름 · 번호와 권한과 함께 선다. 메모리 뒤 · 스레드의 지금까지 앞에 서고, 최근에 고친 것이 먼저다", () =>
    {
        const text = composeBriefing(input({ sharedFiles: shared }))?.text ?? "";
        const order = ["## 메모리", "## 이 채널 공간에 공유받은 파일", "- 시안/D.md · 주인 디자인(space=team:design) · 고치기", "- 가격표.md · 주인 영업 계획(space=project:p2) · 보기", "## 스레드의 지금까지"].map((mark) => text.indexOf(mark));

        expect(order.every((at, index) => at >= 0 && (index === 0 || at > (order[index - 1] ?? 0)))).toBe(true);
        expect(text).toContain("mcp__os__drive_read 의 space 에 주인 공간의 번호를 주어 읽고");
    });

    it("공유받은 파일이 없으면 그 단락을 두지 않고, 다음 턴(차이)에는 싣지 않는다", () =>
    {
        expect(composeBriefing(input())?.text).not.toContain("## 이 채널 공간에 공유받은 파일");
        expect(composeBriefing(input({ sharedFiles: shared, since: "2026-11-05T05:01:30.000Z" }))?.text).not.toContain("## 이 채널 공간에 공유받은 파일");
    });

    it("공유받은 파일이 많으면 400 토큰의 몫 안에서 최근에 고친 것부터 싣고, 나머지는 수만 적어 drive_list 로 보게 한다", () =>
    {
        const many = Array.from({ length: 40 }, (_, index): BriefingSharedFile => ({ path: `자료/${String(index).padStart(2, "0")}번째 문서.md`, space: "team:design", owner: "디자인", access: "view", updatedAt: new Date(Date.parse("2026-11-01T00:00:00.000Z") + index * 60_000).toISOString() }));
        const briefing = composeBriefing(input({ sharedFiles: many }));
        const text = briefing?.text ?? "";
        const section = text.slice(text.indexOf("## 이 채널 공간에 공유받은 파일"), text.indexOf("## 스레드의 지금까지"));

        expect(roughTokens(section)).toBeLessThanOrEqual(SHARED_FILES_SHARE + 60);
        expect(section).toContain("자료/39번째 문서.md");
        expect(section).not.toContain("자료/00번째 문서.md");
        expect(section).toMatch(/- …\(\d+개는 줄였다\. mcp__os__drive_list 에 이 채널의 번호를 주어 본다\)/);
        expect(briefing?.cut.find((each) => each.startsWith("공유받은 파일"))).toMatch(/^공유받은 파일 \d+개$/);
    });

    it("넘치면 공유받은 파일 목록을 먼저 줄인다. 스레드가 길고 목적 · 구성원 · 메모리가 몫을 다 쓰면 목록은 수만 적어 drive_list 로 보게 하고, 스레드의 최근 말은 남으며 브리핑은 4천 토큰을 넘지 않는다", () =>
    {
        const many: ReadonlyArray<ThreadLine> = Array.from({ length: 60 }, (_, index) => ({ at: new Date(Date.parse("2026-11-05T06:00:00.000Z") + index * 60_000).toISOString(), who: "조사", role: "agent", text: `${index}번째 답 ${"가".repeat(200)}`, sessionId: "s-research" }));
        const crowd = Array.from({ length: 20 }, (_, index) => `콘텐츠 기획 담당 에이전트 ${index}`);
        const briefing = composeBriefing(input({ lines: many, channel: { ...input().channel, purpose: "목".repeat(200), members: crowd }, memory: memoryOf("요".repeat(2_500)).map((placed) => ({ ...placed, index: "요".repeat(2_500) })), sharedFiles: shared }));
        const text = briefing?.text ?? "";

        expect(roughTokens(text)).toBeLessThanOrEqual(BRIEFING_TOKEN_LIMIT);
        expect(text).toContain("- 공유받은 파일이 2개 있다. mcp__os__drive_list 에 이 채널의 번호를 주어 본다.");
        expect(text).not.toContain("- 시안/D.md");
        expect(text).toContain("59번째 답");
        expect(briefing?.cut).toContain("공유받은 파일 2개");
    });
});

describe("다음 턴의 브리핑(차이)", () =>
{
    it("지난 턴을 시작한 뒤 다른 세션에 새로 온 말만 싣는다. 스레드에 둘째로 멘션된 에이전트도 그 뒤의 말을 받는다", () =>
    {
        const briefing = composeBriefing(input({ since: "2026-11-05T05:01:30.000Z" }));

        expect(briefing?.mode).toBe("delta");
        expect(briefing?.text).toContain("지난 턴 뒤 이 스레드의 다른 세션에 새로 온 말이다.");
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
    const relayed = { from: "팀장", via: "thread.send" } as const;

    it("누가 전했는지 · 답은 스레드에 남기고 코디네이터에게 돌려줄 말은 coordinator_send 로 보낸다는 것을 적는다", () =>
    {
        const text = composeBriefing(input({ relayed, tools: [...input().tools, "mcp__os__coordinator_send"] }))?.text ?? "";

        expect(text).toContain("## 전한 말\n- 보낸 이: 팀장(코디네이터, 채널 세션에서 mcp__os__thread_send)");
        expect(text).toContain("코디네이터에게 따로 전할 말은 mcp__os__coordinator_send 로 보낸다");
        expect(text).not.toContain("사슬");
        expect(text).toContain("- mcp__os__coordinator_send: 코디네이터에게 말을 전한다");
    });

    it("다음 턴에 새로 온 말이 없어도 전한 말이면 그것만 실은 브리핑을 붙인다", () =>
    {
        const briefing = composeBriefing(input({ since: "2026-11-05T06:00:00.000Z", relayed }));

        expect(briefing?.mode).toBe("delta");
        expect(briefing?.text).toContain("## 전한 말");
        expect(briefing?.text).not.toContain("지난 턴 뒤 이 스레드의 다른 세션에 새로 온 말이다.");
    });

    it("스레드에 선 전한 말은 코디네이터가 전한 말로 적는다", () =>
    {
        const text = composeBriefing(input({ lines: [{ at: "2026-11-05T05:03:00.000Z", who: "팀장", role: "relay", text: "근거 자료를 붙여 줘", sessionId: "s-research" }] }))?.text ?? "";

        expect(text).toContain("- 11-05 14:03 팀장(코디네이터가 전한 말): 근거 자료를 붙여 줘");
    });
});

describe("보드와 작업 스레드(2026-11-23)", () =>
{
    it("작업 스레드의 첫 턴에는 그 작업과 보고하는 길을 싣는다 — 보고는 한 방향이라 답을 기다리지 않고, 다른 에이전트를 멘션해도 실행되지 않는다", () =>
    {
        const text = composeBriefing(input({
            task: { id: "t-1", title: "카피 쓰기", status: "in_progress", parent: "가을 캠페인", reportsTo: "하모니" },
            relayed: { from: "팀장", via: "task.claim" },
        }))?.text ?? "";

        expect(text).toContain("## 작업\n- 이 스레드는 작업 「카피 쓰기」(task=t-1, 진행 중)의 작업 스레드이고 너가 담당자다. 부모 작업은 「가을 캠페인」이다.");
        expect(text).toContain("끝나면 mcp__os__thread_done 으로 결과를 남긴다. 이 작업의 완료로 센다");
        expect(text).toContain("보고는 하모니에게 한 방향으로 간다");
        expect(text).toContain("다른 에이전트를 멘션해도 그 에이전트는 실행되지 않는다");
        expect(text).not.toContain("## 전한 말");
    });

    it("작업 스레드가 아니어도 보드 도구가 있으면 보드를 쓰는 길을 적는다", () =>
    {
        const text = composeBriefing(input({ tools: [...input().tools, "mcp__os__task_list", "mcp__os__task_claim"] }))?.text ?? "";

        expect(text).toContain("## 보드\n- 이 프로젝트의 할 일은 보드에 있다(mcp__os__task_list).");
        expect(text).not.toContain("## 작업\n");
    });
});
