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
 * 명부: 배포 카피는 마케팅 팀 · 디자인 팀의 팀원이고 법무 팀에는 들지 않았다. 캠페인 프로젝트에는 세 팀이 참여하고 코디네이터는 마케팅팀장이다.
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
    it("프로젝트 채널의 대화는 프로젝트 → 그 프로젝트에 참여한 팀 가운데 이 에이전트가 속한 팀 → 에이전트 턴이다", () =>
    {
        const places = memoryPlaces(inCampaign, roster, "카피");

        expect(roots(places)).toEqual(["/memories/project", "/memories/team/마케팅", "/memories/team/디자인", "/memories/agent"]);
        expect(places.map((place) => place.space)).toEqual([
            { kind: "project", projectId: "campaign" },
            { kind: "team", teamId: "marketing" },
            { kind: "team", teamId: "design" },
            { kind: "agent", instanceId: "카피" },
        ]);
    });

    it("공개 프로젝트에 참여한 비공개 팀은 그 프로젝트의 대화에 자리를 싣지 않아, 팀의 이름이 브리핑에 새지 않는다", () =>
    {
        const hidden: Roster = { ...roster, teams: roster.teams.map((each) => (each.id === "design" ? { ...each, visibility: "private" as const } : each)) };

        expect(roots(memoryPlaces(inCampaign, hidden, "카피"))).toEqual(["/memories/project", "/memories/team/마케팅", "/memories/agent"]);
    });

    it("팀 채널의 대화는 팀 → 에이전트, DM 은 에이전트 → 그 DM, 채널에 서지 않은 대화는 에이전트뿐이다", () =>
    {
        expect(roots(memoryPlaces(inMarketing, roster, "카피"))).toEqual(["/memories/team/마케팅", "/memories/agent"]);
        expect(memoryPlaces(dmMinji, roster, "카피").map((place) => place.space)).toEqual([{ kind: "agent", instanceId: "카피" }, { kind: "dm", instanceId: "카피", userId: "민지" }]);
        expect(roots(memoryPlaces(dmMinji, roster, "카피"))).toEqual(["/memories/agent", "/memories/dm"]);
        expect(roots(memoryPlaces(nobody, roster, "카피"))).toEqual(["/memories/agent"]);
    });

    it("팀 자리는 이름이 아니라 슬러그로 호출한다. 이름이 같은 두 팀도 경로가 겹치지 않는다", () =>
    {
        const twins: Roster = {
            ...roster,
            teams: [
                { ...team("seoul", "마케팅", [agent("카피")]), slug: "마케팅-3f9a1c" },
                { ...team("busan", "마케팅", [agent("카피")]), slug: "마케팅-7d0e44", name: "마케팅" },
            ],
            projects: [{ id: "both", createdBy: "u-maker", teamIds: ["seoul", "busan"], originTeamId: "seoul", coordinator: { type: "instance", instanceId: "카피" }, invitees: [] }],
        };
        const places = memoryPlaces({ kind: "channel", channel: { kind: "project", projectId: "both" } }, twins, "카피");

        expect(roots(places)).toEqual(["/memories/project", "/memories/team/마케팅-3f9a1c", "/memories/team/마케팅-7d0e44", "/memories/agent"]);
        expect(resolveMemoryPath(places, "/memories/team/마케팅-7d0e44/tone.md")).toMatchObject({ kind: "file", place: { space: { kind: "team", teamId: "busan" } } });
    });

    it("메모리 도구의 경로를 그 자리의 공간과 `memory/` 아래 경로로 옮긴다. 이 세션에 없는 자리와 밖으로 나가는 경로는 받지 않는다", () =>
    {
        const places = memoryPlaces(inCampaign, roster, "카피");

        expect(resolveMemoryPath(places, "/memories/team/마케팅/tone.md")).toMatchObject({ kind: "file", path: "memory/tone.md", place: { space: { kind: "team", teamId: "marketing" } } });
        expect(resolveMemoryPath(places, "/memories/project")).toMatchObject({ kind: "folder", path: "memory", place: { space: { kind: "project", projectId: "campaign" } } });
        expect(resolveMemoryPath(places, "/memories/agent/MEMORY.md")).toMatchObject({ kind: "file", path: "memory/MEMORY.md" });
        expect(resolveMemoryPath(places, "/memories")).toEqual({ kind: "root" });
        expect(resolveMemoryPath(places, "/memories/team/법무/a.md")).toEqual({ kind: "missing" });
        expect(resolveMemoryPath(places, "/memories/dm/a.md")).toEqual({ kind: "missing" });
        expect(resolveMemoryPath(places, "/memories/agent/../x.md")).toEqual({ kind: "invalid" });
        expect(resolveMemoryPath(places, "/etc/passwd")).toEqual({ kind: "invalid" });
        expect(toolPathOf(places[1] ?? places[0] as MemoryPlace, "memory/tone.md")).toBe("/memories/team/마케팅/tone.md");
    });

    it("팀 · 프로젝트의 MEMORY.md 는 그 채널의 코디네이터만 고치고, 에이전트 · DM 의 것은 그 에이전트가 고친다", () =>
    {
        const [project, marketing, , self] = memoryPlaces(inCampaign, roster, "카피");
        const lead = memoryPlaces(inCampaign, roster, "마케팅팀장");

        expect(project === undefined ? undefined : indexWriter(project, roster, "카피")).toBe(false);
        expect(marketing === undefined ? undefined : indexWriter(marketing, roster, "카피")).toBe(false);
        expect(self === undefined ? undefined : indexWriter(self, roster, "카피")).toBe(true);
        expect(lead.map((place) => indexWriter(place, roster, "마케팅팀장"))).toEqual([true, true, true]);
        expect(memoryPlaces(dmMinji, roster, "카피").map((place) => indexWriter(place, roster, "카피"))).toEqual([true, true]);
    });
});

describe("세션에 넣는 메모리의 글", () =>
{
    const places = memoryPlaces(inCampaign, roster, "카피");
    const [project, marketing, design, self] = places;

    it("자리마다 MEMORY.md 본문과 다른 메모리 파일의 목록(경로 · name · description)을 차례대로 싣는다", () =>
    {
        const composed = composeMemory([
            { place: project as MemoryPlace, index: "- 마감은 11월 20일이다", files: [{ path: "memory/decisions.md", name: "결정", description: "정한 것과 이유" }] },
            { place: marketing as MemoryPlace, files: [] },
            { place: self as MemoryPlace, index: "- 표는 마크다운으로 만든다", files: [{ path: "memory/style.md" }] },
        ], 2_000);

        expect(composed.text).toContain("/memories/project/MEMORY.md");
        expect(composed.text).toContain("- 마감은 11월 20일이다");
        expect(composed.text).toContain("- /memories/project/decisions.md · 결정: 정한 것과 이유");
        expect(composed.text).toContain("- /memories/agent/style.md");
        expect(composed.text.indexOf("마감")).toBeLessThan(composed.text.indexOf("마크다운"));
        expect(composed.text).toContain("(아직 없다)");
        expect(composed.cut).toEqual([]);
    });

    it("자리를 합쳐 몫을 넘지 않는다. 남은 자리에 몫을 고루 나누고, 줄인 것은 자리마다 적는다", () =>
    {
        const big = "가나다라마바사 ".repeat(400);
        const composed = composeMemory([
            { place: project as MemoryPlace, index: big, files: [] },
            { place: design as MemoryPlace, index: big, files: Array.from({ length: 80 }, (_, index) => ({ path: `memory/n${index}.md`, name: `메모 ${index}`, description: "긴 설명 ".repeat(10) })) },
            { place: self as MemoryPlace, index: "- 짧다", files: [] },
        ], 1_500);

        expect(roughTokens(composed.text)).toBeLessThanOrEqual(1_500);
        expect(composed.text).toContain("- 짧다");
        expect(composed.cut.some((each) => each.includes("/memories/project/MEMORY.md"))).toBe(true);
        expect(composed.cut.some((each) => each.includes("/memories/team/디자인"))).toBe(true);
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
        expect(guide).toContain("/memories/team/마케팅/: 그 팀의 일하는 방식");
        expect(guide).toContain("/memories/agent/: 어느 자리에서나 쓸 너의 일솜씨");
        expect(guide).toContain("frontmatter");
        expect(memoryGuide(memoryPlaces(dmMinji, roster, "카피"))).toContain("/memories/dm/: 이 DM 의 사람에 대한 것");
    });
});
