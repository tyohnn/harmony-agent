/**
 * 화면이 여는 바깥 링크(ChatGPT 의 `window.openai.openExternal({ href, redirectUrl })`, MCP Apps 의 `ui/open-link`).
 *
 * ⚠ **바로 여는 곳은 앱이 적은 되돌아올 곳의 목록뿐이다.** ChatGPT 는 그 목록을 옛 이름 `openai/widgetCSP.redirect_domains` 로만 받는다.
 *    레퍼런스가 "`ui.csp` doesn't support it" 이라고 밝혀서 표준 `ui.csp` 에는 해당하는 칸이 없다. 목록 밖의 곳은 셸이 사람에게 확인을 받는다.
 * ⚠ 목록에 든 곳이면 `?redirectUrl=<되돌아올 곳>` 을 붙인다. 화면이 `redirectUrl: false` 를 주었거나 MCP Apps 의 `ui/open-link` 면 붙이지 않는다.
 *    되돌아올 곳은 그 화면이 선 대화의 주소다. 결제 · 로그인을 마친 바깥 페이지가 사람을 대화로 돌려보낸다.
 */
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const DOMAIN = /^(https?):\/\/(\*\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::(\d+))?\/?$/i;

/** 되돌아올 곳의 목록. 와일드카드는 맨 앞 이름 하나(`https://*.example.com`)만 받는다 */
export const redirectDomainsOf = (resourceMeta: unknown): ReadonlyArray<string> =>
{
    const legacy = isRecord(resourceMeta) ? resourceMeta["openai/widgetCSP"] : undefined;
    const given = isRecord(legacy) && Array.isArray(legacy.redirect_domains) ? legacy.redirect_domains : [];

    return given.filter((item): item is string => typeof item === "string" && DOMAIN.test(item));
};

const defaultPort = (protocol: string): string => (protocol === "https:" ? "443" : "80");

const trusts = (domain: string, url: URL): boolean =>
{
    const match = DOMAIN.exec(domain);

    if (match === null || match[1] === undefined || match[3] === undefined)
    {
        return false;
    }

    const protocol = `${match[1].toLowerCase()}:`;
    const host = match[3].toLowerCase();
    const port = match[4] ?? defaultPort(protocol);
    const samePlace = url.protocol === protocol && (url.port === "" ? defaultPort(url.protocol) : url.port) === port;

    return samePlace && (match[2] === undefined ? url.hostname === host : url.hostname.endsWith(`.${host}`));
};

export interface LinkOptions
{
    /** 되돌아올 곳을 붙이라고 청했는가(`openExternal` 의 `redirectUrl` 이 `false` 가 아니었다) */
    readonly redirect: boolean;
    /** 되돌아올 곳. 화면이 선 대화의 주소다 */
    readonly returnUrl: string;
}

/** 열 주소와, 확인 없이 열어도 되는지. http(s) 가 아니거나 주소가 아니면 `undefined` */
export const externalLink = (href: string, resourceMeta: unknown, options: LinkOptions): { readonly url: string; readonly trusted: boolean } | undefined =>
{
    let url: URL;

    try
    {
        url = new URL(href);
    }
    catch
    {
        return undefined;
    }

    if (url.protocol !== "https:" && url.protocol !== "http:")
    {
        return undefined;
    }

    const trusted = redirectDomainsOf(resourceMeta).some((domain) => trusts(domain, url));

    if (trusted && options.redirect && options.returnUrl !== "")
    {
        url.searchParams.set("redirectUrl", options.returnUrl);
    }

    return { url: trusted && options.redirect && options.returnUrl !== "" ? url.toString() : href, trusted };
};
