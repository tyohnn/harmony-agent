import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type ChannelScope } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { createAgent, hire } from "../instances";
import { addTeamMember, createTeam, setTeamLead } from "../teams";
import { sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { planUpdate, planView } from "./plan";
import { threadDone } from "./thread";

/**
 * 채널의 계획 도구(`plan.view` · `plan.update`, 2026-11-06). 마케팅팀: 팀장(코디네이터) · 카피.
 */
let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "" };
let channel: ChannelScope = { kind: "team", teamId: "" };
let key = "";

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

beforeAll(async () =>
{
    temp = tempRoot("kernel-plan-tools-");
    config = temp.config;
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");

    const team = await createTeam("마케팅", config);

    for (const member of [cast.lead, cast.copy])
    {
        await addTeamMember(team?.id ?? "", { type: "instance", instanceId: member }, config);
    }

    await setTeamLead(team?.id ?? "", cast.lead, config);
    channel = { kind: "team", teamId: team?.id ?? "" };
    key = `team:${team?.id ?? ""}`;
});

afterAll(() => temp.cleanup());

const itemsOf = (outcome: Awaited<ReturnType<typeof planView.call>>): ReadonlyArray<Readonly<Record<string, unknown>>> =>
{
    const items = outcome.ok ? outcome.data.items : undefined;

    return Array.isArray(items) ? items : [];
};

const idOf = (outcome: Awaited<ReturnType<typeof planView.call>>, title: string): string =>
{
    const found = itemsOf(outcome).find((item) => item.title === title)?.id;

    return typeof found === "string" ? found : "";
};

describe("채널의 계획(plan.*)", () =>
{
    it("코디네이터가 더하고 고치고 삭제하면 채널의 구성원 누구나 같은 계획을 읽는다", async () =>
    {
        const lead = { sessionId: await sessionInLedger(config, cast.lead), instanceId: cast.lead };
        const copy = { sessionId: await sessionInLedger(config, cast.copy), instanceId: cast.copy };
        const added = await planUpdate.call({ channel: key, add: [{ title: "자료 모으기", owner: "카피" }, { title: "카피 쓰기" }] }, lead, config);

        expect(itemsOf(added)).toMatchObject([{ title: "자료 모으기", status: "pending", owner: "카피" }, { title: "카피 쓰기", status: "pending" }]);

        const first = idOf(added, "자료 모으기");
        const second = idOf(added, "카피 쓰기");
        const changed = await planUpdate.call({ channel: key, update: [{ id: first, status: "in_progress", active_form: "자료를 모으는 중" }], remove: [second], add: [{ title: "검수 받기" }] }, lead, config);

        expect(itemsOf(changed)).toMatchObject([{ title: "자료 모으기", status: "in_progress", activeForm: "자료를 모으는 중" }, { title: "검수 받기" }]);
        expect(itemsOf(await planView.call({ channel: key }, copy, config)).map((item) => item.title)).toEqual(["자료 모으기", "검수 받기"]);
        expect(await planView.call({}, copy, config)).toMatchObject({ ok: true, data: { channels: [{ channel: key, name: "마케팅" }] } });
    });

    it("코디네이터가 아니면 고치지 못하고, 구성원이 아닌 맡은 이 · 없는 작업 · 다른 채널의 스레드는 고칠 말로 거절한다", async () =>
    {
        const lead = { sessionId: await sessionInLedger(config, cast.lead), instanceId: cast.lead };
        const copy = { sessionId: await sessionInLedger(config, cast.copy), instanceId: cast.copy };
        const message = async (outcome: Promise<Awaited<ReturnType<typeof planUpdate.call>>>): Promise<string> =>
        {
            const done = await outcome;

            return done.ok ? "" : done.message;
        };

        expect(await message(planUpdate.call({ channel: key, add: [{ title: "몰래 더하기" }] }, copy, config))).toContain("팀 코디네이터만");
        expect(await message(planUpdate.call({ channel: key, add: [{ title: "남에게 맡기기", owner: "없는 이" }] }, lead, config))).toContain("에이전트 구성원");
        expect(await message(planUpdate.call({ channel: key, update: [{ id: randomUUID(), status: "completed" }] }, lead, config))).toContain("없는 작업");
        expect(await message(planUpdate.call({ channel: key, add: [{ title: "없는 스레드", thread: randomUUID() }] }, lead, config))).toContain("스레드를 찾지 못했어요");
        expect(await message(planUpdate.call({ channel: key }, lead, config))).toContain("하나는 주세요");
    });

    it("스레드를 짝지은 작업은 그 스레드의 에이전트가 thread.done 을 호출하면 끝남이 된다", async () =>
    {
        const lead = { sessionId: await sessionInLedger(config, cast.lead), instanceId: cast.lead };
        const messageId = randomUUID();
        const sessionId = randomUUID();

        await config.store.addChannelMessage(config.tenantId, { id: messageId, channel, author: { type: "instance", instanceId: cast.lead }, text: "@카피 보도자료 써 줘", at: "2026-11-06T05:00:00.000Z" });
        await config.store.createSession({ id: sessionId, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "보도자료 써 줘", model: "m", recordedAt: "2026-11-06T05:00:00.000Z", sdkVersion: "0" }, createdAt: new Date().toISOString(), threadId: messageId, instanceId: cast.copy });

        const added = await planUpdate.call({ channel: key, add: [{ title: "보도자료", owner: cast.copy, thread: messageId, active_form: "보도자료를 쓰는 중" }] }, lead, config);

        expect(itemsOf(added).find((item) => item.title === "보도자료")).toMatchObject({ thread: messageId, owner: "카피" });
        expect(await threadDone.call({ result: "보도자료를 drafts 에 썼어요" }, { sessionId, instanceId: cast.copy }, config)).toMatchObject({ ok: true, data: { completedPlan: ["보도자료"] } });

        const done = itemsOf(await planView.call({ channel: key }, lead, config)).find((item) => item.title === "보도자료");

        expect(done).toMatchObject({ status: "completed" });
        expect(done?.activeForm).toBeUndefined();
    });
});
