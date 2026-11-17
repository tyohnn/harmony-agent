import { describe, expect, it } from "vitest";

import type { Actor } from "@os-playground/agents";

import { ensureTenant, LOCAL_USER, localConfig } from "./config";
import { addTeamMember, createTeam, listTeams, removeTeamMember, setTeamLead } from "./teams";
import { hireInLedger } from "./testing/fixtures";

/**
 * 팀(10단계). 팀은 사람과 고용한 에이전트가 함께 있는 상설 단위이고, 팀장 에이전트 하나를 둔다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const hired = async (name: string): Promise<string> => hireInLedger(config, name);

describe("팀", () =>
{
    it("셸의 사람은 조직의 소유자로 선다. 로그인이 들어오기 전에는 이 사람 하나가 조직을 맡는다", async () =>
    {
        await ensureTenant(config);

        expect(await config.store.listMembers(config.tenantId)).toEqual(expect.arrayContaining([expect.objectContaining({ userId: LOCAL_USER.id, role: "owner" })]));
    });

    it("팀을 만들면 팀 공간이 함께 서고 만든 사람이 첫 팀원이며, 이름이 비면 만들지 않는다", async () =>
    {
        const team = await createTeam(" 마케팅 ", config);

        expect(team).toMatchObject({ name: "마케팅", visibility: "public", members: [{ type: "user", userId: LOCAL_USER.id }] });
        expect(await config.store.getSpace(config.tenantId, { kind: "team", teamId: team?.id ?? "" })).toBeDefined();
        expect(await createTeam("  ", config)).toBeUndefined();
        expect((await listTeams(config)).map((row) => row.name)).toContain("마케팅");
    });

    it("고용한 에이전트와 조직의 사람을 팀원으로 두고, 팀원인 에이전트를 팀장으로 정하며, 팀장을 빼면 팀장 역할이 빈다", async () =>
    {
        const team = await createTeam("디자인", config);
        const leadId = await hired("디자인 팀장");
        const lead: Actor = { type: "instance", instanceId: leadId };
        const me: Actor = { type: "user", userId: LOCAL_USER.id };
        const teamId = team?.id ?? "";

        await addTeamMember(teamId, me, config);
        await addTeamMember(teamId, lead, config);

        expect(await setTeamLead(teamId, leadId, config)).toMatchObject({ leadInstanceId: leadId });

        const removal = await removeTeamMember(teamId, lead, config);

        expect(removal).toMatchObject({ kind: "removed" });
        expect(removal.kind === "removed" ? removal.team : undefined).not.toHaveProperty("leadInstanceId");
        expect((await listTeams(config)).find((row) => row.id === teamId)?.members.map((member) => member.type)).toEqual(["user"]);
    });

    it("조직의 「전체」 팀은 셸의 사람에게 보이고, 사람은 빼지 못하며(everyone), 에이전트는 빼고, 없는 팀은 missing 이다", async () =>
    {
        await ensureTenant(config);

        const everyone = (await listTeams(config)).find((team) => team.everyone === true);
        const me: Actor = { type: "user", userId: LOCAL_USER.id };
        const guide: Actor = { type: "instance", instanceId: await hired("안내") };
        const teamId = everyone?.id ?? "";

        expect(everyone).toMatchObject({ name: "전체", visibility: "public", members: expect.arrayContaining([expect.objectContaining(me)]) });
        expect(await removeTeamMember(teamId, me, config)).toEqual({ kind: "everyone" });
        expect((await listTeams(config)).find((team) => team.id === teamId)?.members).toContainEqual(expect.objectContaining(me));

        await addTeamMember(teamId, guide, config);

        expect(await removeTeamMember(teamId, guide, config)).toMatchObject({ kind: "removed" });
        expect(await removeTeamMember(crypto.randomUUID(), me, config)).toEqual({ kind: "missing" });
    });
});
