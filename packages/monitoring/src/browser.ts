import { posthogOptions, scrubProperties } from "./options.ts";

/**
 * 브라우저 쪽에서 PostHog SDK 를 부르는 자리. 앱의 `instrumentation-client.ts` 가 `registerBrowser` 를 부른다.
 *
 * ⚠ **환경 변수를 글자 그대로 읽는다.** 브라우저에는 `process.env` 가 없고, 빌드가 `process.env.NEXT_PUBLIC_*` 라는 글자를
 *    값으로 바꿔 넣을 뿐이다. `process.env` 를 통째로 넘기면 빈 객체가 가서 오류 추적이 켜지지 않는다.
 * ⚠ **제품 분석과 다른 이름의 PostHog 를 띄운다**(`monitoring`). 분석은 사람이 동의해야 모으지만 이것은 동의를 묻지
 *    않으므로, 쿠키와 저장소를 쓰지 않고(`persistence: "memory"`) 사람 프로필을 만들지 않으며 오류 말고는 아무것도 모으지
 *    않는다. 오류가 아닌 이벤트는 보내기 직전에 버린다.
 * ⚠ **SDK 는 토큰이 있을 때만 읽는다.** 토큰이 없는 로컬과 e2e 는 posthog-js 를 받지 않는다.
 */
const browserEnv = (): Readonly<Record<string, string | undefined>> => ({
    NEXT_PUBLIC_POSTHOG_TOKEN: process.env.NEXT_PUBLIC_POSTHOG_TOKEN,
    NEXT_PUBLIC_POSTHOG_REGION: process.env.NEXT_PUBLIC_POSTHOG_REGION,
    NEXT_PUBLIC_VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
    NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA,
});

/** 브라우저가 앱을 읽을 때 한 번 부른다. 토큰이 없으면 아무것도 하지 않는다 */
export const registerBrowser = (app: string): void =>
{
    const options = posthogOptions(app, browserEnv());

    if (options === null)
    {
        return;
    }

    void import("posthog-js").then(({ default: posthog }) =>
    {
        const monitoring = posthog.init(options.token, {
            api_host: options.host,
            persistence: "memory",
            person_profiles: "never",
            autocapture: false,
            capture_pageview: false,
            capture_pageleave: false,
            disable_session_recording: true,
            disable_surveys: true,
            advanced_disable_flags: true,
            capture_exceptions: true,
            before_send: (event) =>
                event === null || event.event !== "$exception" ? null : { ...event, properties: scrubProperties(event.properties) },
        }, "monitoring");

        monitoring.register({ app: options.app, environment: options.environment, release: options.release });
    }).catch(() =>
    {
        // SDK 를 받지 못해도(광고 차단 등) 화면은 그대로 돈다
    });
};
