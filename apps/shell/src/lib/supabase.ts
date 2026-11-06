import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 서버에서 쓰는 Supabase 클라이언트(12단계, scaffold 의 `apps/agent/src/lib/supabase/server.ts` 를 옮겼다). 로그인 창구 · 나가기 창구 ·
 * 프록시가 이 파일 하나를 지난다. 두 곳에서 만들면 쿠키의 규약이 갈라져 「들어갔는데 새로 고치면 풀린다」가 나중에야 드러난다.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `SUPABASE_URL` | 프로젝트 주소. 없으면 `NEXT_PUBLIC_SUPABASE_URL` 을 본다 |
 * | `SUPABASE_PUBLISHABLE_KEY` | 공개 열쇠(`sb_publishable_…`). 없으면 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` · `NEXT_PUBLIC_SUPABASE_ANON_KEY` 를 본다 |
 *
 * ⚠ **서버 열쇠(`SUPABASE_SECRET_KEY`)를 쓰지 않는다.** 로그인은 사람의 몫이라 공개 열쇠로 Auth 에 묻는다. 서버 열쇠는 드라이브의 바이트에만 쓴다.
 * ⚠ **누구인지는 여기서 정하지 않는다.** 이 클라이언트는 쿠키를 쓰고 새로 고칠 뿐이고, 판정은 커널의 Supabase 어댑터가 JWKS 로 접근 토큰을
 *    확인해 한다(`packages/kernel/src/auth/supabase.ts`). 그래서 이 파일은 `getSession()` 의 답을 사람으로 믿지 않는다.
 * ⚠ 쿠키의 모양은 `@supabase/ssr` 의 기본(`sb-<ref>-auth-token`, `base64-` 접두, 길면 `.0` · `.1`)이고 커널의 어댑터가 그 모양을 읽는다.
 */
export interface SupabaseConfig
{
    readonly url: string;
    readonly key: string;
    readonly secure: boolean;
}

const first = (...values: ReadonlyArray<string | undefined>): string => values.find((value) => value !== undefined && value !== "") ?? "";

/** 환경 변수에서 주소와 공개 열쇠를 읽는다. 하나라도 없으면 `undefined` 다 */
export const supabaseConfig = (env: NodeJS.ProcessEnv = process.env): SupabaseConfig | undefined =>
{
    const url = first(env.SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_URL);
    const key = first(env.SUPABASE_PUBLISHABLE_KEY, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

    return url === "" || key === "" ? undefined : { url, key, secure: (env.OS_PUBLIC_URL ?? "").startsWith("https://") };
};

export interface CookieToSet
{
    readonly name: string;
    readonly value: string;
    readonly options: CookieOptions;
}

/** 요청의 쿠키를 읽고, 새로 적을 쿠키를 `write` 로 넘기는 클라이언트 */
export const supabaseOn = (config: SupabaseConfig, read: () => ReadonlyArray<{ readonly name: string; readonly value: string }>, write: (cookies: ReadonlyArray<CookieToSet>) => void): SupabaseClient =>
    createServerClient(config.url, config.key, {
        cookieOptions: { path: "/", sameSite: "lax", secure: config.secure },
        cookies: {
            getAll: () => read().map((cookie) => ({ name: cookie.name, value: cookie.value })),
            setAll: (cookies) => write(cookies),
        },
    });
