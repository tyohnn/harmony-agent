import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { memoryStore, type Principal } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { listSessions, sessionSummary } from "./catalog";
import { kernelFor, localConfig, type KernelConfig } from "./config";
import { answer, forgetSessions, live, loadSession } from "./registry";
import { hireInLedger } from "./testing/fixtures";
import { sendMessage } from "./turns";

/**
 * 걷은 팀 채널을 가리키는 세션(보안 리뷰 2026-11-20). 팀은 2026-11-20 에 걷었고 팀 채널의 메시지는 읽지 않는다. 그래서 시스템이 연 팀 채널 세션(코디네이터의
 * 채널 세션 · 넘겨 연 스레드 세션)은 채널도 연 사람도 없는 것처럼 보여, 걸러 내지 않으면 조직의 누구나 보는 청중이 된다. 옛 비공개 팀 채널의 대화가 조직
 * 전체에 열리지 않게, 기록이 채널을 가리키는데 읽히지 않는 세션은 걷은 자리로 닫는다. 마이그레이션은 그런 세션을 지운다(`20261120001000`).
 */
const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };
const AT = "2026-11-20T00:00:00.000Z";

let me: KernelConfig;
let colleague: KernelConfig;
const cast = { channel: "", thread: "" };

beforeAll(async () =>
{
    me = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }), store: memoryStore() };
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

    const lead = await hireInLedger(me, "옛 팀장");
    const header = { kind: "header", version: 1, prompt: "인수 대상을 정리해 줘", model: "m", recordedAt: AT, sdkVersion: "0" } as const;

    // 옛 비공개 팀 채널의 코디네이터 채널 세션(머리의 채널이 팀이다)과, 그 채널의 메시지 아래 넘겨 연 스레드 세션(뿌리 메시지를 읽지 못한다). 둘 다 사람 없이 열렸다
    cast.channel = (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header: { ...header, channel: { key: `team:${randomUUID()}` } }, instanceId: lead, createdAt: AT })).id;
    cast.thread = (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header, instanceId: lead, threadId: randomUUID(), createdAt: AT })).id;
});

afterAll(() => forgetSessions());

describe("걷은 팀 채널의 세션", () =>
{
    it("걷은 팀 채널을 가리키는 세션은 목록 · 상세 · 보내기 · 승인 어디에도 서지 않는다 — 옛 비공개 팀 채널의 대화가 조직 전체에 열리지 않게", async () =>
    {
        for (const config of [me, colleague])
        {
            const listed = (await listSessions(config)).map((row) => row.id);

            for (const id of [cast.channel, cast.thread])
            {
                expect(listed).not.toContain(id);
                expect(await sessionSummary(id, config)).toBeUndefined();
                expect(await loadSession(id, config)).toBeUndefined();
                expect(await sendMessage(id, { text: "끼어들기" }, config)).toBe("missing");
            }
        }

        // 승인을 기다리는 질문이 있어도 사람은 답하지 못한다
        for (const id of [cast.channel, cast.thread])
        {
            await loadSession(id, { ...me, principal: { kind: "system", via: "channel" } });

            let answered = false;

            live().get(id)?.pending.set("r1", () => { answered = true; });

            expect(await answer(id, "r1", "allow", me)).toBe("missing");
            expect(await answer(id, "r1", "allow", colleague)).toBe("missing");
            expect(answered).toBe(false);
        }
    });
});
