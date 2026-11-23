import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { COLLEAGUE_USER } from "./auth/seed";
import { channelInfo } from "./channel-context";
import { sendToChannel } from "./channel-session";
import { kernelFor, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { answer, answerQuestion, live, loadSession, subscribe } from "./registry";
import { ledProjectInLedger } from "./testing/fixtures";
import { tapeReplay, type TapeReplay } from "./testing/tape-replay";

/**
 * 프로젝트의 승인(12b · 2026-11-18). 사람이 남기지 않은 말(에이전트가 전한 말 · 스레드 끝 알림)로 시작한 코디네이터의 턴도 프로젝트를 만든 사람이 승인하고,
 * 보기만 하는 조직원은 승인하지 못한다. 사람이 남긴 말의 승인은 `project-control.test.ts` 가 잰다.
 *
 * ⚠ 여러 사람이 한 채널에서 턴을 시작하던 팀 채널의 장면은 팀과 함께 걷었다(2026-11-20). 프로젝트는 만든 사람 하나가 다룬다. 남이 시작한 턴이
 *    `not-starter` 인 장면은 지금 프로젝트 밖의 세션(맡은 프로젝트가 없는 고용한 에이전트를 「지금 실행」한 세션)에 남아 그 세션으로 잰다.
 *
 * 테이프 `recordings/project-approval` 로 진짜 턴을 실행한다(모델만 테이프가 답한다). 코디네이터의 채널 세션이 README 를 고치며 고치는 도구(Edit 이나 Bash)의 승인을 묻는다.
 */
const DIRECT = "다른 팀원에게 맡기지 말고 네가 직접 README.md 맨 끝에 「끝」 한 줄을 더해 줘. 다른 파일은 건드리지 마";

const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let tape: TapeReplay;
let me: KernelConfig;
let colleague: KernelConfig;
let relayed = "";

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

beforeAll(async () =>
{
    tape = await tapeReplay("kernel-approvals-");
    me = tape.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);

    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

    const lead = (await hire((await createAgent(blankConfig("팀장"), me)).id, { name: "팀장" }, me))?.id ?? "";

    relayed = await ledProjectInLedger(me, "영업", { coordinator: lead });
}, 60_000);

afterAll(async () => tape.close());

describe("프로젝트의 승인", () =>
{
    it("코디네이터의 채널 세션에서 사람이 남기지 않은 말(에이전트가 전한 말 · 스레드 끝 알림)로 시작한 턴은 프로젝트를 만든 사람이 승인하고, 보기만 하는 조직원은 승인하지 못한다", async () =>
    {
        const info = await channelInfo({ kind: "project", projectId: relayed }, me);
        const sent = info === undefined ? undefined : await sendToChannel(info, { text: DIRECT }, me);
        const session = sent === undefined || sent.kind === "missing" ? "" : sent.sessionId;
        const run = await watch(session, me);

        await run.until("permission.asked");

        expect(await answer(session, requestOf(run.events), "allow", colleague)).toBe("view-only");
        expect(await answer(session, requestOf(run.events), "allow", me)).toBe("answered");
        await run.until("session.finished");
    }, 60_000);
});

describe("프로젝트 밖의 세션의 승인", () =>
{
    it("맡은 프로젝트가 없는 고용한 에이전트의 세션(지금 실행)에서 승인과 객관식 질문은 그 턴을 시작한 사람만 답하고, 다른 조직원과 소유자의 답은 not-starter 다", async () =>
    {
        const at = "2026-11-20T00:00:00.000Z";
        const agent = (await hire((await createAgent(blankConfig("정산 봇"), me)).id, { name: "정산 봇" }, me))?.id ?? "";
        const header = { kind: "header", version: 1, prompt: "이번 달 정산을 돌려 줘", model: "m", recordedAt: at, sdkVersion: "0" } as const;
        const id = (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header, instanceId: agent, createdAt: at })).id;
        const events: ReadonlyArray<SessionEvent> = [
            { kind: "user.said", text: "이번 달 정산을 돌려 줘", by: { userId: COLLEAGUE_USER.id, name: COLLEAGUE_USER.name } },
            { kind: "permission.asked", requestId: "r1", toolUseId: "t1", toolName: "Bash", input: { command: "ls" } },
            { kind: "question.asked", requestId: "q1", toolUseId: "t2", questions: [{ question: "어느 달?", options: [{ label: "이번 달", description: "" }] }] },
        ];

        for (const [index, event] of events.entries())
        {
            await me.store.appendEvent(id, { kind: "event", at: index, event }, at);
        }

        await loadSession(id, { ...me, principal: { kind: "system", via: "channel" } });

        const decided: Array<string> = [];

        live().get(id)?.pending.set("r1", (decision) => decided.push(`승인 ${String(decision)}`));
        live().get(id)?.questions.set("q1", () => decided.push("답"));

        // 소유자(me)도 남이 시작한 턴에는 답하지 못한다
        expect(await answer(id, "r1", "allow", me)).toBe("not-starter");
        expect(await answerQuestion(id, "q1", { "어느 달?": "이번 달" }, me)).toBe("not-starter");
        expect(decided).toEqual([]);

        expect(await answer(id, "r1", "allow", colleague)).toBe("answered");
        expect(await answerQuestion(id, "q1", { "어느 달?": "이번 달" }, colleague)).toBe("answered");
        expect(decided).toEqual(["승인 allow", "답"]);
    });
});
