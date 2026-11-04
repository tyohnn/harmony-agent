import { waitUntil } from "@vercel/functions";
import { PostHog } from "posthog-node";

import { checkInEvent, type CronMonitorPorts, cronMonitorSlug, type VercelCrons, withCronMonitor } from "./cronMonitor.ts";
import { type ErrorReport, installErrorReporting } from "./errorReporting.ts";
import { type PosthogOptions, posthogOptions, type RequestContext, type RequestInfo, reportProperties, requestErrorProperties, scrubProperties } from "./options.ts";

/**
 * 서버 쪽에서 PostHog SDK 를 부르는 자리. 무엇을 보낼지는 옆의 순수 모듈들이 정하고 여기서는 SDK 에 잇기만 한다.
 *
 * 앱은 셋을 쓴다. `instrumentation.ts` 의 `register` 에서 `registerServer` 를 부르고 `onRequestError` 를 그대로 내보내며,
 * cron 의 창구를 `cronMonitorFor` 로 만든 감싸개로 감싼다.
 *
 * ⚠ **제품 분석(PostHog 모듈)과 따로 선다.** 그 모듈은 떼어 낼 수 있고, agent 처럼 분석을 붙이지 않는 앱도 오류는 받아야
 *    한다. 그래서 이 패키지가 posthog-node 를 직접 갖는다. 같은 프로젝트 토큰을 쓰므로 이벤트는 한 프로젝트에 모인다.
 * ⚠ **보낼 것은 곧바로 보낸다**(`…Immediate`). 큐에 쌓으면 서버리스 함수가 답한 뒤 얼 때 사라진다. 답한 뒤에도 보내던
 *    것을 마치도록 Vercel 에 기다려 달라고 맡긴다(`waitUntil`).
 */

/** 서버의 오류는 사람이 아니라 앱의 이름으로 남긴다. 사람 프로필을 만들지 않는다 */
const serverDistinctId = (app: string): string => `server:${app}`;

interface Running
{
    readonly client: PostHog;
    readonly options: PosthogOptions;
}

/**
 * 프로세스에 하나인 클라이언트.
 *
 * ⚠ **모듈 변수가 아니라 `globalThis` 에 둔다.** 배포 빌드에서는 `instrumentation.ts` 와 라우트들이 서로 다른 번들이라 이
 *    모듈도 둘이 읽힌다(`errorReporting.ts` 가 콘솔에 붙는 까닭과 같다). `register` 에서 세운 클라이언트를 모듈 변수에 두면
 *    라우트 번들의 cron 감싸개는 그것을 보지 못해 체크인이 조용히 모두 빠진다.
 */
const RUNNING = Symbol.for("@os-playground/monitoring/server");

const runningClient = (): Running | null => (Reflect.get(globalThis, RUNNING) as Running | undefined) ?? null;

const clientFor = (options: PosthogOptions): PostHog =>
    new PostHog(options.token, {
        host: options.host,
        flushAt: 1,
        flushInterval: 0,
        disableGeoip: true,
        // 던져진 오류는 Next 가 `onRequestError` 로 넘겨주므로 SDK 가 프로세스에 따로 붙지 않는다. 붙으면 같은 실패가 둘이 된다
        enableExceptionAutocapture: false,
        fetchRetryCount: 1,
        fetchRetryDelay: 500,
        requestTimeout: 3000,
        before_send: (event) => (event === null ? null : { ...event, properties: scrubProperties(event.properties ?? {}) }),
    });

/** 보내는 일을 기다리되, 실패해도 부른 쪽의 일은 계속된다. 같은 줄이 이미 함수 로그에 적혔다 */
const keep = (sending: Promise<unknown>): void =>
{
    const settled = sending.catch(() => undefined);

    waitUntil(settled);
};

const report = (logged: ErrorReport): void =>
{
    const running = runningClient();

    if (running === null)
    {
        return;
    }

    const { client, options } = running;
    // 원인이 없는 줄도 같은 이슈 목록에 모으려고 첫 문장을 오류로 만든다
    const error = logged.error ?? new Error(logged.message);

    keep(client.captureExceptionImmediate(error, serverDistinctId(options.app), reportProperties(logged, options)));
};

/**
 * 서버가 뜰 때 한 번 부른다(`instrumentation.ts` 의 `register`). Node 와 edge 양쪽에서 불린다.
 *
 * 토큰이 없으면 아무것도 하지 않는다(`options.ts`). 켜지면 `Effect.logError` 의 줄도 함께 올린다(`errorReporting.ts`).
 */
export const registerServer = (app: string): void =>
{
    const options = posthogOptions(app, process.env);

    if (options === null || runningClient() !== null)
    {
        return;
    }

    Reflect.set(globalThis, RUNNING, { client: clientFor(options), options } satisfies Running);
    installErrorReporting(report);
};

/**
 * Next 가 서버 컴포넌트와 창구와 서버 액션에서 던져진 오류를 넘겨주는 자리(`instrumentation.ts` 가 그대로 내보낸다).
 *
 * 요청의 머리글은 싣지 않는다. 쿠키와 접속한 곳의 위치가 머리글에 있다. 주소는 질의를 지운 경로만 싣는다.
 */
export const onRequestError = async (error: unknown, request: RequestInfo, context: RequestContext): Promise<void> =>
{
    const running = runningClient();

    if (running === null)
    {
        return;
    }

    const { client, options } = running;

    try
    {
        await client.captureExceptionImmediate(error, serverDistinctId(options.app), requestErrorProperties(request, context, options));
    }
    catch
    {
        // 보고가 깨져도 Next 의 오류 처리는 그대로 이어진다
    }
};

const posthogPorts: CronMonitorPorts = {
    checkIn: async (checkIn) =>
    {
        const running = runningClient();

        if (running !== null)
        {
            await running.client.captureImmediate(checkInEvent(checkIn, running.options));
        }
    },
    now: () => Date.now(),
};

/**
 * 앱 하나의 cron 감싸개를 만든다. 앱은 `src/lib/monitoredCron.ts` 에서 자기 이름과 vercel.json 을 넘겨 한 줄로 받는다.
 *
 * 토큰이 없으면 체크인이 어디로도 가지 않는다. 창구는 그대로 돈다.
 */
export const cronMonitorFor = (app: string, vercel: VercelCrons) =>
    (path: string, maxDurationSeconds: number, handler: (request: Request) => Promise<Response>): ((request: Request) => Promise<Response>) =>
        withCronMonitor({ slug: cronMonitorSlug(app, path), path, vercel, maxDurationSeconds }, posthogPorts, handler);
