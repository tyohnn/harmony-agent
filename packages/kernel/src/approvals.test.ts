import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { COLLEAGUE_USER } from "./auth/seed";
import { channelInfo } from "./channel-context";
import { sendToChannel } from "./channel-session";
import { kernelFor, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { answer, subscribe } from "./registry";
import { ledProjectInLedger } from "./testing/fixtures";
import { tapeReplay, type TapeReplay } from "./testing/tape-replay";

/**
 * 프로젝트의 승인(12b · 2026-11-18). 사람이 남기지 않은 말(에이전트가 전한 말 · 스레드 끝 알림)로 시작한 코디네이터의 턴도 프로젝트를 만든 사람이 승인하고,
 * 보기만 하는 조직원은 승인하지 못한다. 사람이 남긴 말의 승인은 `project-control.test.ts` 가 잰다.
 *
 * ⚠ 여러 사람이 한 채널에서 턴을 시작하던 팀 채널의 장면(남이 시작한 턴은 `not-starter`)은 팀과 함께 걷었다(2026-11-20). 프로젝트는 만든 사람 하나가 다룬다.
 *
 * 테이프 `recordings/project-approval` 로 진짜 턴을 실행한다(모델만 테이프가 답한다). 코디네이터의 채널 세션이 README 를 고치며 Edit 의 승인을 묻는다.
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
