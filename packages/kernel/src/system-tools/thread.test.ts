import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";
import { type ChannelScope } from "@os-playground/collab";

import type { KernelConfig } from "../config";
import { createAgent, hire } from "../instances";
import { addTeamMember, createTeam, setTeamLead } from "../teams";
import { sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { systemTurn } from "./turn";
import { THREAD_TOOLS, threadDone } from "./thread";

/**
 * 스레드를 끝내는 시스템 도구(10c-5). 채널 스레드의 에이전트가 맡은 일을 마쳤다고 판단하면 결과 한두 줄로 `thread.done` 을 부르고, 장부에 그 스레드가
 * 끝남으로 선다. 코디네이터에게 알리는 일은 그 차례가 끝날 때 커널이 한다(`channel-wake.test.ts`).
 *
 * 마케팅팀: 팀장(코디네이터) · 카피.
 */
let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "" };
let channel: ChannelScope = { kind: "team", teamId: "" };

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

/** 채널 본문의 메시지 하나와 그 아래 스레드에서 그 배포가 답한 세션 하나를 장부에 적는다 */
const threadSession = async (instanceId: string): Promise<{ readonly messageId: string; readonly sessionId: string }> =>
{
    const messageId = randomUUID();
    const sessionId = randomUUID();

    await config.store.addChannelMessage(config.tenantId, { id: messageId, channel, author: { type: "user", userId: "00000000-0000-4000-8000-000000000101" }, text: "@카피 가을 카피를 세 줄로 써 줘", at: "2026-11-05T05:00:00.000Z" });
    await config.store.createSession({ id: sessionId, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "가을 카피를 세 줄로 써 줘", model: "m", recordedAt: "2026-11-05T05:00:00.000Z", sdkVersion: "0" }, createdAt: new Date().toISOString(), threadId: messageId, instanceId });

    return { messageId, sessionId };
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-thread-tools-");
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
});

afterAll(() => temp.cleanup());

describe("스레드 끝내기(thread.done)", () =>
{
    it("채널 스레드의 세션에서 부르면 그 스레드를 끝남(끝낸 이 · 결과)으로 적고 스레드와 제목 · 결과를 돌려준다", async () =>
    {
        const thread = await threadSession(cast.copy);
        const outcome = await threadDone.call({ result: " 카피 세 줄을 drafts/카피.md 에 정리했어요 " }, { sessionId: thread.sessionId, instanceId: cast.copy }, config);

        expect(outcome).toEqual({ ok: true, data: { thread: thread.messageId, title: "가을 카피를 세 줄로 써 줘", result: "카피 세 줄을 drafts/카피.md 에 정리했어요" } });
        expect(await config.store.listThreadClosures(config.tenantId, [thread.messageId])).toMatchObject([{ by: { type: "instance", instanceId: cast.copy }, result: "카피 세 줄을 drafts/카피.md 에 정리했어요" }]);
    });

    it("채널 스레드가 아닌 세션에서는 끝내지 못하고 해요체로 알린다. 빈 결과와 300자를 넘는 결과는 처리기 앞에서 막는다", async () =>
    {
        expect(await threadDone.call({ result: "끝냈어요" }, { sessionId: await sessionInLedger(config, cast.copy), instanceId: cast.copy }, config)).toEqual({ ok: false, message: "채널 스레드의 에이전트만 스레드를 끝낼 수 있어요." });
        expect((await threadDone.call({ result: "" }, { sessionId: randomUUID(), instanceId: cast.copy }, config)).ok).toBe(false);
        expect((await threadDone.call({ result: "가".repeat(301) }, { sessionId: randomUUID(), instanceId: cast.copy }, config)).ok).toBe(false);
    });

    it("스레드의 세션에만 붙는 쓰기 도구이고, 재생에서도 처리기를 다시 부른다. 채널 스레드가 아닌 세션 · 코디네이터의 채널 세션에는 붙지 않는다", async () =>
    {
        const thread = await threadSession(cast.copy);
        const inThread = await systemTurn(thread.sessionId, cast.copy, config);
        const elsewhere = await systemTurn(await sessionInLedger(config, cast.copy), cast.copy, config);

        expect(THREAD_TOOLS.map((each) => [each.name, each.access, each.readOnly, each.replays])).toEqual([["thread.done", "thread", false, true]]);
        expect(inThread?.tools).toContain("mcp__os__thread_done");
        expect(inThread?.allowedTools).not.toContain("mcp__os__thread_done");
        expect(elsewhere?.tools).not.toContain("mcp__os__thread_done");
    });
});
