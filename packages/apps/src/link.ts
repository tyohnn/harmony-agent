import { Option, Schema } from "effect";

/**
 * 드라이브의 링크 파일과, 앱이 열 수 있는 주소(2026-11-06, `docs/decisions/2026-11-06-드라이브의-링크는-앱의-화면으로-열고-앱이-없으면-창-안에서-연다.md`).
 *
 * ⚠ **링크는 드라이브 파일이다.** 내용은 `{ url, title? }` JSON 이고 확장자는 `.link`, 형식은 `LINK_MEDIA_TYPE` 하나다. 그래서 버전 · 쓴 이 · 공유 ·
 *    청중의 판정이 드라이브 그대로 걸린다. 이 파일은 그 텍스트를 읽고 쓰는 규칙만 둔다. 주소는 http · https 만 받고 아이디 · 비밀번호를 담은 주소는 받지 않는다.
 * ⚠ **앱은 매니페스트의 `opens` 에 열 수 있는 주소의 패턴과 그 화면을 세우는 도구를 적는다.** 패턴은 스킴 · 호스트 · 경로이고, 와일드카드는 호스트 맨 앞의
 *    `*.`(그 아래 이름만)과 경로의 `*` 둘뿐이다. 쿼리와 조각은 비교하지 않는다. 포트를 적지 않은 패턴은 그 스킴의 기본 포트만 덮는다.
 * ⚠ 열 수 있는 앱은 사람이 설치할 때 「드라이브 링크 열기」(`drive.open`)에 동의한 앱뿐이다. 판정은 열 때마다 지금 가진 권한으로 한다(커널이 동의를 다시 읽어 넘긴다).
 * ⚠ 「항상 이 앱으로 열기」는 사람 × 호스트로 한 줄이다(`linkPreferenceKey`). 패턴은 앱의 버전마다 바뀔 수 있어 키로 삼지 않는다.
 * ⚠ **링크가 아닌 드라이브 파일도 `opens` 의 `mediaTypes` 로 연다**(2026-11-06). 앱은 파일의 서명한 다운로드 주소를 받고, 기억의 키는 사람 × 형식이다(`mediaPreferenceKey`).
 */
export const LINK_MEDIA_TYPE = "application/vnd.os-playground.link+json";

export const LINK_EXTENSION = "link";

/** 링크 제목의 상한(글자) */
export const LINK_TITLE_LIMIT = 200;

/** 링크 주소의 상한(글자) */
export const LINK_URL_LIMIT = 2048;

export interface DriveLink
{
    readonly url: string;
    readonly title?: string;
}

export type LinkRead = { readonly ok: true; readonly link: DriveLink } | { readonly ok: false; readonly reason: string };

const LinkBody = Schema.fromJsonString(Schema.Struct({ url: Schema.String, title: Schema.optionalKey(Schema.String) }));

const decodeBody = Schema.decodeUnknownOption(LinkBody);

const parseUrl = (value: string): URL | undefined =>
{
    try
    {
        return new URL(value);
    }
    catch
    {
        return undefined;
    }
};

const web = (url: URL): boolean => url.protocol === "https:" || url.protocol === "http:";

/** 링크 하나를 검사한다. 주소를 정준 꼴로 바꾸고 제목의 앞뒤 빈칸을 제거한다 */
export const checkLink = (given: { readonly url: string; readonly title?: string }): LinkRead =>
{
    const url = given.url.length > LINK_URL_LIMIT ? undefined : parseUrl(given.url.trim());

    if (url === undefined || !web(url))
    {
        return { ok: false, reason: "http나 https로 시작하는 주소를 넣어 주세요." };
    }

    if (url.username !== "" || url.password !== "")
    {
        return { ok: false, reason: "아이디와 비밀번호를 뺀 주소를 넣어 주세요." };
    }

    const title = given.title?.trim() ?? "";

    if (title.length > LINK_TITLE_LIMIT)
    {
        return { ok: false, reason: `제목은 ${LINK_TITLE_LIMIT}자까지 적을 수 있어요.` };
    }

    return { ok: true, link: { url: url.href, ...(title === "" ? {} : { title }) } };
};

/** 링크 파일의 텍스트를 읽는다 */
export const readLink = (text: string): LinkRead =>
{
    const body = decodeBody(text);

    return Option.isNone(body) ? { ok: false, reason: "링크 파일의 형식이 맞지 않아요. 주소를 다시 확인해 주세요." } : checkLink(body.value);
};

/** 링크 파일에 쓸 텍스트 */
export const linkText = (link: DriveLink): string => `${JSON.stringify({ url: link.url, ...(link.title === undefined ? {} : { title: link.title }) }, null, 2)}\n`;

const plain = (mediaType: string): string => (mediaType.split(";")[0] ?? "").trim().toLowerCase();

/** 경로가 `.link` 로 끝나거나 형식이 링크의 형식이면 링크 파일이다 */
export const isLinkFile = (path: string, mediaType?: string): boolean =>
    path.toLowerCase().endsWith(`.${LINK_EXTENSION}`) || (mediaType !== undefined && plain(mediaType) === LINK_MEDIA_TYPE);

const UNSAFE = /[\\/:*?"<>|\u0000-\u001f]/g;

const tidy = (value: string): string => value.replace(UNSAFE, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim();

/** 새 링크 파일의 이름. 제목, 없거나 다 걷히면 주소의 호스트다 */
export const linkFileName = (link: DriveLink): string =>
{
    const titled = tidy(link.title ?? "");
    const host = parseUrl(link.url)?.hostname ?? "";
    const name = titled === "" ? tidy(host) : titled;

    return `${name === "" ? "링크" : name}.${LINK_EXTENSION}`;
};

/** 기억의 키가 말하는 것. 호스트(링크)이거나 파일 형식이다. 관리 화면(「기본 앱」)이 줄마다 무엇을 열 때의 기본인지 적는 데 쓴다 */
export type PreferenceSubject = { readonly kind: "host"; readonly host: string } | { readonly kind: "type"; readonly mediaType: string };

const MEDIA_KEY = "type/";

export const preferenceSubject = (key: string): PreferenceSubject =>
    key.startsWith(MEDIA_KEY) ? { kind: "type", mediaType: key.slice(MEDIA_KEY.length) } : { kind: "host", host: key };

/** 「항상 이 앱으로 열기」를 기억하는 키. 주소의 호스트(기본이 아닌 포트를 붙인다, 소문자)다 */
export const linkPreferenceKey = (url: string): string => parseUrl(url)?.host.toLowerCase() ?? "";

const PATTERN = /^(https?):\/\/(\*\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::(\d{1,5}))?(\/[^\s?#]*)$/i;

interface Pattern
{
    readonly protocol: string;
    readonly subdomains: boolean;
    readonly host: string;
    readonly port: string;
    /** 경로의 글로브. `*` 는 아무 글자나 몇 개든이다 */
    readonly path: string;
}

/** 경로 글로브의 한도(보안 리뷰 2026-11-06). 맞추기는 선형에 가깝지만 매니페스트가 적을 수 있는 크기도 묶는다 */
const PATH_PATTERN_LIMIT = 512;
const WILDCARD_LIMIT = 8;

/**
 * 글로브(`*` 만 아는)를 정규식 없이 맞춘다. 정규식으로 옮기면 `*` 가 겹친 패턴과 끝이 어긋난 긴 경로에서 되짚기가 폭발해 서버의 일꾼을
 * 붙잡는다(보안 리뷰 2026-11-06). 마지막 `*` 하나로만 되돌아가므로 최악에도 경로 길이 × 패턴 길이다.
 */
export const globMatches = (pattern: string, text: string): boolean =>
{
    let p = 0;
    let t = 0;
    let star = -1;
    let resume = 0;

    while (t < text.length)
    {
        if (p < pattern.length && pattern[p] === "*")
        {
            star = p;
            resume = t;
            p += 1;
        }
        else if (p < pattern.length && pattern[p] === text[t])
        {
            p += 1;
            t += 1;
        }
        else if (star !== -1)
        {
            p = star + 1;
            resume += 1;
            t = resume;
        }
        else
        {
            return false;
        }
    }

    while (p < pattern.length && pattern[p] === "*")
    {
        p += 1;
    }

    return p === pattern.length;
};

const DEFAULT_PORT: Readonly<Record<string, string>> = { "http:": "80", "https:": "443" };

/**
 * 와일드카드(`*.`) 뒤에 올 수 없는 공개 접미사(보안 리뷰 2026-11-06). `https://*.com/*` 같은 패턴을 받으면 그 앱이 선택할 수 있는 링크가 사실상 모든 주소가
 * 되어, 공유 토큰이 든 주소 전체가 그 앱 서버로 간다.
 *
 * ⚠ 작은 고정 목록이다. Public Suffix List 전체가 아니므로 목록에 없는 접미사(예: 일부 국가 도메인의 둘째 단계)는 걸러지지 않는다. 의존성을 들이지
 *    않으려는 선택이고, 목록 밖의 와일드카드도 점이 하나뿐인 호스트(`*.example`)는 막는다.
 */
const PUBLIC_SUFFIXES: ReadonlySet<string> = new Set([
    "com", "net", "org", "io", "co", "ai", "app", "dev", "me", "info", "biz", "xyz", "site", "online", "cloud", "page",
    "kr", "co.kr", "or.kr", "go.kr", "ac.kr", "ne.kr", "jp", "co.jp", "uk", "co.uk", "cn", "com.cn", "de", "fr", "us", "eu",
    "vercel.app", "netlify.app", "github.io", "pages.dev", "workers.dev", "herokuapp.com", "web.app", "firebaseapp.com",
]);

/** 와일드카드가 받을 수 있는 호스트인가. 공개 접미사 자체거나 점이 없는 호스트면 아니다 */
const wildcardHostOk = (host: string): boolean => host.includes(".") && !PUBLIC_SUFFIXES.has(host);

const patternOf = (pattern: string): Pattern | undefined =>
{
    const match = PATTERN.exec(pattern);

    if (match === null || match[1] === undefined || match[3] === undefined || match[5] === undefined)
    {
        return undefined;
    }

    const protocol = `${match[1].toLowerCase()}:`;

    if (match[5].length > PATH_PATTERN_LIMIT || match[5].split("*").length - 1 > WILDCARD_LIMIT)
    {
        return undefined;
    }

    if (match[2] !== undefined && !wildcardHostOk(match[3].toLowerCase()))
    {
        return undefined;
    }

    return {
        protocol,
        subdomains: match[2] !== undefined,
        host: match[3].toLowerCase(),
        port: match[4] ?? DEFAULT_PORT[protocol] ?? "",
        path: match[5],
    };
};

/** 매니페스트가 적어도 되는 패턴인가 */
export const validOpenPattern = (pattern: string): boolean => patternOf(pattern) !== undefined;

/** 주소가 패턴에 맞는가 */
export const matchesOpenPattern = (pattern: string, url: string): boolean =>
{
    const rule = patternOf(pattern);
    const target = parseUrl(url);

    if (rule === undefined || target === undefined || target.protocol !== rule.protocol)
    {
        return false;
    }

    const port = target.port === "" ? (DEFAULT_PORT[target.protocol] ?? "") : target.port;
    const host = target.hostname.toLowerCase();
    const hostFits = rule.subdomains ? host.endsWith(`.${rule.host}`) : host === rule.host;

    return port === rule.port && hostFits && globMatches(rule.path, target.pathname);
};

/** 매니페스트의 `opens` 한 줄. 열 수 있는 주소의 패턴과, 주소(`{ url }`)를 받아 화면을 세우는 도구다 */
export const OpenRule = Schema.Struct({
    urls: Schema.optionalKey(Schema.Array(Schema.String).check(Schema.isMinLength(1))),
    /** 열 수 있는 파일 형식(2026-11-06). `application/pdf` 처럼 정확히 적거나 `image/*` 처럼 종류 뒤에만 `*` 를 쓴다 */
    mediaTypes: Schema.optionalKey(Schema.Array(Schema.String).check(Schema.isMinLength(1))),
    tool: Schema.String.check(Schema.isMinLength(1)),
});

export type OpenRule = typeof OpenRule.Type;

const MEDIA_PATTERN = /^([a-z0-9][a-z0-9.+-]*)\/(\*|[a-z0-9][a-z0-9.+-]*)$/;

/** 매니페스트가 적어도 되는 형식의 패턴인가. 정확한 형식이나 `종류/*` 만 받고 `*` / `*` 은 받지 않는다 */
export const validMediaPattern = (pattern: string): boolean => MEDIA_PATTERN.test(pattern);

/** 파일의 형식이 패턴에 맞는가. 형식의 `;charset=…` 같은 부가 정보는 보지 않고 대소문자도 가리지 않는다 */
export const matchesMediaPattern = (pattern: string, mediaType: string): boolean =>
{
    const rule = MEDIA_PATTERN.exec(pattern);
    const actual = MEDIA_PATTERN.exec(plain(mediaType));

    return rule !== null && actual !== null && rule[1] === actual[1] && (rule[2] === "*" || rule[2] === actual[2]);
};

/** 파일을 「항상 이 앱으로 열기」로 기억하는 키. 형식 하나가 한 줄이다. 호스트는 `/` 를 담지 않아 링크의 키와 겹치지 않는다 */
export const mediaPreferenceKey = (mediaType: string): string => `${MEDIA_KEY}${plain(mediaType)}`;

/** 링크를 열 수 있는 앱 하나 */
export interface LinkOpener
{
    readonly appId: string;
    readonly name: string;
    readonly tool: string;
}

/** 열 앱을 선택할 재료. 권한은 사람이 동의해 지금 가진 것이다 */
export interface OpeningApp
{
    readonly id: string;
    readonly name: string;
    readonly permissions: ReadonlyArray<string>;
    readonly opens?: ReadonlyArray<OpenRule>;
}

/** 주소를 열 수 있는 앱. 설치한 턴이고, 앱마다 주소가 맞는 첫 `opens` 줄 하나다 */
export const linkOpenersFor = (apps: ReadonlyArray<OpeningApp>, url: string): ReadonlyArray<LinkOpener> =>
    apps.flatMap((app) =>
    {
        const rule = app.permissions.includes("drive.open") ? app.opens?.find((each) => (each.urls ?? []).some((pattern) => matchesOpenPattern(pattern, url))) : undefined;

        return rule === undefined ? [] : [{ appId: app.id, name: app.name, tool: rule.tool }];
    });

/** 파일 형식을 열 수 있는 앱. 설치한 턴이고, 앱마다 형식이 맞는 첫 `opens` 줄 하나다 */
export const fileOpenersFor = (apps: ReadonlyArray<OpeningApp>, mediaType: string): ReadonlyArray<LinkOpener> =>
    apps.flatMap((app) =>
    {
        const rule = app.permissions.includes("drive.open") ? app.opens?.find((each) => (each.mediaTypes ?? []).some((pattern) => matchesMediaPattern(pattern, mediaType))) : undefined;

        return rule === undefined ? [] : [{ appId: app.id, name: app.name, tool: rule.tool }];
    });

export type OpenerChoice =
    | { readonly kind: "open"; readonly opener: LinkOpener; readonly remembered: boolean }
    | { readonly kind: "choose"; readonly openers: ReadonlyArray<LinkOpener> }
    | { readonly kind: "none" };

/** 열 앱. 기억한 앱이 열 수 있으면 그 앱, 아니면 하나든 여럿이든 선택하게 하고, 없으면 창 안에서 연다 */
export const chooseOpener = (openers: ReadonlyArray<LinkOpener>, remembered: string | undefined): OpenerChoice =>
{
    const kept = openers.find((opener) => opener.appId === remembered);

    if (kept !== undefined)
    {
        return { kind: "open", opener: kept, remembered: true };
    }

    // ⚠ 앱이 하나여도 그 사람이 선택 전에는 열지 않는다(보안 리뷰 2026-11-06). 앱을 설치한 것은 다른 구성원일 수 있고, 여는 순간 주소 전체
    //    (공유 토큰까지)가 그 앱 서버로 간다. 그 사람이 선택한 앱만 사람 × 호스트로 기억한다
    return openers.length === 0 ? { kind: "none" } : { kind: "choose", openers };
};

/** 사람이 선택한 「항상 이 앱으로 열기」 한 줄. 조직 하나 · 사람 하나 · 키(호스트) 하나에 하나다 */
export interface LinkPreference
{
    readonly tenantId: string;
    readonly userId: string;
    readonly key: string;
    readonly appId: string;
    readonly createdAt: string;
    readonly updatedAt: string;
}

export interface NewLinkPreference
{
    readonly userId: string;
    readonly key: string;
    readonly appId: string;
    readonly now: string;
}
