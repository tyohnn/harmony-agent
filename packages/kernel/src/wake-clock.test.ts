import { SchedulesApiError, type CreateScheduleParams, type ScheduleIdentifier } from "@vercel/schedules";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type SessionWake } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { fireScheduledWake, wakeSessions } from "./session-wakes";
import { sessionInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";
import { SESSION_WAKE_TOPIC, scheduleOf, vercelWakeClock, type SchedulesApi } from "./wake-clock";

/**
 * 세션의 재실행을 Vercel Schedules 에 거는 시계(2026-11-06). SDK 는 가짜로 넣는다.
 */
const fakeApi = (): SchedulesApi & { readonly created: Array<CreateScheduleParams>; readonly deleted: Array<ScheduleIdentifier> } =>
{
    const created: Array<CreateScheduleParams> = [];
    const deleted: Array<ScheduleIdentifier> = [];

    return {
        created,
        deleted,
        create: async (params) =>
        {
            if (created.some((each) => each.name === params.name && each.namespace === params.namespace))
            {
                throw new SchedulesApiError(409, "있어요", { code: "schedule_already_exists" });
            }

            created.push(params);

            return { scheduleId: "s", ownerId: "o", projectId: "p", name: params.name, namespace: params.namespace ?? "default", expression: params.expression, timezone: params.timezone ?? "UTC", target: { type: "queue", topic: params.target.topic }, state: "active", source: "dynamic", createdAt: 0, updatedAt: 0 };
        },
        delete: async (params) =>
        {
            if (deleted.some((each) => each.name === params.name))
            {
                throw new SchedulesApiError(404, "없어요", { code: "not_found" });
            }

            deleted.push(params);
        },
    };
};

const wakeOf = (over: Partial<SessionWake>): SessionWake => ({ id: "w1", tenantId: "t1", sessionId: "s1", instanceId: "i1", prompt: "다시 봐 줘", at: "2026-11-06T03:31:00.000Z", status: "pending", fired: 0, createdAt: "2026-11-06T03:00:00.000Z", ...over });

describe("Vercel Schedules 시계", () =>
{
    it("한 번은 UTC 의 분으로, 되풀이는 cron 과 시간대로 걸고, 조직의 이름공간에 예약 번호의 이름으로 큐 토픽에 낸다", () =>
    {
        expect(scheduleOf(wakeOf({}))).toEqual({
            name: "wake-w1",
            namespace: "tenant-t1",
            expression: { type: "single", at: "2026-11-06T03:31" },
            timezone: "UTC",
            target: { topic: SESSION_WAKE_TOPIC },
            payload: { tenantId: "t1", wakeId: "w1" },
        });
        expect(scheduleOf(wakeOf({ schedule: { expression: "0 9 * * 1-5", timezone: "Asia/Seoul" } }))).toMatchObject({ expression: { type: "cron", cron: "0 9 * * 1-5" }, timezone: "Asia/Seoul" });
    });

    it("다시 걸어도 · 없는 것을 거둬도 실패로 보지 않는다", async () =>
    {
        const api = fakeApi();
        const clock = vercelWakeClock(api);

        await clock.arm(wakeOf({}));
        await clock.arm(wakeOf({}));
        await clock.disarm(wakeOf({}));
        await clock.disarm(wakeOf({}));

        expect(api.created).toHaveLength(1);
        expect(api.deleted).toEqual([{ name: "wake-w1", namespace: "tenant-t1" }]);
    });
});

describe("바깥 시계가 실행한 예약", () =>
{
    let temp: TempRoot;
    let config: KernelConfig;
    let deployment = "";
    const at = (minute: number): string => `2026-11-06T03:${String(minute).padStart(2, "0")}:00.000Z`;

    beforeAll(async () =>
    {
        temp = tempRoot("kernel-wake-clock-");
        config = temp.config;
        deployment = (await hire((await createAgent(blankConfig("비서"), config)).id, { name: "비서" }, config))?.id ?? "";
    });

    afterAll(() => temp.cleanup());

    it("때가 온 예약 하나만 한 번 보내고, 끝난 한 번 예약은 바깥 시계에서 거둔다. 때가 아니거나 없는 예약은 건너뛴다", async () =>
    {
        const api = fakeApi();
        const clock = vercelWakeClock(api);
        const sessionId = await sessionInLedger(config, deployment);
        const wake = await config.store.scheduleSessionWake(config.tenantId, { id: crypto.randomUUID(), sessionId, instanceId: deployment, prompt: "다시 봐 줘", at: at(10), createdAt: at(0) });
        const payload = { tenantId: config.tenantId, wakeId: wake?.id ?? "" };

        expect(await fireScheduledWake(payload, config, new Date(at(5)), clock)).toBeUndefined();
        expect(await fireScheduledWake(payload, config, new Date(at(10)), clock)).toMatchObject({ id: wake?.id, status: "fired", fired: 1 });
        expect(await fireScheduledWake(payload, config, new Date(at(10)), clock)).toBeUndefined();
        expect(await fireScheduledWake({ tenantId: "없는-조직", wakeId: wake?.id ?? "" }, config, new Date(at(10)), clock)).toBeUndefined();

        // DB 에 없는 예약이 호출되면 바깥 시계에 남은 찌꺼기라서 거둔다
        const gone = { name: `wake-${wake?.id ?? ""}`, namespace: `tenant-${config.tenantId}` };

        expect(api.deleted).toEqual([gone]);
        expect(await fireScheduledWake({ tenantId: config.tenantId, wakeId: "삭제된-예약" }, config, new Date(at(10)), clock)).toBeUndefined();
        expect(api.deleted.at(-1)).toEqual({ name: "wake-삭제된-예약", namespace: `tenant-${config.tenantId}` });
    });

    it("때보다 30초 일찍 호출된 되풀이는 같은 때로 옮기지 않고 다음 때로 간다", async () =>
    {
        const sessionId = await sessionInLedger(config, deployment);
        const wake = await config.store.scheduleSessionWake(config.tenantId, { id: crypto.randomUUID(), sessionId, instanceId: deployment, prompt: "매시간", at: at(40), schedule: { expression: "40 * * * *", timezone: "UTC" }, expiresAt: "2026-11-13T03:00:00.000Z", createdAt: at(0) });
        const early = new Date(Date.parse(at(40)) - 30_000);

        expect(await fireScheduledWake({ tenantId: config.tenantId, wakeId: wake?.id ?? "" }, config, early, vercelWakeClock(fakeApi()))).toMatchObject({ status: "pending", at: "2026-11-06T04:40:00.000Z" });
    });

    it("바깥 시계를 쓰면 시계 한 번은 그 시계가 놓친(10분이 지난) 예약만 대신 보낸다", async () =>
    {
        const clock = vercelWakeClock(fakeApi());
        const sessionId = await sessionInLedger(config, deployment);
        const wake = await config.store.scheduleSessionWake(config.tenantId, { id: crypto.randomUUID(), sessionId, instanceId: deployment, prompt: "놓친 예약", at: at(20), createdAt: at(0) });

        expect(await wakeSessions(config, new Date(at(25)), clock)).toEqual([]);
        expect((await wakeSessions(config, new Date(at(31)), clock)).map((each) => each.id)).toEqual([wake?.id]);
    });
});
