import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

/**
 * 서버가 밖으로 보내는 요청의 관문. 앱 서버(설치한 매니페스트의 주소) · OAuth 의 인가 서버 · 커넥터 검사 · 웹훅이 이 길로 나간다.
 *
 * ⚠ **배포된 에이전트에서는 사설 · 루프백 · 링크 로컬 · 예약 주소로 나가지 않는다.** 주소는 조직의 구성원이나 개발자가 적는 값이라, 그대로 호출하면 서버
 *    안쪽(메타데이터 끝점 · 같은 망의 DB · 콘솔)을 두드리고 닿는지 여부로 망을 엿본다(SSRF). 이름은 DNS 로 풀어 나온 주소를 모두 본다.
 * ⚠ **넘겨주기(redirect)는 손으로 따라가며 매 걸음 다시 판정한다.** 공개 주소가 안쪽 주소로 넘겨주는 길을 막는다. 5걸음까지다.
 * ⚠ 로컬(`VERCEL` 이 없을 때)은 본보기 앱(`127.0.0.1:3820`)을 호출하므로 열어 둔다. `KERNEL_OUTBOUND=public` 이면 로컬에서도 막고,
 *    `KERNEL_OUTBOUND=any` 면 배포된 에이전트에서도 연다.
 * ⚠ 판정과 연결 사이에 DNS 가 바뀌는 것(리바인딩)까지는 막지 못한다. 연결할 때의 주소를 고정하려면 fetch 의 dispatcher 를 바꿔야 한다.
 */
export type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;

export class BlockedDestinationError extends Error
{
    constructor(readonly url: string)
    {
        super(`밖으로 호출할 수 없는 주소예요: ${url}`);
    }
}

const MAX_REDIRECTS = 5;

const blocked = (() =>
{
    const list = new BlockList();

    for (const [address, prefix] of [
        ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
        ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
        ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
    ] as const)
    {
        list.addSubnet(address, prefix, "ipv4");
    }

    for (const [address, prefix] of [["::", 128], ["::1", 128], ["64:ff9b::", 96], ["100::", 64], ["2001:db8::", 32], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8]] as const)
    {
        list.addSubnet(address, prefix, "ipv6");
    }

    return list;
})();

/** IPv6 에 실린 IPv4(`::ffff:a.b.c.d`)면 그 IPv4 를 꺼낸다 */
const mappedV4 = (address: string): string | undefined =>
{
    const match = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);

    return match?.[1];
};

/** 밖으로 나가면 안 되는 주소인가. 주소가 아니면 막는다 */
export const isInternalAddress = (address: string): boolean =>
{
    const bare = address.replace(/^\[|\]$/g, "");
    const v4 = mappedV4(bare);

    if (v4 !== undefined)
    {
        return blocked.check(v4, "ipv4");
    }

    switch (isIP(bare))
    {
        case 4:
            return blocked.check(bare, "ipv4");
        case 6:
            return blocked.check(bare, "ipv6");
        default:
            return true;
    }
};

/** 안쪽 주소를 막는가. 배포한 서버(`VERCEL=1`)거나 `KERNEL_OUTBOUND=public` 이면 막고, `KERNEL_OUTBOUND=any` 면 연다 */
export const blocksInternal = (env: NodeJS.ProcessEnv = process.env): boolean =>
    env.KERNEL_OUTBOUND === "any" ? false : env.KERNEL_OUTBOUND === "public" || env.VERCEL === "1";

export type Resolve = (host: string) => Promise<ReadonlyArray<string>>;

const resolveAll: Resolve = async (host) => (await lookup(host, { all: true, verbatim: true })).map((entry) => entry.address);

/** 그 주소로 나가도 되는가. http · https 이고, 이름이 푼 주소가 하나도 안쪽이 아니어야 한다. 풀지 못하면 막는다 */
export const destinationAllowed = async (url: string, env: NodeJS.ProcessEnv = process.env, resolve: Resolve = resolveAll): Promise<boolean> =>
{
    let parsed: URL;

    try
    {
        parsed = new URL(url);
    }
    catch
    {
        return false;
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    {
        return false;
    }

    if (!blocksInternal(env))
    {
        return true;
    }

    const host = parsed.hostname.replace(/^\[|\]$/g, "");

    if (isIP(host) !== 0)
    {
        return !isInternalAddress(host);
    }

    try
    {
        const addresses = await resolve(host);

        return addresses.length > 0 && addresses.every((address) => !isInternalAddress(address));
    }
    catch
    {
        return false;
    }
};

const isRedirect = (status: number): boolean => [301, 302, 303, 307, 308].includes(status);

/** 다른 출처로 넘겨줄 때 남기는 머리. 나머지(Authorization · 쿠키 · 앱이 정한 키 머리)는 버린다 */
const CROSS_ORIGIN_HEADERS = new Set(["accept", "accept-language", "content-type", "user-agent", "mcp-protocol-version"]);

const withoutCredentials = (headers: RequestInit["headers"]): Headers =>
{
    const kept = new Headers();

    new Headers(headers).forEach((value, name) =>
    {
        if (CROSS_ORIGIN_HEADERS.has(name.toLowerCase()))
        {
            kept.set(name, value);
        }
    });

    return kept;
};

/**
 * 관문을 지나는 fetch. 막힌 주소면 `BlockedDestinationError` 를 던진다. `redirect: "error"` · `"manual"` 은 fetch 와 같고,
 * 따라가기(기본)는 걸음마다 판정한다. 303 이거나 POST 의 301 · 302 는 GET 으로 바꾸고 몸을 버린다(fetch 와 같다).
 *
 * ⚠ **다른 출처로 넘겨주면 자격 증명 머리를 버린다.** 손으로 따라가므로 fetch 가 해 주던 것을 여기서 한다. 남기면 연결한 앱 서버가 넘겨준
 *    바깥 출처에 접근 토큰 · API 키가 실려 나간다. 남기는 머리는 `CROSS_ORIGIN_HEADERS` 뿐이다.
 */
export const createGuardedFetch = (env: NodeJS.ProcessEnv = process.env, resolve: Resolve = resolveAll, send: FetchLike = fetch): FetchLike => async (input, init = {}) =>
{
    const follow = init.redirect === undefined || init.redirect === "follow";
    let url = typeof input === "string" ? input : input.toString();
    let step: RequestInit = { ...init, redirect: "manual" };

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1)
    {
        if (!await destinationAllowed(url, env, resolve))
        {
            throw new BlockedDestinationError(url);
        }

        const response = await send(url, step);
        const location = response.headers.get("location");

        if (!isRedirect(response.status) || location === null)
        {
            return response;
        }

        if (init.redirect === "error")
        {
            throw new TypeError("넘겨주기를 따라가지 않아요.");
        }

        if (!follow)
        {
            return response;
        }

        const method = (step.method ?? "GET").toUpperCase();
        const toGet = response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST");

        const next = new URL(location, url);
        const crossOrigin = next.origin !== new URL(url).origin;

        url = next.toString();
        step = toGet ? { ...step, method: "GET", body: null } : step;
        step = crossOrigin ? { ...step, headers: withoutCredentials(step.headers) } : step;
    }

    throw new TypeError("넘겨주기가 너무 많아요.");
};

export const guardedFetch: FetchLike = (input, init) => createGuardedFetch()(input, init);
