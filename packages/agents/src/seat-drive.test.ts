import { describe, expect, it } from "vitest";

import type { MemoryPlace } from "./memory-folder";
import { copyPath, mirrorFiles, pullPlan, seatFolder, seatSlots, sharedFolder, targetOf, type MirrorFile, type SeatSlot } from "./seat-drive";

const AGENT = "11111111-0000-4000-8000-000000000001";
const PROJECT = "22222222-0000-4000-8000-000000000002";
const TEAM = "33333333-0000-4000-8000-000000000003";
const OTHER_TEAM = "44444444-0000-4000-8000-000000000004";

const places: ReadonlyArray<MemoryPlace> = [
    { kind: "project", root: "/memories/project", space: { kind: "project", projectId: PROJECT } },
    { kind: "team", root: "/memories/team/마케팅-333333", space: { kind: "team", teamId: TEAM } },
    { kind: "agent", root: "/memories/agent", space: { kind: "agent", instanceId: AGENT } },
];

const slots = seatSlots(places);

const file = (each: Partial<MirrorFile> & Pick<MirrorFile, "file" | "path">): MirrorFile => ({ scope: { kind: "project", projectId: PROJECT }, version: 1, ...each });

describe("자리의 디스크에 맞추는 공간", () =>
{
    it("메모리의 위치와 같은 이름의 폴더에 공간을 하나씩 맞춘다", () =>
    {
        expect(slots.map((slot) => slot.folder)).toEqual(["project", "team/마케팅-333333", "agent"]);
        expect(seatSlots([{ kind: "dm", root: "/memories/dm", space: { kind: "dm", instanceId: AGENT, userId: "u1" } }]).map((slot) => slot.folder)).toEqual(["dm"]);
    });

    it("자리의 이름을 디스크의 폴더로 옮긴다. 콜론은 하이픈이 되고 밖으로 나가는 이름은 받지 않는다", () =>
    {
        expect(seatFolder(`${AGENT}/project:${PROJECT}`)).toBe(`${AGENT}/project-${PROJECT}`);
        expect(seatFolder(`${AGENT}/dm:system`)).toBe(`${AGENT}/dm-system`);
        expect(seatFolder("session/abc")).toBe("session/abc");
        expect(seatFolder("../etc")).toBeUndefined();
        expect(seatFolder("/abs/olute")).toBeUndefined();
        expect(seatFolder("a\\b")).toBeUndefined();
    });

    it("공유받은 파일은 주인 공간마다 shared 아래 폴더에 둔다", () =>
    {
        const teams = [{ id: OTHER_TEAM, slug: "영업-444444" }];

        expect(sharedFolder({ kind: "org" }, teams)).toBe("shared/org");
        expect(sharedFolder({ kind: "team", teamId: OTHER_TEAM }, teams)).toBe("shared/team-영업-444444");
        expect(sharedFolder({ kind: "project", projectId: PROJECT }, teams)).toBe(`shared/project-${PROJECT}`);
        expect(sharedFolder({ kind: "agent", instanceId: AGENT }, teams)).toBe(`shared/agent-${AGENT}`);
    });
});

describe("맞출 파일의 목록", () =>
{
    it("공간마다 자기 파일을 그 폴더에, 공유받은 파일을 주인 공간의 폴더에 넣는다", () =>
    {
        const mirrored = mirrorFiles(slots, [
            { slot: slots[0] as SeatSlot, entries: [{ path: "보고서.md", version: 3 }, { path: "a/b.txt", version: 1, shared: { owner: { kind: "org" } } }] },
            { slot: slots[2] as SeatSlot, entries: [{ path: "memory/MEMORY.md", version: 2 }] },
        ], []);

        expect(mirrored).toEqual([
            { file: "project/보고서.md", scope: { kind: "project", projectId: PROJECT }, path: "보고서.md", version: 3 },
            { file: "shared/org/a/b.txt", scope: { kind: "org" }, path: "a/b.txt", version: 1 },
            { file: "agent/memory/MEMORY.md", scope: { kind: "agent", instanceId: AGENT }, path: "memory/MEMORY.md", version: 2 },
        ]);
    });

    it("주인 공간이 이미 맞추는 공간이면 공유받은 줄을 다시 넣지 않고, 두 공간에 공유된 파일도 한 번만 넣는다", () =>
    {
        const mirrored = mirrorFiles(slots, [
            { slot: slots[0] as SeatSlot, entries: [{ path: "팀.md", version: 1, shared: { owner: { kind: "team", teamId: TEAM } } }, { path: "공용.md", version: 1, shared: { owner: { kind: "org" } } }] },
            { slot: slots[1] as SeatSlot, entries: [{ path: "팀.md", version: 1 }, { path: "공용.md", version: 1, shared: { owner: { kind: "org" } } }] },
        ], []);

        expect(mirrored.map((each) => each.file)).toEqual(["shared/org/공용.md", "team/마케팅-333333/팀.md"]);
    });

    it("경로가 드라이브의 규칙을 벗어나는 줄은 넣지 않는다", () =>
    {
        expect(mirrorFiles(slots, [{ slot: slots[0] as SeatSlot, entries: [{ path: "../밖.md", version: 1 }] }], [])).toEqual([]);
    });
});

describe("받을 것과 삭제할 것", () =>
{
    const remote = [file({ file: "project/a.md", path: "a.md", version: 2 }), file({ file: "project/b.md", path: "b.md", version: 1 })];

    it("버전이 다르거나 디스크에 없는 파일만 받는다. 바뀐 것이 없으면 아무것도 오가지 않는다", () =>
    {
        expect(pullPlan(remote, [{ file: "project/a.md", version: 1 }, { file: "project/b.md", version: 1 }])).toEqual({ put: [remote[0]], remove: [] });
        expect(pullPlan(remote, [{ file: "project/a.md", version: 2 }, { file: "project/b.md", version: 1 }])).toEqual({ put: [], remove: [] });
        expect(pullPlan(remote, [])).toEqual({ put: remote, remove: [] });
        expect(pullPlan([file({ file: "project/큰.bin", path: "큰.bin", size: 9 }), ...remote], [], { files: 5, bytes: 8 }).put).toEqual(remote);
        expect(pullPlan(remote, [], { files: 1, bytes: 8 }).put).toEqual([remote[0]]);
    });

    it("드라이브에서 사라진 파일은 디스크에서도 삭제한다. 아직 올리지 않은 새 파일(버전 0)은 둔다", () =>
    {
        expect(pullPlan(remote, [{ file: "project/a.md", version: 2 }, { file: "project/b.md", version: 1 }, { file: "project/c.md", version: 4 }, { file: "project/새.md", version: 0 }]).remove).toEqual(["project/c.md"]);
    });
});

describe("디스크의 파일이 가리키는 드라이브의 위치", () =>
{
    const remote = [file({ file: "shared/org/공용.md", scope: { kind: "org" }, path: "공용.md" })];

    it("맞춘 파일은 받은 위치로, 새 파일은 그 폴더의 공간으로 간다", () =>
    {
        expect(targetOf("shared/org/공용.md", slots, remote)).toEqual({ scope: { kind: "org" }, path: "공용.md" });
        expect(targetOf("team/마케팅-333333/새/글.md", slots, remote)).toEqual({ scope: { kind: "team", teamId: TEAM }, path: "새/글.md" });
        expect(targetOf("project/x.md", slots, remote)).toEqual({ scope: { kind: "project", projectId: PROJECT }, path: "x.md" });
    });

    it("공유받은 폴더의 새 파일 · 맞추지 않는 폴더 · 규칙을 벗어나는 경로는 위치가 없다", () =>
    {
        expect(targetOf("shared/org/새.md", slots, remote)).toBeUndefined();
        expect(targetOf("dm/x.md", slots, remote)).toBeUndefined();
        expect(targetOf("project", slots, remote)).toBeUndefined();
        expect(targetOf("project/../agent/x.md", slots, remote)).toBeUndefined();
    });
});

describe("그사이 원본이 바뀌었을 때의 사본 이름", () =>
{
    it("확장자 앞에 「(에이전트 이름 고침)」을 붙이고, 겹치면 번호를 단다", () =>
    {
        expect(copyPath("보고서.md", "리서처")).toBe("보고서 (리서처 고침).md");
        expect(copyPath("a/b/표.final.xlsx", "리서처", 2)).toBe("a/b/표.final (리서처 고침 2).xlsx");
        expect(copyPath("README", "리서처")).toBe("README (리서처 고침)");
        expect(copyPath(".env", "리서처")).toBe(".env (리서처 고침)");
    });

    it("에이전트 이름의 경로 기호는 없앤다", () =>
    {
        expect(copyPath("a.md", "리서처/2")).toBe("a (리서처2 고침).md");
        expect(copyPath("a.md", "  ")).toBe("a (에이전트 고침).md");
    });
});
