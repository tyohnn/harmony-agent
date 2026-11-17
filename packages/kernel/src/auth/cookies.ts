/**
 * 세션 쿠키의 이름과 모양(12단계). 셸의 프록시(`apps/shell/src/proxy.ts`)도 이 파일을 읽으므로 무거운 것을 호출하지 않는다.
 *
 * ⚠ **프록시는 쿠키가 있는지만 본다(낙관적 확인).** 서명과 소속은 창구마다 관문(`gate.ts`)이 다시 확인한다. 프록시가 DB 를 읽으면
 *    미리 읽기(prefetch)마다 DB 를 두드린다.
 */
export const LOCAL_SESSION_COOKIE = "os-session";

/** 선택한 조직. 선택할 뿐이고, 관문이 소속과 비교한다 */
export const ORG_COOKIE = "os-org";

/** 요청의 쿠키를 읽는 인터페이스. Next 의 `cookies()` 와 `Request` 의 헤더를 같은 모양으로 넘긴다 */
export interface CookieJar
{
    readonly get: (name: string) => string | undefined;
    readonly names: () => ReadonlyArray<string>;
}

/** 응답에 담을 쿠키 하나. 창구가 `Set-Cookie` 헤더로 옮긴다 */
export interface SetCookie
{
    readonly name: string;
    readonly value: string;
    readonly maxAge: number;
    readonly httpOnly: boolean;
    readonly secure: boolean;
}

/** Supabase 의 세션 쿠키(`sb-<프로젝트>-auth-token`, 길면 `.0` · `.1` 로 나뉜다)인가 */
export const isSupabaseSessionCookie = (name: string): boolean => /^sb-[^.]+-auth-token(\.\d+)?$/.test(name);

/** 세션 쿠키가 하나라도 있는가. 프록시의 낙관적 확인이다 */
export const hasSessionCookie = (names: ReadonlyArray<string>): boolean => names.some((name) => name === LOCAL_SESSION_COOKIE || isSupabaseSessionCookie(name));

/** `Set-Cookie` 헤더의 값. 경로는 항상 `/`, SameSite 는 항상 Lax 다 */
export const serializeCookie = (cookie: SetCookie): string =>
    [
        `${cookie.name}=${encodeURIComponent(cookie.value)}`,
        "Path=/",
        `Max-Age=${cookie.maxAge}`,
        "SameSite=Lax",
        ...(cookie.httpOnly ? ["HttpOnly"] : []),
        ...(cookie.secure ? ["Secure"] : []),
    ].join("; ");

/** `Cookie` 헤더를 읽는 인터페이스. 테스트와 Next 밖의 경로가 쓴다 */
export const jarOf = (header: string | null): CookieJar =>
{
    const pairs = new Map((header ?? "").split(";").flatMap((part): ReadonlyArray<readonly [string, string]> =>
    {
        const at = part.indexOf("=");

        if (at <= 0)
        {
            return [];
        }

        const raw = part.slice(at + 1).trim();

        try
        {
            return [[part.slice(0, at).trim(), decodeURIComponent(raw)]];
        }
        catch
        {
            return [[part.slice(0, at).trim(), raw]];
        }
    }));

    return { get: (name) => pairs.get(name), names: () => [...pairs.keys()] };
};
