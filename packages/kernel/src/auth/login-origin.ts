/**
 * 로그인 창구가 다른 사이트에서 온 요청을 거절하는 판정(보안 리뷰 #26, 2026-11-08).
 *
 * 공격자가 제 계정의 이메일 · 비밀번호를 담은 폼을 다른 사이트에 두고 피해자의 브라우저로 보내면, 피해자의 창에 공격자의 세션이 심긴다(로그인 CSRF).
 * 그 뒤에 피해자가 올린 파일과 이은 앱이 공격자의 계정 · 조직으로 간다. SameSite=Lax 쿠키는 이를 막지 못한다. 위로 가는 탐색에서 쿠키를 새로 심을 수 있어서다.
 *
 * ⚠ **세 가지를 본다.** 본문이 JSON(`application/json`)이어야 하고, 브라우저가 붙인 `Origin` 이 있으면 요청의 호스트와 같아야 하며,
 *    `Sec-Fetch-Site` 가 있으면 `same-origin` 이나 `none` 이어야 한다. 다른 사이트의 폼은 `text/plain` · 폼 형식만 보낼 수 있고, 브라우저는
 *    그 요청에 `Origin` 과 `Sec-Fetch-Site: cross-site` 를 붙인다.
 * ⚠ `Origin` 이 없는 요청(테스트의 Playwright · curl)은 받는다. 브라우저가 아닌 곳은 남의 쿠키를 심지 못해 CSRF 의 통로가 아니다.
 * ⚠ 호스트는 `Host` · `X-Forwarded-Host` · 요청의 주소 가운데 하나와 같으면 된다. Next 는 요청의 주소를 설정한 이름(`localhost`)으로 지을 때가 있어
 *    `127.0.0.1` 로 연 창의 Origin 과 어긋난다(e2e 에서 확인).
 */
const SAFE_FETCH_SITES = new Set(["same-origin", "none"]);

/** 다른 사이트에서 온 로그인 요청이면 거절할 이유를, 받아도 되면 `undefined` 를 돌려준다 */
export const crossSiteLogin = (request: Request): "content-type" | "origin" | undefined =>
{
    const contentType = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();

    if (contentType !== "application/json")
    {
        return "content-type";
    }

    const site = request.headers.get("sec-fetch-site");

    if (site !== null && !SAFE_FETCH_SITES.has(site.toLowerCase()))
    {
        return "origin";
    }

    const origin = request.headers.get("origin");

    if (origin === null)
    {
        return undefined;
    }

    try
    {
        return hostsOf(request).has(new URL(origin).host) ? undefined : "origin";
    }
    catch
    {
        return "origin";
    }
};

/** 요청이 닿은 호스트. 브라우저가 붙인 `Host`, 프록시가 붙인 `X-Forwarded-Host`, 요청의 주소다. 다른 사이트의 폼은 이 머리를 고치지 못한다 */
const hostsOf = (request: Request): ReadonlySet<string> =>
    new Set([request.headers.get("host"), request.headers.get("x-forwarded-host"), new URL(request.url).host].filter((host): host is string => host !== null && host !== ""));
