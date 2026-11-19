import { describe, expect, it } from "vitest";

import { roughTokens } from "./channel-memory";
import {
    clipIndex,
    composeMemory,
    frontmatterOf,
    indexWriter,
    isMemoryFile,
    MEMORY_INDEX,
    MEMORY_INDEX_BYTES,
    MEMORY_INDEX_LINES,
    memoryFileIssue,
    memoryGuide,
    memoryPlaces,
    resolveMemoryPath,
    toolPathOf,
    type MemoryPlace,
} from "./memory-folder";
import type { Actor, Roster, Team } from "./team";
import type { Audience } from "./visibility";

/**
 * 메모리는 드라이브 공간의 `memory/` 폴더다(2026-11-06, 사람의 결정). `memory/MEMORY.md` 는 핵심 메모리 그 자체이고 세션마다 늘 들어가며,
 * 다른 `memory/*.md` 는 frontmatter 의 `name` · `description` 만 목록으로 들어가고 본문은 에이전트가 필요할 때 연다.
 *
 * 명부: 배포된 에이전트 카피는 마케팅 팀 · 디자인 팀의 팀원이고 법무 팀에는 들지 않았다. 캠페인 프로젝트에는 세 팀이 참여하고 코디네이터는 마케팅팀장이다.
 * 세션의 메모리 자리는 프로젝트와 에이전트 둘이라(2026-11-17) 팀에 속했는지는 자리를 바꾸지 않는다.
 */
const at = "2026-11-06T00:00:00.000Z";

const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

const team = (id: string, name: string, members: ReadonlyArray<Actor>, leadInstanceId?: string): Team => ({
    id,
    tenantId: "t",
    name,
    slug: name,
    createdAt: at,
    members: members.map((member) => ({ ...member, joinedAt: at })),
    ...(leadInstanceId === undefined ? {} : { leadInstanceId }),
});

const roster: Roster = {
    members: [{ userId: "민지", role: "member" }],
    instanceIds: ["카피", "마케팅팀장", "법무봇"],
    teams: [
        team("marketing", "마케팅", [user("민지"), agent("카피"), agent("마케팅팀장")], "마케팅팀장"),
        team("design", "디자인", [agent("카피")]),
        team("legal", "법무", [agent("법무봇")], "법무봇"),
    ],
    projects: [{ id: "campaign", createdBy: "u-maker", teamIds: ["marketing", "design", "legal"], originTeamId: "marketing", coordinator: { type: "instance", instanceId: "마케팅팀장" }, invitees: [] }],
};

/** 하모니가 프로젝트의 코디네이터인 명부. 하모니는 운영의 에이전트라 명부의 `managedInstanceIds` 에 서고 에이전트 공간이 없다(2026-11-19) */
const withHarmony: Roster = {
    ...roster,
    instanceIds: [...roster.instanceIds, "하모니"],
    managedInstanceIds: ["하모니"],
    projects: roster.projects.map((project) => ({ ...project, coordinator: { type: "instance", instanceId: "하모니" } as const })),
};

const inCampaign: Audience = { kind: "channel", channel: { kind: "project", projectId: "campaign" } };
const inMarketing: Audience = { kind: "channel", channel: { kind: "team", teamId: "marketing" } };
const dmMinji: Audience = { kind: "person", userId: "민지" };
const nobody: Audience = { kind: "org" };

const roots = (places: ReadonlyArray<MemoryPlace>): ReadonlyArray<string> => places.map((place) => place.root);

describe("메모리 파일의 자리와 모양", () =>
{
    it("핵심 메모리는 `memory/MEMORY.md` 이고, 그 밖의 `memory/` 아래 .md 파일이 목록에 서는 메모리 파일이다", () =>
    {
        expect(MEMORY_INDEX).toBe("memory/MEMORY.md");
        expect(isMemoryFile("memory/tone.md")).toBe(true);
        expect(isMemoryFile("memory/people/minji.md")).toBe(true);
        expect(isMemoryFile("memory/MEMORY.md")).toBe(false);
        expect(isMemoryFile("memory/notes.txt")).toBe(false);
        expect(isMemoryFile("drafts/memory/tone.md")).toBe(false);
    });

    it("frontmatter 의 name · description 을 읽는다. 따옴표를 걷고, frontmatter 가 없으면 아무것도 읽지 않는다", () =>
    {
        expect(frontmatterOf("---\nname: 말투\ndescription: \"보고서는 해요체\"\n---\n본문")).toEqual({ name: "말투", description: "보고서는 해요체" });
        expect(frontmatterOf("---\r\nname: 'tone'\r\ntype: feedback\r\n---\r\n")).toEqual({ name: "tone", type: "feedback" });
        expect(frontmatterOf("본문만 있다")).toBeUndefined();
        expect(frontmatterOf("---\nname: 닫지 않음\n")).toBeUndefined();
    });

    it("MEMORY.md 는 클로드 코드의 자동 메모리처럼 앞의 200줄 · 25,000바이트까지만 싣는다", () =>
    {
        const long = Array.from({ length: 250 }, (_, index) => `- ${index}`).join("\n");

        expect(MEMORY_INDEX_LINES).toBe(200);
        expect(MEMORY_INDEX_BYTES).toBe(25_000);
        expect(clipIndex(long).text.split("\n")).toHaveLength(200);
        expect(clipIndex(long).clipped).toBe(true);
        expect(new TextEncoder().encode(clipIndex("가".repeat(20_000)).text).length).toBeLessThanOrEqual(25_000);
        expect(clipIndex("짧다")).toEqual({ text: "짧다", clipped: false });
    });

    it("다른 메모리 파일은 frontmatter 의 name 과 description 이 있어야 쓴다. MEMORY.md 는 묻지 않는다", () =>
    {
        expect(memoryFileIssue("memory/tone.md", "---\nname: 말투\ndescription: 해요체\n---\n본문")).toBeUndefined();
        expect(memoryFileIssue("memory/tone.md", "---\nname: 말투\n---\n본문")).toBe("frontmatter");
        expect(memoryFileIssue("memory/tone.md", "본문")).toBe("frontmatter");
        expect(memoryFileIssue("memory/MEMORY.md", "- 말투는 해요체")).toBeUndefined();
        expect(memoryFileIssue("memory/tone.md", "가".repeat(40_000))).toBe("too_large");
    });
});

describe("세션에 넣는 메모리의 자리", () =>
{
    it("메모리의 자리는 /memories/project 와 /memories/agent 둘이고, team · dm 경로는 거절한다", () =>
    {
        const places = memoryPlaces(inCampaign, "카피", roster);

        expect(roots(places)).toEqual(["/memories/project", "/memories/agent"]);
        expect(places.map((place) => place.space)).toEqual([{ kind: "project", projectId: "campaign" }, { kind: "agent", instanceId: "카피" }]);
        expect(roots(memoryPlaces(inMarketing, "카피", roster))).toEqual(["/memories/agent"]);
        expect(roots(memoryPlaces(dmMinji, "카피", roster))).toEqual(["/memories/agent"]);
        expect(roots(memoryPlaces(nobody, "카피", roster))).toEqual(["/memories/agent"]);
        expect(resolveMemoryPath(places, "/memories/team/마케팅/tone.md")).toEqual({ kind: "missing" });
        expect(resolveMemoryPath(places, "/memories/team")).toEqual({ kind: "missing" });
        expect(resolveMemoryPath(places, "/memories/dm")).toEqual({ kind: "missing" });
        expect(resolveMemoryPath(places, "/memories/dm/MEMORY.md")).toEqual({ kind: "missing" });
    });

    it("메모리 도구의 경로를 그 자리의 공간과 `memory/` 아래 경로로 옮긴다. 이 세션에 없는 자리와 밖으로 나가는 경로는 받지 않는다", () =>
    {
        const places = memoryPlaces(inCampaign, "카피", roster);

        expect(resolveMemoryPath(places, "/memories/project/tone.md")).toMatchObject({ kind: "file", path: "memory/tone.md", place: { space: { kind: "project", projectId: "campaign" } } });
        expect(resolveMemoryPath(places, "/memories/project")).toMatchObject({ kind: "folder", path: "memory", place: { space: { kind: "project", projectId: "campaign" } } });
        expect(resolveMemoryPath(places, "/memories/agent/MEMORY.md")).toMatchObject({ kind: "file", path: "memory/MEMORY.md" });
        expect(resolveMemoryPath(places, "/memories")).toEqual({ kind: "root" });
        expect(resolveMemoryPath(memoryPlaces(nobody, "카피", roster), "/memories/project/a.md")).toEqual({ kind: "missing" });
        expect(resolveMemoryPath(places, "/memories/agent/../x.md")).toEqual({ kind: "invalid" });
        expect(resolveMemoryPath(places, "/etc/passwd")).toEqual({ kind: "invalid" });
        expect(toolPathOf(places[0] as MemoryPlace, "memory/tone.md")).toBe("/memories/project/tone.md");
    });

    it("하모니에게는 에이전트 공간이 없어 프로젝트 자리만 받는다. 프로젝트 밖의 대화에는 자리가 없고 /memories/agent 는 이 세션에 없는 자리다(2026-11-19)", () =>
    {
        const places = memoryPlaces(inCampaign, "하모니", withHarmony);

        expect(roots(places)).toEqual(["/memories/project"]);
        expect(memoryPlaces(inMarketing, "하모니", withHarmony)).toEqual([]);
        expect(memoryPlaces(nobody, "하모니", withHarmony)).toEqual([]);
        expect(resolveMemoryPath(places, "/memories/agent/MEMORY.md")).toEqual({ kind: "missing" });
        expect(roots(memoryPlaces(inCampaign, "카피", withHarmony))).toEqual(["/memories/project", "/memories/agent"]);
    });

    it("프로젝트의 MEMORY.md 는 그 프로젝트의 코디네이터만 고치고, 에이전트의 것은 그 에이전트가 고친다", () =>
    {
        const [project, self] = memoryPlaces(inCampaign, "카피", roster);

        expect(project === undefined ? undefined : indexWriter(project, roster, "카피")).toBe(false);
        expect(self === undefined ? undefined : indexWriter(self, roster, "카피")).toBe(true);
        expect(memoryPlaces(inCampaign, "마케팅팀장", roster).map((place) => indexWriter(place, roster, "마케팅팀장"))).toEqual([true, true]);
    });
});

describe("세션에 넣는 메모리의 글", () =>
{
    const places = memoryPlaces(inCampaign, "카피", roster);
    const [project, self] = places;

    it("자리마다 MEMORY.md 본문과 다른 메모리 파일의 목록(경로 · name · description)을 차례대로 싣는다", () =>
    {
        const composed = composeMemory([
            { place: project as MemoryPlace, index: "- 마감은 11월 20일이다", files: [{ path: "memory/decisions.md", name: "결정", description: "정한 것과 이유" }] },
            { place: self as MemoryPlace, files: [] },
        ], 2_000);

        expect(composed.text).toContain("/memories/project/MEMORY.md");
        expect(composed.text).toContain("- 마감은 11월 20일이다");
        expect(composed.text).toContain("- /memories/project/decisions.md · 결정: 정한 것과 이유");
        expect(composed.text.indexOf("마감")).toBeLessThan(composed.text.indexOf("/memories/agent/MEMORY.md"));
        expect(composed.text).toContain("(아직 없다)");
        expect(composed.cut).toEqual([]);
    });

    it("자리를 합쳐 몫을 넘지 않는다. 남은 자리에 몫을 고루 나누고, 줄인 것은 자리마다 적는다", () =>
    {
        const big = "가나다라마바사 ".repeat(400);
        const composed = composeMemory([
            { place: project as MemoryPlace, index: big, files: Array.from({ length: 80 }, (_, index) => ({ path: `memory/n${index}.md`, name: `메모 ${index}`, description: "긴 설명 ".repeat(10) })) },
            { place: self as MemoryPlace, index: "- 짧다", files: [] },
        ], 1_000);

        expect(roughTokens(composed.text)).toBeLessThanOrEqual(1_000);
        expect(composed.text).toContain("- 짧다");
        expect(composed.cut.some((each) => each.includes("/memories/project/MEMORY.md"))).toBe(true);
        expect(composed.cut.some((each) => each.includes("/memories/project 의 메모리 파일"))).toBe(true);
    });

    it("자리가 없으면 아무것도 싣지 않는다", () =>
    {
        expect(composeMemory([], 2_000)).toEqual({ text: "", cut: [], tokens: 0 });
        expect(memoryGuide([])).toBe("");
    });

    it("시스템 프롬프트의 안내는 자동 메모리 안내를 대신해 자리마다 무엇을 적는지와 MEMORY.md · frontmatter 의 규칙을 적는다", () =>
    {
        const guide = memoryGuide(places);

        expect(guide).toContain("/memories/project/: 이 프로젝트의 사실과 결정");
        expect(guide).toContain("/memories/agent/: 어느 자리에서나 쓸 너의 일솜씨");
        expect(guide).toContain("frontmatter");
        expect(guide).toContain("mcp__os__memory_list");
        expect(guide).toContain("「바뀐 메모리」");
        expect(guide).not.toContain("/memories/team");
        expect(guide).not.toContain("/memories/dm");
    });

    it("하모니의 시스템 프롬프트 안내는 프로젝트 메모리만 적고 에이전트 메모리를 적지 않는다(2026-11-19)", () =>
    {
        const guide = memoryGuide(memoryPlaces(inCampaign, "하모니", withHarmony), { keepsIndex: true });

        expect(guide).toContain("/memories/project/: 이 프로젝트의 사실과 결정");
        expect(guide).toContain("/memories/project/MEMORY.md 를 mcp__os__memory_str_replace");
        expect(guide).not.toContain("/memories/agent");
    });

    it("프로젝트의 상태가 바뀌면 MEMORY.md 를 고치라는 한 줄은 그 MEMORY.md 를 고치는 코디네이터의 시스템 프롬프트에만 싣는다", () =>
    {
        const line = "- 프로젝트의 상태(목표 · 진행 중인 일 · 결정 · 열린 질문)가 바뀌었으면 /memories/project/MEMORY.md 를 mcp__os__memory_str_replace 나 mcp__os__memory_create 로 고친다.";

        expect(memoryGuide(places, { keepsIndex: true })).toContain(line);
        expect(memoryGuide(places)).not.toContain(line);
    });
});
