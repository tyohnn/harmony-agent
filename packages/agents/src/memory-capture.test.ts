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
import type { Actor, Roster, Team } from "./team";
import type { Audience } from "./visibility";

/**
 * 메모리의 날것(capture)과 정리기가 쓸 수 있는 자리(2026-11-06). 정리기는 날것의 청중이 덮는 자리에만 쓴다. 비공개 채널 · DM 의 날것은 조직 공개인
 * 에이전트 공간에 오르지 않는다. 이 판정이 정리기의 청중 규칙의 정본이다.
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
        { id: "campaign", teamIds: ["marketing"], originTeamId: "marketing", coordinator: { type: "instance", instanceId: "팀장" }, invitees: [] },
        { id: "hush", teamIds: ["secret"], originTeamId: "secret", coordinator: { type: "instance", instanceId: "카피" }, invitees: [], visibility: "private" },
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
    it("같은 차례 · 같은 파일의 판은 같은 열쇠라 두 번 쌓이지 않는다", () =>
    {
        expect(turnOriginRef("s1", 2)).toBe("turn:s1:2");
        expect(fileOriginRef("f1", 3)).toBe("file:f1:3");
    });

    it("차례의 말과 답을 사람 · 에이전트로 적고, 빈 말은 버리며, 상한을 넘으면 앞과 끝을 남긴다", () =>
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

describe("정리기가 쓰는 자리는 날것의 청중이 덮는 자리다", () =>
{
    it("공개 프로젝트 채널의 날것은 프로젝트 → 참여한 팀 → 에이전트 자리에 쓴다", () =>
    {
        expect(roots({ kind: "channel", channel: { kind: "project", projectId: "campaign" } })).toEqual(["/memories/project", "/memories/team/마케팅", "/memories/agent"]);
    });

    it("비공개 팀 채널의 날것은 그 팀 자리에만 쓰고 에이전트 공간(조직 공개)에 올리지 않는다", () =>
    {
        expect(roots({ kind: "channel", channel: { kind: "team", teamId: "secret" } })).toEqual(["/memories/team/비밀"]);
    });

    it("비공개 프로젝트의 날것은 그 프로젝트 자리에만 쓴다. 참여한 팀의 자리도 넓을 수 있어 쓰지 않는다", () =>
    {
        expect(roots({ kind: "channel", channel: { kind: "project", projectId: "hush" } })).toEqual(["/memories/project"]);
    });

    it("DM 의 날것은 그 DM 공간에만 쓴다", () =>
    {
        const places = compileTargets(capture({ kind: "person", userId: "민지" }), roster);

        expect(places.map((place) => place.space)).toEqual([{ kind: "dm", instanceId: "카피", userId: "민지" }]);
    });

    it("사람 없이 돈 실행의 날것은 에이전트 공간에 쓴다", () =>
    {
        expect(roots({ kind: "org" })).toEqual(["/memories/agent"]);
    });

    it("조직에서 빠진 배포 · 사람의 날것은 쓸 자리가 없다", () =>
    {
        expect(roots({ kind: "org" }, { instanceId: "지운배포" })).toEqual([]);
        expect(roots({ kind: "person", userId: "떠난사람" })).toEqual([]);
    });

    it("파일의 날것은 그 파일이 있는 팀 · 프로젝트 공간에만 쓴다. 공용 공간에는 메모리가 없다", () =>
    {
        const noInstance = (space: { readonly kind: "team"; readonly teamId: string } | { readonly kind: "org" }, audience: Audience): ReadonlyArray<string> =>
            compileTargets({ audience, source: { type: "file", space, path: "a.md", fileId: "f", version: 1 } }, roster).map((place) => place.root);

        expect(noInstance({ kind: "team", teamId: "secret" }, { kind: "channel", channel: { kind: "team", teamId: "secret" } })).toEqual(["/memories/team/비밀"]);
        expect(noInstance({ kind: "org" }, { kind: "org" })).toEqual([]);
    });
});

describe("정리기의 드라이브 판정", () =>
{
    const publicTeam: Audience = { kind: "channel", channel: { kind: "team", teamId: "marketing" } };
    const privateTeam: Audience = { kind: "channel", channel: { kind: "team", teamId: "secret" } };

    it("메모리 폴더 밖은 읽지도 쓰지도 않는다", () =>
    {
        expect(compilerReads(roster, { instanceId: "카피", audience: publicTeam }, { kind: "team", teamId: "marketing" }, "briefs/a.md")).toBe(false);
        expect(compilerWrites(roster, { instanceId: "카피", audience: publicTeam }, { kind: "team", teamId: "marketing" }, "briefs/a.md")).toBe(false);
    });

    it("에이전트 공간은 그 배포의 정리기만, 청중이 조직의 누구나일 때만 쓴다", () =>
    {
        const space = { kind: "agent", instanceId: "카피" } as const;

        expect(compilerWrites(roster, { instanceId: "카피", audience: publicTeam }, space, "memory/.proposed/tone-12345678.md")).toBe(true);
        // ⚠ 에이전트 공간에는 제안 폴더만 쓴다. 메모리 파일에 바로 쓰지 않는다
        expect(compilerWrites(roster, { instanceId: "카피", audience: publicTeam }, space, "memory/tone.md")).toBe(false);
        expect(compilerWrites(roster, { instanceId: "카피", audience: privateTeam }, space, "memory/tone.md")).toBe(false);
        expect(compilerWrites(roster, { instanceId: "카피", audience: { kind: "person", userId: "민지" } }, space, "memory/tone.md")).toBe(false);
        expect(compilerWrites(roster, { instanceId: "팀장", audience: publicTeam }, space, "memory/tone.md")).toBe(false);
    });

    it("남의 DM 공간에는 쓰지 않는다. 그 사람의 DM 날것만 그 DM 공간에 쓴다", () =>
    {
        const space = { kind: "dm", instanceId: "카피", userId: "민지" } as const;

        expect(compilerWrites(roster, { instanceId: "카피", audience: { kind: "person", userId: "민지" } }, space, "memory/minji.md")).toBe(true);
        expect(compilerWrites(roster, { instanceId: "카피", audience: { kind: "person", userId: "서연" } }, space, "memory/minji.md")).toBe(false);
        expect(compilerWrites(roster, { instanceId: "카피", audience: publicTeam }, space, "memory/minji.md")).toBe(false);
    });

    it("팀 · 프로젝트의 MEMORY.md 와 모든 자리의 PROFILE.md 는 읽기만 한다. DM 의 MEMORY.md 는 다듬고 에이전트 공간에는 제안 폴더만 쓴다", () =>
    {
        const compiler = { instanceId: "카피", audience: publicTeam };

        expect(compilerReads(roster, compiler, { kind: "team", teamId: "marketing" }, "memory/MEMORY.md")).toBe(true);
        expect(compilerWrites(roster, compiler, { kind: "team", teamId: "marketing" }, "memory/MEMORY.md")).toBe(false);
        expect(compilerWrites(roster, compiler, { kind: "team", teamId: "marketing" }, "memory/PROFILE.md")).toBe(false);
        expect(compilerWrites(roster, compiler, { kind: "agent", instanceId: "카피" }, "memory/MEMORY.md")).toBe(false);
        expect(compilerWrites(roster, compiler, { kind: "agent", instanceId: "카피" }, "memory/PROFILE.md")).toBe(false);
    });

    it("배포의 정리기는 그 배포가 구성원인 채널의 공간만 쓴다", () =>
    {
        expect(compilerWrites(roster, { instanceId: "팀장", audience: privateTeam }, { kind: "team", teamId: "secret" }, "memory/a.md")).toBe(false);
        expect(compilerWrites(roster, { instanceId: "카피", audience: privateTeam }, { kind: "team", teamId: "secret" }, "memory/a.md")).toBe(true);
    });
});
