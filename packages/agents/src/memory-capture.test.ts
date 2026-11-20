import { describe, expect, it } from "vitest";

import {
    afterFailure,
    CAPTURE_MAX_ATTEMPTS,
    captureText,
    compilerReads,
    compilerWrites,
    compileTargets,
    fileOriginRef,
    turnOriginRef,
    type MemoryCapture,
} from "./memory-capture";
import type { SpaceScope } from "./drive";
import type { Actor, Roster, Team } from "./team";
import type { Audience } from "./visibility";

/**
 * 메모리의 날것(capture)과 정리기가 쓸 수 있는 자리(2026-11-06). 정리기는 프로젝트 대화와 프로젝트 공간에 올린 파일의 날것을 그 프로젝트의 메모리에만
 * 정리한다(2026-11-18, 사람의 결정). 에이전트 · 팀 · DM 공간에는 쓰지 않는다. 이 판정이 정리기의 자리 규칙의 정본이다.
 *
 * 명부: 카피는 마케팅(공개) · 비밀(비공개) 팀의 팀원이다. 캠페인 프로젝트(공개)에 마케팅이 참여하고, 기밀 프로젝트(비공개)에는 비밀 팀이 참여한다.
 */
const at = "2026-11-06T00:00:00.000Z";

const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

const team = (id: string, name: string, members: ReadonlyArray<Actor>, extra: Partial<Team> = {}): Team => ({
    id,
    tenantId: "t",
    name,
    slug: name,
    createdAt: at,
    members: members.map((member) => ({ ...member, joinedAt: at })),
    ...extra,
});

const roster: Roster = {
    members: [{ userId: "민지", role: "member" }, { userId: "서연", role: "member" }, { userId: "주인", role: "owner" }],
    instanceIds: ["카피", "팀장"],
    teams: [
        team("marketing", "마케팅", [user("민지"), agent("카피"), agent("팀장")], { leadInstanceId: "팀장" }),
        team("secret", "비밀", [user("민지"), agent("카피")], { visibility: "private", leadInstanceId: "카피" }),
    ],
    projects: [
        { id: "campaign", createdBy: "u-maker", teamIds: ["marketing"], originTeamId: "marketing", coordinator: { type: "instance", instanceId: "팀장" }, invitees: [] },
        { id: "hush", createdBy: "u-maker", teamIds: ["secret"], originTeamId: "secret", coordinator: { type: "instance", instanceId: "카피" }, invitees: [], visibility: "private" },
    ],
};

const capture = (audience: Audience, extra: Partial<MemoryCapture> = {}): Pick<MemoryCapture, "audience" | "instanceId" | "source"> => ({
    audience,
    instanceId: "카피",
    source: { type: "turn", sessionId: "s", turn: 0 },
    ...extra,
});

const roots = (audience: Audience, extra: Partial<MemoryCapture> = {}): ReadonlyArray<string> => compileTargets(capture(audience, extra), roster).map((place) => place.root);

describe("메모리의 날것", () =>
{
    it("같은 차례 · 같은 파일의 버전은 같은 키라 두 번 쌓이지 않는다", () =>
    {
        expect(turnOriginRef("s1", 2)).toBe("turn:s1:2");
        expect(fileOriginRef("f1", 3)).toBe("file:f1:3");
    });

    it("턴의 말과 답을 사람 · 에이전트로 적고, 빈 말은 버리며, 상한을 넘으면 앞과 끝을 남긴다", () =>
    {
        expect(captureText([{ who: "user", text: " 보고서는 해요체로 " }, { who: "agent", text: "" }, { who: "agent", text: "알겠어요" }])).toBe("사람: 보고서는 해요체로\n\n에이전트: 알겠어요");
        expect(captureText([{ who: "agent", text: "  " }])).toBeUndefined();

        const long = captureText([{ who: "user", text: `처음${"가".repeat(30_000)}끝` }], 1_000) ?? "";

        expect(long.length).toBeLessThanOrEqual(1_000);
        expect(long.startsWith("사람: 처음")).toBe(true);
        expect(long.endsWith("끝")).toBe(true);
        expect(long).toContain("가운데를 줄였다");
    });

    it(`실패하면 ${CAPTURE_MAX_ATTEMPTS}번까지는 다시 기다리고, 그다음은 실패로 둔다`, () =>
    {
        expect(afterFailure(1)).toBe("pending");
        expect(afterFailure(CAPTURE_MAX_ATTEMPTS - 1)).toBe("pending");
        expect(afterFailure(CAPTURE_MAX_ATTEMPTS)).toBe("failed");
    });
});

describe("정리기가 쓰는 자리는 프로젝트 메모리뿐이다", () =>
{
    const project = (projectId: string): Audience => ({ kind: "channel", channel: { kind: "project", projectId } });

    it("프로젝트 대화의 날것은 그 프로젝트 메모리에만 정리한다", () =>
    {
        expect(compileTargets(capture(project("campaign")), roster).map((place) => place.space)).toEqual([{ kind: "project", projectId: "campaign" }]);
        expect(roots(project("campaign"))).toEqual(["/memories/project"]);
        expect(roots(project("hush"))).toEqual(["/memories/project"]);
    });

    it("팀 채널 · 조직 · 사람의 날것은 정리할 자리가 없다", () =>
    {
        expect(roots({ kind: "channel", channel: { kind: "team", teamId: "marketing" } })).toEqual([]);
        expect(roots({ kind: "channel", channel: { kind: "team", teamId: "secret" } })).toEqual([]);
        expect(roots({ kind: "org" })).toEqual([]);
        expect(roots({ kind: "person", userId: "민지" })).toEqual([]);
    });

    it("조직에서 빠진 고용한 에이전트와 그 프로젝트에 참여하지 않은 고용한 에이전트의 날것은 쓸 자리가 없다", () =>
    {
        expect(roots(project("campaign"), { instanceId: "삭제한배포" })).toEqual([]);
        expect(roots(project("hush"), { instanceId: "팀장" })).toEqual([]);
    });

    it("프로젝트 공간에 올린 파일만 정리하고 팀 공간의 파일은 정리하지 않는다", () =>
    {
        const noInstance = (space: SpaceScope, audience: Audience): ReadonlyArray<string> =>
            compileTargets({ audience, source: { type: "file", space, path: "a.md", fileId: "f", version: 1 } }, roster).map((place) => place.root);

        expect(noInstance({ kind: "project", projectId: "campaign" }, project("campaign"))).toEqual(["/memories/project"]);
        expect(noInstance({ kind: "team", teamId: "marketing" }, { kind: "channel", channel: { kind: "team", teamId: "marketing" } })).toEqual([]);
        expect(noInstance({ kind: "org" }, { kind: "org" })).toEqual([]);
    });
});

describe("정리기의 드라이브 판정", () =>
{
    const campaign: Audience = { kind: "channel", channel: { kind: "project", projectId: "campaign" } };
    const hush: Audience = { kind: "channel", channel: { kind: "project", projectId: "hush" } };

    it("메모리 폴더 밖은 읽지도 쓰지도 않는다", () =>
    {
        expect(compilerReads(roster, { instanceId: "카피", audience: campaign }, { kind: "project", projectId: "campaign" }, "briefs/a.md")).toBe(false);
        expect(compilerWrites(roster, { instanceId: "카피", audience: campaign }, { kind: "project", projectId: "campaign" }, "briefs/a.md")).toBe(false);
    });

    it("에이전트 · 팀 · DM 공간은 누구의 날것으로도 읽지도 쓰지도 않는다", () =>
    {
        const spaces: ReadonlyArray<SpaceScope> = [{ kind: "agent", instanceId: "카피" }, { kind: "team", teamId: "marketing" }, { kind: "dm", instanceId: "카피", userId: "민지" }];
        const audiences: ReadonlyArray<Audience> = [campaign, { kind: "channel", channel: { kind: "team", teamId: "marketing" } }, { kind: "person", userId: "민지" }, { kind: "org" }];

        for (const space of spaces)
        {
            for (const audience of audiences)
            {
                expect(compilerReads(roster, { instanceId: "카피", audience }, space, "memory/tone.md")).toBe(false);
                expect(compilerWrites(roster, { instanceId: "카피", audience }, space, "memory/tone.md")).toBe(false);
            }
        }
    });

    it("프로젝트의 MEMORY.md 와 PROFILE.md 는 읽기만 한다", () =>
    {
        const compiler = { instanceId: "카피", audience: campaign };
        const space = { kind: "project", projectId: "campaign" } as const;

        expect(compilerReads(roster, compiler, space, "memory/MEMORY.md")).toBe(true);
        expect(compilerWrites(roster, compiler, space, "memory/MEMORY.md")).toBe(false);
        expect(compilerWrites(roster, compiler, space, "memory/PROFILE.md")).toBe(false);
        expect(compilerWrites(roster, compiler, space, "memory/a.md")).toBe(true);
    });

    it("고용한 에이전트의 정리기는 그 고용한 에이전트가 참여한 프로젝트의 공간만 쓰고, 다른 프로젝트의 날것으로는 쓰지 않는다", () =>
    {
        expect(compilerWrites(roster, { instanceId: "팀장", audience: hush }, { kind: "project", projectId: "hush" }, "memory/a.md")).toBe(false);
        expect(compilerWrites(roster, { instanceId: "카피", audience: hush }, { kind: "project", projectId: "hush" }, "memory/a.md")).toBe(true);
        expect(compilerWrites(roster, { instanceId: "카피", audience: hush }, { kind: "project", projectId: "campaign" }, "memory/a.md")).toBe(false);
    });
});
