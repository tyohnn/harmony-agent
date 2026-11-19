import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { COLLEAGUE_USER } from "./auth/seed";
import { joinChannel } from "./channel-access";
import { channelInfo } from "./channel-context";
import { sendToChannel } from "./channel-session";
import { postToChannel } from "./channels";
import { kernelFor, LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { answer, subscribe } from "./registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tapeReplay, type TapeReplay } from "./testing/tape-replay";

/**
 * 공유 스레드의 승인(12b). 승인은 그 턴을 시작한 사람만 하고, 서버가 막는다. 다른 구성원에게는 기다리는 중으로만 보인다.
 *
 * 테이프 `recordings/project-approval` 로 진짜 턴을 실행한다(모델만 테이프가 답한다). 리서처를 멘션한 말은 그 스레드 세션이, 멘션 없이 남긴 말은
 * 팀장의 채널 세션이 README 를 고치며 Edit 의 승인을 묻는다. 테이프는 프로젝트 채널에서 떴지만 팀 채널에서도 같은 말로 짝지어진다.
 */
const MENTION = "@리서처 README.md 첫 줄 끝에 마침표를 하나 붙여 줘. 다른 파일은 건드리지 마";

const DIRECT = "다른 팀원에게 맡기지 말고 네가 직접 README.md 맨 끝에 「끝」 한 줄을 더해 줘. 다른 파일은 건드리지 마";

const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let tape: TapeReplay;
let me: KernelConfig;
let colleague: KernelConfig;
const cast = { team: "", led: "", relayed: "" };

/** 그 세션의 이벤트를 모으고, 기다리는 이벤트가 올 때까지 기다리는 손잡이 */
const watch = async (sessionId: string, config: KernelConfig): Promise<{ readonly events: Array<SessionEvent>; readonly until: (kind: SessionEvent["kind"]) => Promise<void> }> =>
{
    const events: Array<SessionEvent> = [];

    await subscribe(sessionId, 0, (timed) => events.push(timed.event), config);

    return {
        events,
        until: async (kind) =>
        {
            for (let tries = 0; tries < 600 && !events.some((each) => each.kind === kind); tries += 1)
            {
                await new Promise((resolve) => setTimeout(resolve, 50));
            }
        },
    };
};

const requestOf = (events: ReadonlyArray<SessionEvent>): string =>
{
    const asked = events.find((each) => each.kind === "permission.asked");

    return asked?.kind === "permission.asked" ? asked.requestId : "";
};

/** 아직 답하지 않은 승인의 질문을 그 사람이 모두 허용하며 턴이 끝날 때까지 기다린다 */
const settle = async (session: string, run: Awaited<ReturnType<typeof watch>>, config: KernelConfig): Promise<void> =>
{
    for (let tries = 0; tries < 600 && !run.events.some((each) => each.kind === "session.finished"); tries += 1)
    {
        const waiting = run.events.find((each) => each.kind === "permission.asked" && !run.events.some((other) => other.kind === "permission.answered" && other.requestId === each.requestId));

        if (waiting?.kind === "permission.asked")
        {
            await answer(session, waiting.requestId, "allow", config);
        }

        await new Promise((resolve) => setTimeout(resolve, 50));
    }
};

beforeAll(async () =>
{
    tape = await tapeReplay("kernel-approvals-");
    me = tape.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);

    const agent = await createAgent(blankConfig("리서처"), me);
    const deployment = (await hire(agent.id, { name: "리서처" }, me))?.id ?? "";

    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    cast.team = (await createTeam("콘텐츠", me))?.id ?? "";
    await addTeamMember(cast.team, { type: "instance", instanceId: deployment }, me);
    await joinChannel({ kind: "team", teamId: cast.team }, colleague);

    const lead = (await hire((await createAgent(blankConfig("팀장"), me)).id, { name: "팀장" }, me))?.id ?? "";

    cast.led = (await createTeam("마케팅", me))?.id ?? "";
    await addTeamMember(cast.led, { type: "instance", instanceId: lead }, me);
    await setTeamLead(cast.led, lead, me);
    await joinChannel({ kind: "team", teamId: cast.led }, colleague);

    cast.relayed = (await createTeam("영업", me))?.id ?? "";
    await addTeamMember(cast.relayed, { type: "instance", instanceId: lead }, me);
    await setTeamLead(cast.relayed, lead, me);
}, 60_000);

afterAll(async () => tape.close());

describe("공유 스레드의 승인(12b)", () =>
{
    it("턴을 시작하지 않은 사람의 승인은 거절하고, 시작한 사람의 승인은 받는다", async () =>
    {
        const posted = await postToChannel({ kind: "team", teamId: cast.team }, { text: MENTION }, me);
        const session = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const run = await watch(session, colleague);

        await run.until("permission.asked");

        expect(run.events.find((each) => each.kind === "user.said")).toMatchObject({ by: { userId: LOCAL_USER.id } });
        expect(await answer(session, requestOf(run.events), "allow", colleague)).toBe("not-starter");
        expect(run.events.some((each) => each.kind === "permission.answered")).toBe(false);
        expect(await answer(session, requestOf(run.events), "allow", me)).toBe("answered");
        expect(run.events.find((each) => each.kind === "permission.answered")).toEqual({ kind: "permission.answered", requestId: requestOf(run.events), decision: "allow" });

        // 테이프의 리서처는 고친 뒤 스레드를 끝내는 도구(thread_done)의 승인도 묻는다. 그것도 시작한 사람이 넘긴다
        await settle(session, run, me);

        expect(run.events.find((each) => each.kind === "session.finished")).toMatchObject({ isError: false });
    }, 60_000);

    it("같은 스레드라도 다른 사람이 시작한 다음 턴의 승인은 그 사람만 한다", async () =>
    {
        const posted = await postToChannel({ kind: "team", teamId: cast.team }, { text: MENTION }, colleague);
        const session = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const run = await watch(session, me);

        await run.until("permission.asked");

        expect(await answer(session, requestOf(run.events), "deny", me)).toBe("not-starter");
        expect(await answer(session, requestOf(run.events), "deny", colleague)).toBe("answered");
        await run.until("session.finished");
    }, 60_000);

    it("팀장의 채널 세션은 시스템이 연 세션이라도, 사람이 채널에 남긴 말로 시작한 턴의 승인은 그 말을 남긴 사람만 한다", async () =>
    {
        const posted = await postToChannel({ kind: "team", teamId: cast.led }, { text: DIRECT }, colleague);
        const session = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const run = await watch(session, me);

        await run.until("permission.asked");

        expect(run.events.find((each) => each.kind === "user.said")).toMatchObject({ inbound: { person: { userId: COLLEAGUE_USER.id } } });
        expect(await answer(session, requestOf(run.events), "allow", me)).toBe("not-starter");
        expect(await answer(session, requestOf(run.events), "allow", colleague)).toBe("answered");
        await run.until("session.finished");
    }, 60_000);

    it("팀장의 채널 세션에서 사람이 남기지 않은 말(에이전트가 전한 말 · 스레드 끝 알림)로 시작한 턴은 그 세션을 볼 수 있는 사람이 승인한다", async () =>
    {
        const info = await channelInfo({ kind: "team", teamId: cast.relayed }, me);
        const sent = info === undefined ? undefined : await sendToChannel(info, { text: DIRECT }, me);
        const session = sent === undefined || sent.kind === "missing" ? "" : sent.sessionId;
        const run = await watch(session, colleague);

        await run.until("permission.asked");

        expect(await answer(session, requestOf(run.events), "allow", colleague)).toBe("answered");
        await run.until("session.finished");
    }, 60_000);
});
