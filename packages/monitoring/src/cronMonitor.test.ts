import { assert, describe, it } from "vitest";

import { type CheckIn, checkInEvent, type CronMonitorPorts, cronSchedule, cronMonitorSlug, withCronMonitor } from "./cronMonitor.ts";

const VERCEL = {
    crons: [
        { path: "/api/cron/billing", schedule: "5 23 * * *" },
        { path: "/api/cron/notify", schedule: "* * * * *" },
    ],
};

const request = new Request("https://admin.example.test/api/cron/billing");

const recording = () =>
{
    const checkIns: Array<CheckIn> = [];
    const order: Array<string> = [];
    let clock = 1_000;
    const ports: CronMonitorPorts = {
        checkIn: async (checkIn) =>
        {
            order.push("checkIn");
            checkIns.push(checkIn);
            await Promise.resolve();
            order.push("sent");
        },
        now: () =>
        {
            clock += 1_500;

            return clock;
        },
    };

    return { checkIns, order, ports };
};

const monitored = (ports: CronMonitorPorts, handler: (request: Request) => Promise<Response>) =>
    withCronMonitor({ slug: "admin-billing", path: "/api/cron/billing", vercel: VERCEL, maxDurationSeconds: 300 }, ports, handler);

describe("cronMonitorSlug", () =>
{
    it("모니터 이름은 앱과 창구의 마지막 마디를 잇는다", () =>
    {
        assert.strictEqual(cronMonitorSlug("admin", "/api/cron/billing"), "admin-billing");
        assert.strictEqual(cronMonitorSlug("vella", "/api/cron/fx-report-reminder"), "vella-fx-report-reminder");
    });
});

describe("cronSchedule", () =>
{
    it("모니터의 일정은 그 앱 vercel.json 의 crons 에 적힌 것을 그대로 쓴다", () =>
    {
        assert.strictEqual(cronSchedule(VERCEL, "/api/cron/billing"), "5 23 * * *");
        assert.strictEqual(cronSchedule(VERCEL, "/api/cron/notify"), "* * * * *");
    });

    it("vercel.json 에 없는 경로로 모니터를 세우면 세울 때 던진다", () =>
    {
        assert.throws(() => withCronMonitor(
            { slug: "admin-overdue", path: "/api/cron/overdue", vercel: VERCEL, maxDurationSeconds: 300 },
            recording().ports,
            async () => new Response(null),
        ), /\/api\/cron\/overdue/);
    });
});

describe("checkInEvent", () =>
{
    it("cron 체크인은 cron_checkin 이벤트 하나로 모니터 이름 · 상태 · 걸린 시간 · 일정을 싣는다", () =>
    {
        const event = checkInEvent(
            { monitorSlug: "web-renew", status: "error", duration: 2.5, schedule: "0 18 * * *", maxDurationSeconds: 300 },
            { token: "phc_public", host: "https://us.i.posthog.com", environment: "production", release: "c2b455e6", app: "web" },
        );

        assert.deepEqual(event, {
            event: "cron_checkin",
            distinctId: "cron:web-renew",
            properties: {
                monitor: "web-renew",
                status: "error",
                duration_seconds: 2.5,
                schedule: "0 18 * * *",
                timezone: "UTC",
                max_duration_seconds: 300,
                app: "web",
                environment: "production",
                release: "c2b455e6",
                $process_person_profile: false,
                $geoip_disable: true,
            },
        });
    });
});

describe("withCronMonitor", () =>
{
    it("2xx 로 답하면 ok 로 체크인한다", async () =>
    {
        const { checkIns, ports } = recording();
        const response = await monitored(ports, async () => Response.json({ today: "2026-10-30" }))(request);

        assert.strictEqual(response.status, 200);
        assert.deepEqual(await response.json(), { today: "2026-10-30" });
        assert.lengthOf(checkIns, 1);
        assert.strictEqual(checkIns[0]?.monitorSlug, "admin-billing");
        assert.strictEqual(checkIns[0]?.status, "ok");
        assert.strictEqual(checkIns[0]?.duration, 1.5);
        assert.strictEqual(checkIns[0]?.schedule, "5 23 * * *");
        assert.strictEqual(checkIns[0]?.maxDurationSeconds, 300);
    });

    it("500 으로 답하면 error 로 체크인한다", async () =>
    {
        const { checkIns, ports } = recording();
        const response = await monitored(ports, async () => new Response(null, { status: 500 }))(request);

        assert.strictEqual(response.status, 500);
        assert.strictEqual(checkIns[0]?.status, "error");
    });

    it("비밀이 틀린 401 은 체크인하지 않는다", async () =>
    {
        const { checkIns, ports } = recording();
        const response = await monitored(ports, async () => new Response(null, { status: 401 }))(request);

        assert.strictEqual(response.status, 401);
        assert.deepEqual(checkIns, []);
    });

    it("창구가 던지면 error 로 체크인하고 다시 던진다", async () =>
    {
        const { checkIns, ports } = recording();
        const boom = new Error("runtime");

        try
        {
            await monitored(ports, async () =>
            {
                throw boom;
            })(request);
            assert.fail("던져야 한다");
        }
        catch (thrown)
        {
            assert.strictEqual(thrown, boom);
        }

        assert.strictEqual(checkIns[0]?.status, "error");
    });

    it("체크인을 보낸 뒤 답한다", async () =>
    {
        const { order, ports } = recording();

        await monitored(ports, async () =>
        {
            order.push("handler");

            return new Response(null);
        })(request);

        assert.deepEqual(order, ["handler", "checkIn", "sent"]);
    });
});
