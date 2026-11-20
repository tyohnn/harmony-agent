import { describe, expect, it } from "vitest";

import { agentReadsSpace, audienceSeesSpace } from "./audience";
import { audienceCoversSpace, spaceWriteVerdict } from "./audience-write";
import { canRead, canWrite, hasAgentSpace, readableSpaces, type SpaceScope } from "./drive";
import { canEditFile, canManageShares, canReadFile, fileWriteVerdict, shareVerdict } from "./drive-share";
import { blankConfig } from "./definition";
import { harmonyConfig, managedInstanceIds } from "./harmony";
import type { Actor, ChannelVisibility, Roster } from "./roster";
import type { Audience } from "./visibility";

/**
 * 에이전트 공간과 DM 공간(2026-11-06, 사람의 결정). 드라이브는 조직마다 하나이고 공간은 그 드라이브를 권한으로 나눈 칸이다. 공용 · 팀 · 프로젝트에
 * 둘을 더한다.
 *
 * - 에이전트 공간(`agent`): 고용한 에이전트마다 하나. 조직의 사람이 읽고, 그 고용한 에이전트와 조직 소유자가 쓴다.
 * - DM 공간(`dm`): (사람, 고용한 에이전트)마다 하나. 그 사람과 그 고용한 에이전트만 읽고 쓴다. 조직 소유자도 보지 못한다.
 *
 * 명부: 주환은 소유자, 민지 · 서준은 구성원이다. 고용한 에이전트 카피는 마케팅 팀(공개)과 기밀 팀(비공개)의 팀원이고, 고용한 에이전트 그림은 어느 팀에도 들지 않았다.
 */
const at = "2026-11-06T00:00:00.000Z";

const ID = { owner: "u-owner", minji: "u-minji", seojun: "u-seojun" } as const;

const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

/** 팀을 걷어(2026-11-20) 구성원이 있는 채널은 프로젝트다. 더한 이가 구성원이고, 사람이 있으면 첫 사람이 만든 사람이다 */
const team = (id: string, members: ReadonlyArray<Actor>, visibility?: ChannelVisibility): Roster["projects"][number] => ({
    id,
    createdBy: members.flatMap((member) => (member.type === "user" ? [member.userId] : []))[0] ?? "nobody",
    coordinator: { type: "instance", instanceId: "harmony" },
    invitees: members.map((member) => ({ ...member, invitedAt: at })),
    ...(visibility === undefined ? {} : { visibility }),
});

const roster: Roster = {
    members: [{ userId: ID.owner, role: "owner" }, { userId: ID.minji, role: "member" }, { userId: ID.seojun, role: "member" }],
    instanceIds: ["카피", "그림"],
    projects: [
        team("marketing", [user(ID.minji), user(ID.seojun), agent("카피")]),
        team("secret", [user(ID.minji), agent("카피")], "private"),
    ],
};

const copyHome: SpaceScope = { kind: "agent", instanceId: "카피" };
const drawHome: SpaceScope = { kind: "agent", instanceId: "그림" };
const minjiDm: SpaceScope = { kind: "dm", instanceId: "카피", userId: ID.minji };
const marketing = { kind: "project", projectId: "marketing" } as const;
const secret = { kind: "project", projectId: "secret" } as const;

const dmMinji: Audience = { kind: "person", userId: ID.minji };
const dmSeojun: Audience = { kind: "person", userId: ID.seojun };
const inMarketing: Audience = { kind: "channel", channel: marketing };
const inSecret: Audience = { kind: "channel", channel: secret };
const nobody: Audience = { kind: "org" };

describe("에이전트 공간은 조직의 사람이 읽고 소유자만 쓴다", () =>
{
    it("조직의 사람은 누구나 에이전트 공간을 읽는다. 쓰는 것은 조직 소유자뿐이고 그 고용한 에이전트도 대화에서 쓰지 못한다(보안 리뷰 2026-11-06)", () =>
    {
        for (const id of Object.values(ID))
        {
            expect(canRead(roster, user(id), copyHome)).toBe(true);
        }

        expect(canRead(roster, agent("카피"), copyHome)).toBe(true);
        expect(canWrite(roster, agent("카피"), copyHome)).toBe(false);
        expect(canWrite(roster, user(ID.owner), copyHome)).toBe(true);
        expect(canWrite(roster, user(ID.minji), copyHome)).toBe(false);
    });

    it("고용한 다른 에이전트는 그 에이전트 공간을 읽지도 쓰지도 못한다. 고용한 에이전트끼리 기억이 섞이지 않는다", () =>
    {
        expect(canRead(roster, agent("그림"), copyHome)).toBe(false);
        expect(canWrite(roster, agent("그림"), copyHome)).toBe(false);
        expect(canRead(roster, agent("카피"), drawHome)).toBe(false);
    });

    it("명부에 없는 에이전트의 에이전트 공간은 아무도 읽지 못한다", () =>
    {
        const gone: SpaceScope = { kind: "agent", instanceId: "떠난배포" };

        expect(canRead(roster, user(ID.owner), gone)).toBe(false);
        expect(canRead(roster, agent("떠난배포"), gone)).toBe(false);
    });

});

describe("하모니에게는 에이전트 공간이 없다(2026-11-19)", () =>
{
    const withHarmony: Roster = { ...roster, instanceIds: [...roster.instanceIds, "하모니"], managedInstanceIds: ["하모니"] };
    const harmonyHome: SpaceScope = { kind: "agent", instanceId: "하모니" };

    it("하모니의 에이전트 공간은 조직 소유자도 하모니 자신도 읽지 못하고 쓰지 못한다 — 없는 공간과 같다", () =>
    {
        expect(hasAgentSpace(withHarmony, "하모니")).toBe(false);
        expect(hasAgentSpace(withHarmony, "카피")).toBe(true);
        expect(canRead(withHarmony, agent("하모니"), harmonyHome)).toBe(false);
        expect(canWrite(withHarmony, user(ID.owner), copyHome)).toBe(true);

        for (const id of Object.values(ID))
        {
            expect(canRead(withHarmony, user(id), harmonyHome)).toBe(false);
            expect(canWrite(withHarmony, user(id), harmonyHome)).toBe(false);
        }
    });

    it("남아 있는 하모니의 공간의 파일은 아무도 읽지도 고치지도 공유하지도 못하고, 그 공간을 대상으로 공유하지도 못한다", () =>
    {
        const file = { owner: harmonyHome, shares: [] };

        expect(canReadFile(withHarmony, user(ID.owner), file)).toBe(false);
        expect(canEditFile(withHarmony, user(ID.owner), file)).toBe(false);
        expect(canManageShares(withHarmony, user(ID.owner), harmonyHome)).toBe(false);
        expect(shareVerdict(withHarmony, user(ID.owner), { kind: "org" }, harmonyHome)).toBe("missing-target");
        expect(shareVerdict(withHarmony, user(ID.owner), { kind: "org" }, copyHome)).toBe("ok");
    });

    it("하모니의 공간에 공유해 둔 파일은 그 공유로 읽히지 않는다. 주인 공간에서는 그대로 읽힌다", () =>
    {
        const file = { owner: marketing, shares: [{ target: harmonyHome, access: "edit" as const }] };

        expect(canReadFile(withHarmony, agent("하모니"), file)).toBe(false);
        expect(canReadFile(withHarmony, user(ID.minji), file)).toBe(true);
    });

    it("운영이 관리하는 에이전트 정의를 가리키는 고용한 에이전트의 번호를 고른다", () =>
    {
        const agents = [{ id: "a-harmony", config: harmonyConfig() }, { id: "a-copy", config: blankConfig("카피") }];
        const instances = [{ id: "하모니", agentId: "a-harmony" }, { id: "카피", agentId: "a-copy" }];

        expect(managedInstanceIds(instances, agents)).toEqual(["하모니"]);
    });
});

describe("DM 공간은 그 사람과 그 고용한 에이전트만 읽고 쓴다", () =>
{
    it("DM 을 연 사람과 그 고용한 에이전트가 읽고 쓴다", () =>
    {
        expect(canRead(roster, user(ID.minji), minjiDm)).toBe(true);
        expect(canWrite(roster, user(ID.minji), minjiDm)).toBe(true);
        expect(canRead(roster, agent("카피"), minjiDm)).toBe(true);
        expect(canWrite(roster, agent("카피"), minjiDm)).toBe(true);
    });

    it("조직 소유자도, 다른 사람도, 고용한 다른 에이전트도 남의 DM 공간을 보지 못한다", () =>
    {
        for (const actor of [user(ID.owner), user(ID.seojun), agent("그림")])
        {
            expect(canRead(roster, actor, minjiDm)).toBe(false);
            expect(canWrite(roster, actor, minjiDm)).toBe(false);
        }
    });

    it("조직에서 빠진 사람의 DM 공간은 그 고용한 에이전트도 읽지 못한다", () =>
    {
        const left: Roster = { ...roster, members: roster.members.filter((member) => member.userId !== ID.minji) };

        expect(canRead(left, agent("카피"), minjiDm)).toBe(false);
        expect(canRead(left, user(ID.minji), minjiDm)).toBe(false);
    });

    it("에이전트 공간과 DM 공간은 읽을 수 있는 공간의 목록(드라이브 도구 · 공유의 대상)에 서지 않는다. 메모리 도구와 고용한 에이전트 화면이 그 공간을 가리켜 연다", () =>
    {
        for (const actor of [user(ID.minji), user(ID.owner), agent("카피")])
        {
            expect(readableSpaces(roster, actor).some(({ scope }) => scope.kind === "agent" || scope.kind === "dm")).toBe(false);
        }
    });

    it("공유받은 파일의 판정도 DM 공간을 그 사람과 고용한 에이전트에게만 연다", () =>
    {
        const file = { owner: minjiDm, shares: [] };

        expect(canReadFile(roster, user(ID.minji), file)).toBe(true);
        expect(canReadFile(roster, user(ID.owner), file)).toBe(false);
    });
});

describe("청중과 에이전트 · DM 공간", () =>
{
    it("에이전트 공간은 조직의 누구나 보므로 어느 대화의 청중도 함께 본다. 그 고용한 에이전트는 어느 대화에서든 제 공간을 읽는다", () =>
    {
        for (const audience of [dmMinji, inMarketing, inSecret, nobody])
        {
            expect(audienceSeesSpace(audience, copyHome, roster)).toBe(true);
            expect(agentReadsSpace(roster, "카피", audience, copyHome)).toBe(true);
        }
    });

    it("DM 공간은 그 사람의 DM 에서만 꺼낸다. 다른 사람의 DM 과 채널의 대화에서는 꺼내지 않는다", () =>
    {
        expect(agentReadsSpace(roster, "카피", dmMinji, minjiDm)).toBe(true);

        for (const audience of [dmSeojun, inMarketing, inSecret, nobody])
        {
            expect(agentReadsSpace(roster, "카피", audience, minjiDm)).toBe(false);
        }
    });

    it("에이전트 공간에는 어느 대화에서도 쓰지 않는다. 공개 채널 · 사람 없는 실행 · 비공개 채널 · DM 모두 묻지 않고 거절한다(보안 리뷰 2026-11-06)", () =>
    {
        for (const audience of [inMarketing, nobody, inSecret, dmMinji, dmSeojun])
        {
            expect(spaceWriteVerdict(audience, copyHome, roster)).toBe("wider");
        }
    });

    it("남의 DM 공간은 공개 채널 · 사람 없는 실행 · 그 사람이 구성원인 비공개 채널에서도 덮이지 않는다. 그 사람의 DM 에서만 덮인다(보안 리뷰 2026-11-06)", () =>
    {
        expect(audienceCoversSpace(inMarketing, minjiDm, roster)).toBe(false);
        expect(audienceCoversSpace(nobody, minjiDm, roster)).toBe(false);
        expect(audienceCoversSpace(inSecret, minjiDm, roster)).toBe(false);
        expect(audienceCoversSpace(dmMinji, minjiDm, roster)).toBe(true);
    });

    it("에이전트 공간의 파일 하나도 대화에서 고치지 않는다", () =>
    {
        expect(fileWriteVerdict(dmSeojun, { owner: copyHome, shares: [] }, roster)).toBe("wider");
        expect(fileWriteVerdict(inSecret, { owner: copyHome, shares: [] }, roster)).toBe("wider");
        expect(fileWriteVerdict(dmMinji, { owner: minjiDm, shares: [] }, roster)).toBe("covered");
    });

    it("DM 공간에는 그 DM 에서 묻지 않고 쓴다. 다른 사람의 DM 에서는 거절한다", () =>
    {
        expect(spaceWriteVerdict(dmMinji, minjiDm, roster)).toBe("covered");
        expect(spaceWriteVerdict(dmSeojun, minjiDm, roster)).toBe("wider");
    });
});
