import { describe, expect, it } from "vitest";

import type { Roster, SpaceScope } from "./drive";
import { fromHiggsPath, higgsAccess, higgsDriveName, indexPlan, toHiggsPath } from "./higgs";
import type { Actor, AgentActor } from "./roster";
import type { Audience } from "./visibility";

/**
 * Higgs 에 둔 프로젝트 공간의 판정(`docs/decisions/2026-11-25-프로젝트-공간을-Higgs-에-둔다.md`). Higgs 는 Harmony 를 모르므로, 누가 그 공간에 닿는지는 여기서 정해
 * 토큰의 접근으로 넘긴다.
 */
const at = "2026-11-25T00:00:00.000Z";
const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): AgentActor => ({ type: "instance", instanceId });

/** 민지가 만든 공개 캠페인(카피를 더했다)과 남이 만든 비공개 인수(하린만 초대). 주환은 소유자다 */
const roster: Roster = {
    members: [
        { userId: "주환", role: "owner" },
        { userId: "민지", role: "member" },
        { userId: "하린", role: "member" },
    ],
    instanceIds: ["카피", "하모니"],
    projects: [
        { id: "campaign", createdBy: "민지", coordinator: agent("하모니"), invitees: [{ ...agent("카피"), invitedAt: at }] },
        { id: "merger", createdBy: "u-maker", coordinator: agent("하모니"), invitees: [{ ...user("하린"), invitedAt: at }], visibility: "private" },
    ],
};

const campaign: SpaceScope = { kind: "project", projectId: "campaign" };
const merger: SpaceScope = { kind: "project", projectId: "merger" };
const campaignChannel: Audience = { kind: "channel", channel: { kind: "project", projectId: "campaign" } };
const mergerChannel: Audience = { kind: "channel", channel: { kind: "project", projectId: "merger" } };

describe("Higgs 드라이브 이름", () =>
{
    it("Higgs 드라이브 이름은 배포 머리와 조직 번호와 프로젝트 번호로 짓는다 - 다른 조직의 프로젝트와 겹치지 않는다", () =>
    {
        expect(higgsDriveName({ prefix: "prod-", tenantId: "t1", projectId: "p1" })).toBe("prod-t1:p1");
        expect(higgsDriveName({ prefix: "prod-", tenantId: "t2", projectId: "p1" })).not.toBe(higgsDriveName({ prefix: "prod-", tenantId: "t1", projectId: "p1" }));
        expect(higgsDriveName({ prefix: "preview-", tenantId: "t1", projectId: "p1" })).not.toBe(higgsDriveName({ prefix: "prod-", tenantId: "t1", projectId: "p1" }));
    });

    it("번호에 구분자나 경로 글자가 들어 있으면 이름을 짓지 않는다 - 조직 칸과 프로젝트 칸이 섞여 다른 조직의 이름이 되지 않게", () =>
    {
        for (const [tenantId, projectId] of [["t1:x", "p1"], ["t1", "x:p1"], ["t1/..", "p1"], ["", "p1"], ["t1", ""]] as const)
        {
            expect(higgsDriveName({ prefix: "prod-", tenantId, projectId })).toBeUndefined();
        }
        expect(higgsDriveName({ prefix: "a:b", tenantId: "t1", projectId: "p1" })).toBeUndefined();
    });
});

describe("Higgs 접근", () =>
{
    it("INV-AGENT-01 청중보다 넓으면 read 이고 쓸 수 있으면 read_write 다 - 지금의 드라이브 쓰기 판정을 그대로 지난다", () =>
    {
        // 카피의 캠페인 채널 세션은 캠페인 공간에 쓴다.
        expect(higgsAccess(roster, agent("카피"), campaign, campaignChannel)).toBe("read_write");
        // 조직 전체가 보는 대화에서 비공개 인수의 공간은 보지 못하고, 공개 캠페인은 청중이 덮어 쓴다.
        expect(higgsAccess(roster, user("주환"), campaign, { kind: "org" })).toBe("read");
        // 하모니는 두 프로젝트의 코디네이터라 캠페인에 쓰지만, 비공개 인수 채널의 대화에서는 그보다 넓은 캠페인 공간에 쓰지 않는다.
        expect(higgsAccess(roster, agent("하모니"), campaign, campaignChannel)).toBe("read_write");
        expect(higgsAccess(roster, agent("하모니"), campaign, mergerChannel)).toBe("read");
        // 사람이 창에서 부르면(청중 없음) 지금의 판정 그대로다: 만든 사람은 쓰고, 다른 구성원은 보기만 한다.
        expect(higgsAccess(roster, user("민지"), campaign)).toBe("read_write");
        expect(higgsAccess(roster, user("하린"), campaign)).toBe("read");
    });

    it("INV-AGENT-01 세션이 볼 수 없는 공간은 none 이다 - 거부와 부재를 구분하지 않는다", () =>
    {
        expect(higgsAccess(roster, user("민지"), merger)).toBe("none");
        expect(higgsAccess(roster, agent("카피"), merger, mergerChannel)).toBe("none");
        expect(higgsAccess(roster, agent("카피"), campaign, { kind: "nobody" })).toBe("none");
        expect(higgsAccess(roster, user("남"), campaign)).toBe("none");
    });
});

describe("색인 맞추기", () =>
{
    const head = [
        { path: "/memory/MEMORY.md", hash: "h1", size: 10 },
        { path: "/notes/q3.csv", hash: "h2", size: 20 },
    ];

    it("색인에 없거나 해시가 다른 파일은 새 버전을 적고, main 에 없는 파일은 색인에서 뺀다", () =>
    {
        const plan = indexPlan([{ path: "memory/MEMORY.md", hash: "old" }, { path: "gone.md", hash: "h9" }], head);

        expect(plan.upsert.map((file) => [file.path, file.hash])).toEqual([["memory/MEMORY.md", "h1"], ["notes/q3.csv", "h2"]]);
        expect(plan.remove).toEqual(["gone.md"]);
    });

    it("색인 맞추기는 두 번 불러도 같다 - 맞춘 색인으로 다시 셈하면 할 일이 없다", () =>
    {
        const indexed = head.map((file) => ({ path: file.path.slice(1), hash: file.hash }));

        expect(indexPlan(indexed, head)).toEqual({ upsert: [], remove: [] });
    });

    it("드라이브 경로와 Higgs 경로는 앞의 / 하나로 오간다", () =>
    {
        expect(toHiggsPath("memory/MEMORY.md")).toBe("/memory/MEMORY.md");
        expect(fromHiggsPath("/memory/MEMORY.md")).toBe("memory/MEMORY.md");
        expect(fromHiggsPath("/")).toBeUndefined();
    });

    it("Higgs 로 가는 경로와 Higgs 에서 온 경로는 NFC 다 - Higgs 는 정규화하지 않아 NFD 와 NFC 가 다른 파일이 된다", () =>
    {
        const nfd = "보고서/한글.md".normalize("NFD");

        expect(toHiggsPath(nfd)).toBe("/보고서/한글.md".normalize("NFC"));
        expect(fromHiggsPath(`/${nfd}`)).toBe("보고서/한글.md".normalize("NFC"));
    });

    it("main 에 NFD 와 NFC 의 같은 이름이 함께 있으면 색인은 NFC 파일 하나를 적는다 - 맞추기가 두 파일 사이를 오가지 않는다", () =>
    {
        const nfc = "/한글.md".normalize("NFC");
        const both = [{ path: nfc.normalize("NFD"), hash: "nfd", size: 1 }, { path: nfc, hash: "nfc", size: 1 }];
        const plan = indexPlan([], both);

        expect(plan.upsert.map((file) => [file.path, file.hash])).toEqual([[nfc.slice(1), "nfc"]]);
        expect(indexPlan([{ path: nfc.slice(1), hash: "nfc" }], both)).toEqual({ upsert: [], remove: [] });
    });
});
