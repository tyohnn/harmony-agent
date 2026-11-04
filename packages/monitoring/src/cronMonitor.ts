import { commonProperties, type PosthogOptions } from "./options.ts";

/**
 * cron 이 돌았는지 PostHog 에 알리는 심장박동.
 *
 * Vercel 의 cron 은 돌지 않아도 아무도 알려 주지 않는다. 며칠 멈춰도 결과를 보는 사람이 없으면 그대로 지나간다. 회차마다
 * `cron_checkin` 이벤트를 하나 보내 두고, PostHog 의 알림이 「정해진 동안 ok 가 오지 않음」과 「error 가 옴」을 울린다.
 * 알림은 사람이 PostHog 에서 건다(`docs/ci.md` 「사람이 하는 일」). PostHog 에는 Sentry Crons 같은 모니터가 따로 없어서,
 * 이벤트에 일정과 제한 시간을 함께 실어 알림을 거는 사람이 그 값을 보고 기간을 고르게 한다.
 *
 * ⚠ **일정은 vercel.json 에서 읽는다.** 체크인에 일정을 따로 적으면 cron 의 시각을 옮기는 날 한쪽만 고쳐진다. 그래서 그
 *    앱의 vercel.json 을 그대로 넘겨받고, 거기에 없는 경로면 모듈을 읽는 순간 던져 빌드가 깨진다.
 * ⚠ **401 은 체크인하지 않는다.** 비밀이 틀린 요청은 Vercel 의 cron 이 아니라 남이 주소를 두드린 것이다. 그것을 ok 로
 *    적으면 진짜 cron 이 빠진 날을 가리고, error 로 적으면 남이 두드릴 때마다 알림이 운다. 아무것도 적지 않으면 진짜
 *    cron 이 빠졌을 때 「ok 가 오지 않음」으로 드러난다.
 * ⚠ **회차가 끝난 뒤에 한 번만 보낸다.** 함수가 `maxDuration` 에 걸려 죽으면 끝의 체크인이 나가지 않아 빠진 회차로
 *    드러나므로, 시작할 때의 체크인이 따로 잡아 줄 것이 없다.
 * ⚠ **보낸 뒤에 답한다.** 서버리스 함수는 응답을 돌려준 뒤 얼 수 있어서, 기다리지 않으면 체크인이 나가지 못한다.
 * ⚠ **시각은 UTC 다.** Vercel 의 cron 은 UTC 로 돈다.
 */
export interface CronSchedule
{
    readonly path: string;
    readonly schedule: string;
}

/** 앱의 vercel.json 가운데 이 모듈이 읽는 칸 */
export interface VercelCrons
{
    readonly crons?: ReadonlyArray<CronSchedule>;
}

export interface CheckIn
{
    readonly monitorSlug: string;
    readonly status: "ok" | "error";
    /** 초 */
    readonly duration: number;
    /** vercel.json 에 적힌 crontab(UTC) */
    readonly schedule: string;
    /** 그 창구의 `maxDuration`(초) */
    readonly maxDurationSeconds: number;
}

export interface CronMonitorPorts
{
    /** 보낸 뒤에 풀린다 */
    readonly checkIn: (checkIn: CheckIn) => Promise<unknown>;
    /** 밀리초 */
    readonly now: () => number;
}

export interface CronMonitorTarget
{
    /** 모니터 이름. 앱과 창구를 이어 짓는다(`web-renew`) */
    readonly slug: string;
    readonly path: string;
    readonly vercel: VercelCrons;
    /** 그 창구의 `maxDuration` */
    readonly maxDurationSeconds: number;
}

/** 모니터 이름. 앱과 창구의 마지막 마디를 잇는다(`web` 의 `/api/toss/renew` 는 `web-renew`) */
export const cronMonitorSlug = (app: string, path: string): string =>
    `${app}-${path.split("/").filter(Boolean).at(-1) ?? "cron"}`;

/** 그 앱 vercel.json 에 적힌 창구의 일정. 없는 경로면 던진다 */
export const cronSchedule = (vercel: VercelCrons, path: string): string =>
{
    const found = vercel.crons?.find((each) => each.path === path);

    if (found === undefined)
    {
        throw new Error(`vercel.json 의 crons 에 ${path} 가 없다. 모니터의 일정은 그 줄에서 읽는다`);
    }

    return found.schedule;
};

/**
 * 체크인 하나를 PostHog 이벤트로 바꾼다.
 *
 * 사람이 아닌 이벤트라 사람 프로필을 만들지 않고(`$process_person_profile`), 서버의 위치를 붙이지 않는다.
 */
export const checkInEvent = (checkIn: CheckIn, options: PosthogOptions) => ({
    event: "cron_checkin",
    distinctId: `cron:${checkIn.monitorSlug}`,
    properties: {
        monitor: checkIn.monitorSlug,
        status: checkIn.status,
        duration_seconds: checkIn.duration,
        schedule: checkIn.schedule,
        timezone: "UTC",
        max_duration_seconds: checkIn.maxDurationSeconds,
        ...commonProperties(options),
        $geoip_disable: true,
    },
});

const UNAUTHORIZED = 401;

/** cron 의 창구를 감싸 회차마다 체크인을 하나 보낸다 */
export const withCronMonitor = (
    target: CronMonitorTarget,
    ports: CronMonitorPorts,
    handler: (request: Request) => Promise<Response>,
): ((request: Request) => Promise<Response>) =>
{
    const schedule = cronSchedule(target.vercel, target.path);

    const send = async (status: CheckIn["status"], startedAt: number): Promise<void> =>
    {
        try
        {
            await ports.checkIn({
                monitorSlug: target.slug,
                status,
                duration: (ports.now() - startedAt) / 1000,
                schedule,
                maxDurationSeconds: target.maxDurationSeconds,
            });
        }
        catch
        {
            // 체크인이 나가지 못해도 cron 의 답은 그대로 돌려준다. 빠진 체크인은 「ok 가 오지 않음」 알림으로 드러난다
        }
    };

    return async (request) =>
    {
        const startedAt = ports.now();
        let response: Response;

        try
        {
            response = await handler(request);
        }
        catch (thrown)
        {
            await send("error", startedAt);

            throw thrown;
        }

        if (response.status !== UNAUTHORIZED)
        {
            await send(response.ok ? "ok" : "error", startedAt);
        }

        return response;
    };
};
