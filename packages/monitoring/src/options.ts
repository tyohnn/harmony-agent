import type { ErrorReport } from "./errorReporting.ts";

/**
 * PostHog 오류 추적을 켤지와 무엇을 실을지 정하는 자리.
 *
 * 서버와 브라우저가 같은 판정을 쓴다. 서버는 `process.env` 를 통째로 넘기고, 브라우저는 빌드가 박아 넣는 `NEXT_PUBLIC_*`
 * 값을 글자 그대로 모아 넘긴다(`browser.ts` 의 `browserEnv`).
 *
 * ⚠ **토큰이 없으면 켜지 않는다.** 로컬과 테스트와 e2e 는 값을 넣지 않으므로 아무것도 보내지 않는다. 켜는 일은 배포의
 *    환경 변수 하나(`NEXT_PUBLIC_POSTHOG_TOKEN`)로 한다. 제품 분석(PostHog 모듈)과 같은 프로젝트 토큰이고, 브라우저에 실리는
 *    공개 값이라 비밀이 아니다. 모듈을 걷어도 이 감시는 남으므로 토큰과 리전은 모듈이 아니라 코어의 설정이다.
 * ⚠ **개인정보를 싣지 않는다.** PostHog 는 받은 요청의 IP 로 위치를 붙이고, 브라우저 SDK 는 지금 주소와 앞 화면의 주소를
 *    질의째 싣는다. 그래서 보내기 직전에 `scrubProperties` 가 IP 와 질의를 지우고 위치 붙이기를 끈다. 오류 문구에 사람
 *    이름이 섞이는 일까지 막지는 못하므로, 로그에 값을 적지 않는 저장소의 규약이 여전히 첫 방어선이다.
 */

export type MonitoringEnv = Readonly<Record<string, string | undefined>>;

export interface PosthogOptions
{
    /** 프로젝트 토큰(`phc_…`) */
    readonly token: string;
    /** 받는 호스트. 미국 `https://us.i.posthog.com` · 유럽 `https://eu.i.posthog.com` */
    readonly host: string;
    readonly environment: "production" | "preview" | "development";
    readonly release: string | undefined;
    readonly app: string;
}

/**
 * 배포의 종류를 환경 이름으로 바꾼다.
 *
 * 기능 브랜치는 빌드하지 않으므로(`scripts/vercel-ignore-build.sh`) Preview 로 도는 것은 통합 브랜치뿐이다.
 */
const environmentOf = (vercelEnv: string | undefined): PosthogOptions["environment"] =>
{
    if (vercelEnv === "production")
    {
        return "production";
    }

    if (vercelEnv === "preview")
    {
        return "preview";
    }

    return "development";
};

const nonEmpty = (value: string | undefined): string | undefined =>
{
    const trimmed = value?.trim();

    return trimmed === undefined || trimmed === "" ? undefined : trimmed;
};

/**
 * 앱 이름과 환경 변수로 PostHog 의 설정을 만든다. 켜지 않을 때는 `null` 이다.
 *
 * 서버는 `VERCEL_ENV` 와 `VERCEL_GIT_COMMIT_SHA` 를, 브라우저는 그 둘의 `NEXT_PUBLIC_` 짝을 읽는다.
 */
export const posthogOptions = (app: string, env: MonitoringEnv): PosthogOptions | null =>
{
    const token = nonEmpty(env["NEXT_PUBLIC_POSTHOG_TOKEN"]);

    if (token === undefined)
    {
        return null;
    }

    return {
        token,
        host: nonEmpty(env["NEXT_PUBLIC_POSTHOG_REGION"]) === "eu" ? "https://eu.i.posthog.com" : "https://us.i.posthog.com",
        environment: environmentOf(nonEmpty(env["VERCEL_ENV"]) ?? nonEmpty(env["NEXT_PUBLIC_VERCEL_ENV"])),
        release: nonEmpty(env["VERCEL_GIT_COMMIT_SHA"]) ?? nonEmpty(env["NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA"]),
        app,
    };
};

/**
 * 글 안의 주소에서 질의와 조각을 잡는다. 밖의 API 키, 결제창이 돌려준 키, 사람이 찾은 말이 질의에 실리는 일이 많다.
 *
 * ⚠ **주소를 담는 칸을 이름으로 고르지 않는다.** 브라우저 SDK 는 `$current_url` 말고도 `$session_entry_url` 처럼 주소를 담는
 *    칸을 판마다 더하고, 스택의 파일 이름과 오류 문구에도 주소가 실린다. 그래서 모든 글에서 주소 꼴을 찾아 자른다.
 */
const URL_QUERY = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#"'<>]*)[?#][^\s"'<>]*/gi;

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
/** 한국 번호. `010-1234-5678` · `01012345678` · `+82 10 1234 5678` 을 모두 잡는다 */
const PHONE = /(?:\+82[\s-]?|\b0)\d{1,2}[\s-]?\d{3,4}[\s-]?\d{4}\b/g;

const mask = (text: string): string => text.replace(URL_QUERY, "$1").replace(EMAIL, "[메일]").replace(PHONE, "[전화]");

function maskDeep(value: Readonly<Record<string, unknown>>): Record<string, unknown>;
function maskDeep(value: unknown): unknown;
function maskDeep(value: unknown): unknown
{
    if (typeof value === "string")
    {
        return mask(value);
    }

    if (Array.isArray(value))
    {
        return value.map(maskDeep);
    }

    if (value !== null && typeof value === "object")
    {
        return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, maskDeep(each)]));
    }

    return value;
}

/**
 * 보내기 직전의 이벤트 속성에서 IP 와 주소의 질의를 지우고, 위치 붙이기를 끄고, 문구와 스택과 곁들인 자료에 섞인 메일
 * 주소와 전화번호를 가린다.
 *
 * 메일 발송사의 오류 문구는 받는 사람의 주소를 되풀이하는 일이 있다. 로그에 값을 적지 않는 규약이 그 문구까지는 막지
 * 못하므로 여기서 가린다.
 */
export const scrubProperties = (properties: Readonly<Record<string, unknown>>): Record<string, unknown> =>
{
    const kept = Object.fromEntries(Object.entries(properties).filter(([key]) => key !== "$ip"));
    const masked = maskDeep(kept);

    masked["$geoip_disable"] = true;

    return masked;
};

/**
 * 어느 이벤트에나 싣는 속성. 어느 앱의 어느 배포에서 났는지를 말하고, 사람이 아닌 이벤트라 사람 프로필을 만들지 않는다
 */
export const commonProperties = (options: PosthogOptions) => ({
    app: options.app,
    environment: options.environment,
    release: options.release,
    $process_person_profile: false,
});

/**
 * `Effect.logError` 로 남긴 줄 하나를 보낼 때 함께 싣는 속성.
 *
 * 같은 실패를 한 이슈로 묶는 기준은 로그의 첫 문장이다(`$exception_fingerprint`). 원인의 종류만으로 묶으면 서로 다른
 * cron 의 접속 실패가 한 이슈가 되고, 원인의 문구까지 넣으면 계약 번호마다 이슈가 갈라진다.
 */
export const reportProperties = (report: ErrorReport, options: PosthogOptions): Record<string, unknown> => ({
    $exception_fingerprint: report.message,
    $exception_level: report.level,
    message: report.message,
    ...(report.extra.length > 0 ? { logged: report.extra } : {}),
    ...commonProperties(options),
});

/** Next 가 `onRequestError` 로 넘겨주는 요청 가운데 이 모듈이 읽는 칸 */
export interface RequestInfo
{
    readonly path: string;
    readonly method: string;
}

export interface RequestContext
{
    readonly routerKind: string;
    readonly routePath: string;
    readonly routeType: string;
}

/**
 * 서버 컴포넌트 · 창구 · 서버 액션에서 던져진 오류를 보낼 때 함께 싣는 속성.
 *
 * 요청의 머리글은 싣지 않는다. 쿠키와 접속한 곳의 위치가 머리글에 있다. 주소는 질의를 지운 경로만 싣는다.
 */
export const requestErrorProperties = (request: RequestInfo, context: RequestContext, options: PosthogOptions): Record<string, unknown> => ({
    $pathname: request.path.split(/[?#]/)[0],
    method: request.method,
    router_kind: context.routerKind,
    route_path: context.routePath,
    route_type: context.routeType,
    ...commonProperties(options),
});
