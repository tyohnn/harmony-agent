import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { createAgent, hire } from "../instances";
import { wakeSessions } from "../session-wakes";
import { sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { setDeploymentStatus } from "../wake";
import { wakeCancel, wakeList, wakeSchedule } from "./wake";

/**
 * 이 세션의 다시 깨우기(`wake.*`, 2026-11-06)와 시계가 보내기(`wakeSessions`). 클로드 코드의 ScheduleWakeup · Cron 을 끈 자리다.
 */
let temp: TempRoot;
let config: KernelConfig;
let deployment = "";

beforeAll(async () =>
{
    temp = tempRoot("kernel-session-wake-");
    config = temp.config;
    deployment = (await hire((await createAgent(blankConfig("비서"), config)).id, { name: "비서" }, config))?.id ?? "";
});

afterAll(() => temp.cleanup());

const dataOf = (outcome: Awaited<ReturnType<typeof wakeSchedule.call>>): Readonly<Record<string, unknown>> => (outcome.ok ? outcome.data : {});

const wakeIdOf = (outcome: Awaited<ReturnType<typeof wakeSchedule.call>>): string =>
{
    const wake = dataOf(outcome).wake;

    return typeof wake === "object" && wake !== null && "id" in wake && typeof wake.id === "string" ? wake.id : "";
};

describe("이 세션의 다시 깨우기(wake.*)", () =>
{
    it("몇 분 뒤로 예약하면 이 세션의 목록에만 서고, 거두면 빠진다. 다른 세션은 거두지 못한다", async () =>
    {
        const caller = { sessionId: await sessionInLedger(config, deployment), instanceId: deployment };
        const other = { sessionId: await sessionInLedger(config, deployment), instanceId: deployment };
        const scheduled = await wakeSchedule.call({ prompt: "빌드가 끝났는지 다시 봐 줘", delay_minutes: 30 }, caller, config);

        expect(scheduled).toMatchObject({ ok: true, data: { wake: { prompt: "빌드가 끝났는지 다시 봐 줘", fired: 0 } } });

        const id = wakeIdOf(scheduled);

        expect(await wakeList.call({}, caller, config)).toMatchObject({ ok: true, data: { wakes: [{ id }] } });
        expect(await wakeList.call({}, other, config)).toEqual({ ok: true, data: { wakes: [] } });
        expect(await wakeCancel.call({ id }, other, config)).toMatchObject({ ok: false });
        expect(await wakeCancel.call({ id }, caller, config)).toEqual({ ok: true, data: { cancelled: id } });
        expect(await wakeList.call({}, caller, config)).toEqual({ ok: true, data: { wakes: [] } });
    });

    it("때를 하나만 받고, 범위 밖의 때 · 틀린 cron · 모르는 시간대는 고칠 말로 거절한다", async () =>
    {
        const caller = { sessionId: await sessionInLedger(config, deployment), instanceId: deployment };
        const failed = async (input: Readonly<Record<string, unknown>>): Promise<string> =>
        {
            const outcome = await wakeSchedule.call({ prompt: "다시 봐 줘", ...input }, caller, config);

            return outcome.ok ? "" : outcome.message;
        };

        expect(await failed({})).toContain("하나를 주세요");
        expect(await failed({ delay_minutes: 5, cron: "0 9 * * *" })).toContain("함께 줄 수 없어요");
        expect(await failed({ delay_minutes: 0 })).toContain("1분 뒤");
        expect(await failed({ delay_minutes: 20_000 })).toContain("7일");
        expect(await failed({ cron: "매일 아침" })).toContain("다섯 칸");
        expect(await failed({ cron: "0 9 * * *", timezone: "달/나라" })).toContain("시간대");
    });

    it("되풀이는 cron 과 시간대 · 7일 뒤 끝나는 때를 함께 적는다", async () =>
    {
        const caller = { sessionId: await sessionInLedger(config, deployment), instanceId: deployment };

        expect(await wakeSchedule.call({ prompt: "아침 정리", cron: "0 9 * * *", timezone: "Asia/Seoul" }, caller, config)).toMatchObject({
            ok: true,
            data: { wake: { cron: "0 9 * * *", timezone: "Asia/Seoul", expiresAt: expect.any(String) } },
        });
    });
});

describe("시계가 예약한 말을 보내기(wakeSessions)", () =>
{
    const at = (minute: number): string => `2026-11-06T03:${String(minute).padStart(2, "0")}:00.000Z`;

    it("때가 온 예약만 그 세션에 한 번 보내고, 되풀이는 다음 때로 옮긴다", async () =>
    {
        const sessionId = await sessionInLedger(config, deployment);
        const once = await config.store.scheduleSessionWake(config.tenantId, { id: crypto.randomUUID(), sessionId, instanceId: deployment, prompt: "다시 봐 줘", at: at(10), createdAt: at(0) });
        const daily = await config.store.scheduleSessionWake(config.tenantId, { id: crypto.randomUUID(), sessionId, instanceId: deployment, prompt: "정리해 줘", at: at(5), schedule: { expression: "5 3 * * *", timezone: "UTC" }, expiresAt: "2026-11-13T03:00:00.000Z", createdAt: at(0) });

        expect((await wakeSessions(config, new Date(at(6)))).map((wake) => wake.id)).toEqual([daily?.id]);
        expect(await wakeSessions(config, new Date(at(6)))).toEqual([]);
        expect(await config.store.listSessionWakes(config.tenantId, { sessionId })).toMatchObject([
            { id: once?.id, status: "pending" },
            { id: daily?.id, status: "pending", at: "2026-11-07T03:05:00.000Z", fired: 1 },
        ]);

        expect((await wakeSessions(config, new Date(at(11)))).map((wake) => wake.id)).toEqual([once?.id]);
        expect(await config.store.listSessionWakes(config.tenantId, { sessionId, status: "fired" })).toMatchObject([{ id: once?.id, fired: 1 }]);
    });

    it("멈춘 배포의 예약은 보내지 않고 끝낸다", async () =>
    {
        const paused = (await hire((await createAgent(blankConfig("쉬는 비서"), config)).id, { name: "쉬는 비서" }, config))?.id ?? "";
        const sessionId = await sessionInLedger(config, paused);
        const wake = await config.store.scheduleSessionWake(config.tenantId, { id: crypto.randomUUID(), sessionId, instanceId: paused, prompt: "다시 봐 줘", at: at(10), createdAt: at(0) });

        await setDeploymentStatus(paused, "pause", config, new Date(at(1)));

        expect(await wakeSessions(config, new Date(at(20)))).toEqual([]);
        expect(await config.store.listSessionWakes(config.tenantId, { sessionId })).toMatchObject([{ id: wake?.id, status: "expired", fired: 0 }]);
    });
});
