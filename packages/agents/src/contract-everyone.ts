import { expect, it } from "vitest";

import { blankConfig } from "./definition";
import type { Store } from "./store";
import { EVERYONE_TEAM_NAME, type Actor, type Team } from "./team";

/**
 * DB 계약 가운데 조직마다 하나인 「전체」 팀. `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 가 지킨다. 조직을 세우면 팀이 서고, 사람을 세우면 그 팀에 들며, 사람은 그 팀에서 빠지지 않는다. 조직에서 빼면 빠진다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-06T02:${String(minute).padStart(2, "0")}:00.000Z`;

const user = (userId: string): Actor => ({ type: "user", userId });

const everyoneOf = async (store: Store, tenantId: string): Promise<ReadonlyArray<Team>> => (await store.listTeams(tenantId)).filter((team) => team.everyone === true);

const userIds = (team: Team | undefined): ReadonlyArray<string> => (team?.members ?? []).flatMap((member) => (member.type === "user" ? [member.userId] : []));

export const everyoneTeamContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("조직을 세우면 공개인 「전체」 팀이 하나 서고, 다시 세워도 하나뿐이며, 다른 조직에는 그 조직의 것이 따로 선다", async () =>
    {
        const store = await ready();

        await store.ensureTenant({ id: a, name: "가" });

        const [mine, ...rest] = await everyoneOf(store, a);
        const [theirs] = await everyoneOf(store, b);

        expect(rest).toEqual([]);
        expect(mine).toMatchObject({ tenantId: a, name: EVERYONE_TEAM_NAME, visibility: "public", everyone: true });
        expect(theirs?.id).not.toBe(mine?.id);
        expect(await store.getTeam(a, mine?.id ?? "")).toMatchObject({ everyone: true });
    });

    it("사람을 세우면 그 조직의 「전체」 팀에 들고, 다른 조직의 「전체」 팀에는 들지 않는다", async () =>
    {
        const store = await ready();
        const minji = (await store.ensureMember(a, { userId: id(), role: "member", name: "민지" })).userId;
        const [mine] = await everyoneOf(store, a);
        const [theirs] = await everyoneOf(store, b);

        expect(userIds(mine)).toContain(minji);
        expect(userIds(theirs)).not.toContain(minji);
    });

    it("「전체」 팀에서 사람은 빠지지 않고, 에이전트는 다른 팀처럼 더하고 뺀다", async () =>
    {
        const store = await ready();
        const minji = (await store.ensureMember(a, { userId: id(), role: "member", name: "민지" })).userId;
        const definition = await store.createAgent(a, { id: id(), config: blankConfig("안내"), now: at(0) });
        const memory = await store.createMemoryStore(a, { id: id(), name: "안내", createdAt: at(0) });
        const guide = (await store.hire(a, { id: id(), agentId: definition.id, name: "안내", home: "/homes/안내", memoryStoreId: memory.id, hiredAt: at(0) }))?.id ?? "";
        const [team] = await everyoneOf(store, a);
        const teamId = team?.id ?? "";

        expect(userIds(await store.removeTeamMember(a, teamId, user(minji)))).toContain(minji);
        expect((await store.addTeamMember(a, teamId, { type: "instance", instanceId: guide }, at(1)))?.members).toContainEqual({ type: "instance", instanceId: guide, joinedAt: at(1) });
        expect((await store.removeTeamMember(a, teamId, { type: "instance", instanceId: guide }))?.members.some((member) => member.type === "instance")).toBe(false);
    });

    it("조직에서 뺀 사람은 「전체」 팀에서도 빠지고, 다시 들어오면 다시 팀원이 된다", async () =>
    {
        const store = await ready();
        const owner = (await store.ensureMember(a, { userId: id(), role: "owner", name: "지수" })).userId;
        const harin = (await store.ensureMember(a, { userId: id(), role: "member", name: "하린" })).userId;

        expect(await store.removeMember(a, harin, at(2))).toBe(true);
        expect(userIds((await everyoneOf(store, a))[0])).not.toContain(harin);
        expect(userIds((await everyoneOf(store, a))[0])).toContain(owner);

        await store.ensureMember(a, { userId: harin, role: "member", name: "하린" });

        expect(userIds((await everyoneOf(store, a))[0])).toContain(harin);
    });

    it("팀을 만들어도(createTeam) 「전체」 팀은 늘지 않고, 이름이 「전체」여도 「전체」 팀이 되지 않는다", async () =>
    {
        const store = await ready();
        const named = await store.createTeam(a, { id: id(), name: EVERYONE_TEAM_NAME, createdAt: at(3) });

        expect(named).not.toHaveProperty("everyone");
        expect(await everyoneOf(store, a)).toHaveLength(1);
    });
};
