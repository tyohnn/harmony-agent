import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";
import { type Principal } from "@os-playground/org";
import { encodeLine, type SessionEvent } from "@os-playground/session";

import { COLLEAGUE_USER } from "./auth/seed";
import { joinChannel } from "./channel-access";
import { channelInfo } from "./channel-context";
import { sendToChannel } from "./channel-session";
import { postToChannel } from "./channels";
import { kernelFor, LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { answer, subscribe } from "./registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 공유 스레드의 승인(12b). 승인은 그 차례를 시작한 사람만 하고, 서버가 막는다. 다른 구성원에게는 기다리는 중으로만 보인다.
 */
const FIX = "README 의 오타를 고쳐 줘";

const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;
const cast = { team: "", led: "", relayed: "" };

const event = (at: number, payload: SessionEvent): { readonly kind: "event"; readonly at: number; readonly event: SessionEvent } => ({ kind: "event", at, event: payload });

/** 그 세션의 사건을 모으고, 기다리는 사건이 올 때까지 기다리는 손잡이 */
const watch = async (sessionId: string, config: KernelConfig): Promise<{ readonly events: Array<SessionEvent>; readonly until: (kind: SessionEvent["kind"]) => Promise<void> }> =>
{
    const events: Array<SessionEvent> = [];

    await subscribe(sessionId, 0, (timed) => events.push(timed.event), config);

    return {
        events,
        until: async (kind) =>
        {
            for (let tries = 0; tries < 200 && !events.some((each) => each.kind === kind); tries += 1)
            {
                await new Promise((resolve) => setTimeout(resolve, 10));
            }
        },
    };
};

const requestOf = (events: ReadonlyArray<SessionEvent>): string =>
{
    const asked = events.find((each) => each.kind === "permission.asked");

    return asked?.kind === "permission.asked" ? asked.requestId : "";
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-approvals-");

    const places = { cwd: "/recorded/cwd", root: "/recorded/root" };
    const lines = [
        encodeLine({ kind: "header", version: 1, prompt: FIX, model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0.0.0" }, places),
        ...[
            event(1, { kind: "user.said", text: FIX }),
            event(2, { kind: "tool.called", toolUseId: "t1", name: "Edit", input: { file_path: "/recorded/cwd/README.md" } }),
            event(3, { kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "Edit", input: {} }),
            event(4, { kind: "permission.answered", requestId: "p1", decision: "allow" }),
            event(5, { kind: "tool.returned", toolUseId: "t1", output: "ok", isError: false }),
            event(6, { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.001, durationMs: 4, turns: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, result: "고쳤어요" }),
        ].map((line) => encodeLine(line, places)),
    ];

    writeFileSync(join(temp.root, "recordings", "20261105-120000.jsonl"), `${lines.join("\n")}\n`);
    me = temp.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, temp.config);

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
});

afterAll(() => temp.cleanup());

describe("공유 스레드의 승인(12b)", () =>
{
    it("차례를 시작하지 않은 사람의 승인은 거절하고, 시작한 사람의 승인은 받는다", async () =>
    {
        const posted = await postToChannel({ kind: "team", teamId: cast.team }, { text: `@리서처 ${FIX}`, options: { mode: "default" } }, me);
        const session = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const run = await watch(session, colleague);

        await run.until("permission.asked");

        expect(run.events.find((each) => each.kind === "user.said")).toMatchObject({ by: { userId: LOCAL_USER.id } });
        expect(await answer(session, requestOf(run.events), "allow", colleague)).toBe("not-starter");
        expect(run.events.some((each) => each.kind === "permission.answered")).toBe(false);
        expect(await answer(session, requestOf(run.events), "allow", me)).toBe("answered");

        await run.until("session.finished");

        expect(run.events.filter((each) => each.kind === "permission.answered")).toEqual([{ kind: "permission.answered", requestId: requestOf(run.events), decision: "allow" }]);
    });

    it("같은 스레드라도 다른 사람이 시작한 다음 차례의 승인은 그 사람만 한다", async () =>
    {
        const posted = await postToChannel({ kind: "team", teamId: cast.team }, { text: `@리서처 ${FIX}`, options: { mode: "default" } }, colleague);
        const session = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const run = await watch(session, me);

        await run.until("permission.asked");

        expect(await answer(session, requestOf(run.events), "deny", me)).toBe("not-starter");
        expect(await answer(session, requestOf(run.events), "deny", colleague)).toBe("answered");
        await run.until("session.finished");
    });

    it("팀장의 채널 세션은 시스템이 연 세션이라도, 사람이 채널에 남긴 말로 시작한 차례의 승인은 그 말을 남긴 사람만 한다", async () =>
    {
        const posted = await postToChannel({ kind: "team", teamId: cast.led }, { text: FIX, options: { mode: "default" } }, colleague);
        const session = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const run = await watch(session, me);

        await run.until("permission.asked");

        expect(run.events.find((each) => each.kind === "user.said")).toMatchObject({ inbound: { person: { userId: COLLEAGUE_USER.id } } });
        expect(await answer(session, requestOf(run.events), "allow", me)).toBe("not-starter");
        expect(await answer(session, requestOf(run.events), "allow", colleague)).toBe("answered");
        await run.until("session.finished");
    });

    it("팀장의 채널 세션에서 사람이 남기지 않은 말(에이전트가 전한 말 · 스레드 끝 알림)로 시작한 차례는 그 세션을 볼 수 있는 사람이 승인한다", async () =>
    {
        const info = await channelInfo({ kind: "team", teamId: cast.relayed }, me);
        const sent = info === undefined ? undefined : await sendToChannel(info, { text: FIX, options: { mode: "default" } }, me);
        const session = sent === undefined || sent.kind === "missing" ? "" : sent.sessionId;
        const run = await watch(session, colleague);

        await run.until("permission.asked");

        expect(await answer(session, requestOf(run.events), "allow", colleague)).toBe("answered");
        await run.until("session.finished");
    });
});
